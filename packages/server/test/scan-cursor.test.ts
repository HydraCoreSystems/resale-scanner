import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { DurableStore, UpstashRest } from "../src/durable-store";
import { buildStatus } from "../src/health";
import { UnavailableBarcode, UnavailableNaming, UnavailableSold } from "../src/providers/unavailable";
import { FileStore, decodeScanCursor, encodeScanCursor, type ScanCursor, type ScanRecord, type Store } from "../src/store";
import { MockPurchaseVerifier } from "../src/subscriptions";
import { fakeUpstash } from "./fake-upstash";

const BASE = Date.UTC(2026, 11, 1);
const scan = (id: string, ms: number, accountId = "A", dataSource: "real" | "mock" = "real"): ScanRecord =>
  ({ id, accountId, createdAt: new Date(BASE + ms).toISOString(), kind: "text", candidates: ["x"], dataSource, priceCalls: 0, spentFrom: "free" });
const stores = () => {
  const f = fakeUpstash();
  return { f, list: [new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch)), new FileStore()] as Store[] };
};
async function walk(store: Store, size: number, accountId = "A") {
  const ids: string[] = []; let cursor: ScanCursor | undefined; let missing = 0;
  for (;;) {
    const p = await store.scanPage(accountId, cursor, size);
    ids.push(...p.scans.map((s) => s.id)); missing += p.missing;
    if (!p.hasMore || !p.nextCursor) break;
    cursor = p.nextCursor;
  }
  return { ids, missing };
}

describe("value cursor pages", () => {
  it("orders ties by Redis bytes and includes older inserts after an unseen delete", async () => {
    for (const store of stores().list) {
      for (const id of ["a", "b", "\uE000", "😀"]) await store.putScan(scan(id, 5));
      const first = await store.scanPage("A", undefined, 1);
      expect(first.scans[0]?.id).toBe("😀");
      await store.deleteScan("b");
      await store.putScan(scan("older", 1));
      const rest = await store.scanPage("A", first.nextCursor!, 3);
      expect(rest.scans.map(s => s.id)).toEqual(["\uE000", "a", "older"]);
      expect(rest.hasMore).toBe(false);
    }
  });
  it("counts unreadable money, source and name fields on both stores", async () => {
    for (const store of stores().list) {
      for (const [i, bad] of [{ spentFrom: undefined }, { candidates: [{}] }, { dataSource: null },
        { tagPrice: "bad" }, { stats: { count: 4, median: "bad" } }].entries()) {
        await store.putScan({ ...scan(String(i), i), ...bad } as ScanRecord);
      }
      expect(await walk(store, 2)).toEqual({ ids: [], missing: 5 });
      await expect(async () => store.listScansAfter("A", undefined, 2)).rejects.toThrow(/Incomplete/);
      await expect(async () => store.listScansAfter("A", "4", 2)).rejects.toThrow(/cursor/);
    }
  });
  it("refuses a foreign record before deleting any account data", async () => {
    const { list, f } = stores();
    const store = list[0]!;
    await store.putScan(scan("own", 1));
    await store.putScan(scan("foreign", 2));
    f.kv.set("rs:scan:foreign", JSON.stringify(scan("foreign", 2, "B")));
    await expect(store.deleteAccount("A")).rejects.toThrow(/ownership/);
    expect((await store.getScan("foreign"))?.accountId).toBe("B");
    expect(await store.getScan("own")).toBeDefined();
  });
  it("keeps every scan when page edges fall inside one millisecond, on both stores", async () => {
    for (const store of stores().list) {
      for (let i = 0; i < 101; i++) await store.putScan(scan(`s${String(i).padStart(3, "0")}`, 5));
      await store.putScan(scan("older", 1));
      const { ids } = await walk(store, 50);
      expect(ids).toHaveLength(102);
      expect(new Set(ids).size).toBe(102);
      expect(ids[ids.length - 1]).toBe("older");
    }
  });
  it("a deleted cursor scan does not end the list", async () => {
    for (const store of stores().list) {
      for (let i = 0; i < 10; i++) await store.putScan(scan(`s${i}`, 5));
      const first = await store.scanPage("A", undefined, 4);
      await store.deleteScan(first.nextCursor!.id);
      const rest = await store.scanPage("A", first.nextCursor!, 100);
      expect(rest.scans).toHaveLength(6);
      expect(rest.hasMore).toBe(false);
    }
  });
  it("inserts and deletes between pages cause no duplicate and no skip", async () => {
    for (const store of stores().list) {
      for (let i = 0; i < 10; i++) await store.putScan(scan(`s${i}`, i));
      const first = await store.scanPage("A", undefined, 4);
      await store.putScan(scan("brand-new", 999));
      await store.deleteScan(first.scans[0]!.id);
      const rest = await store.scanPage("A", first.nextCursor!, 100);
      const ids = [...first.scans.map((s) => s.id), ...rest.scans.map((s) => s.id)];
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toHaveLength(10);
      expect(ids).not.toContain("brand-new");
    }
  });
  it("an unreadable durable record is counted and paging continues past it", async () => {
    const { f, list } = stores();
    const store = list[0]!;
    for (let i = 0; i < 10; i++) await store.putScan(scan(`s${i}`, i));
    f.kv.delete("rs:scan:s8");
    const { ids, missing } = await walk(store, 3);
    expect(ids).toHaveLength(9);
    expect(missing).toBe(1);
  });
  it("cursor text round trips and foreign text is refused", () => {
    expect(decodeScanCursor(encodeScanCursor({ createdAtMs: 5, id: "s1" }))).toEqual({ createdAtMs: 5, id: "s1" });
    expect(decodeScanCursor("not a cursor")).toBeUndefined();
    expect(decodeScanCursor(encodeScanCursor({ createdAtMs: Number.NaN, id: "s1" }))).toBeUndefined();
    expect(decodeScanCursor(encodeScanCursor({ createdAtMs: 5.5, id: "s1" }))).toBeUndefined();
    expect(decodeScanCursor(encodeScanCursor({ createdAtMs: -1, id: "s1" }))).toBeUndefined();
    expect(decodeScanCursor(encodeScanCursor({ createdAtMs: 5, id: "" }))).toBeUndefined();
  });
  it("null, corrupt and wrong account durable records are missing, never a crash or a leak", async () => {
    const { f, list } = stores();
    const store = list[0]!;
    for (let i = 0; i < 6; i++) await store.putScan(scan(`s${i}`, i));
    f.kv.set("rs:scan:s5", "null");
    f.kv.set("rs:scan:s4", "{not json");
    f.kv.set("rs:scan:s3", JSON.stringify(scan("s3", 3, "OTHER")));
    const { ids, missing } = await walk(store, 2);
    expect(ids).toHaveLength(3);
    expect(missing).toBe(3);
  });
});

describe("history and export routes", () => {
  async function setup() {
    const f = fakeUpstash();
    const store = new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
    const app = createApp({
      store, naming: new UnavailableNaming(), barcode: new UnavailableBarcode(), sold: new UnavailableSold(),
      identity: new DevIdentityVerifier(), sessions: new Sessions("t".repeat(40)), purchases: new MockPurchaseVerifier(),
      status: buildStatus({}, true, { hosted: true, sessionSecret: true }),
    });
    const login = await app.request("/v1/auth/apple", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identityToken: "dev:phil" }) });
    const token = ((await login.json()) as any).token as string;
    const get = async (p: string) => { const r = await app.request(p, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, json: (await r.json()) as any }; };
    const me = await get("/v1/me");
    return { f, store, get, accountId: me.json.accountId as string };
  }
  it("discloses wrong IDs and scores without shortening history and rejects tampering", async () => {
    const { f, store, get, accountId } = await setup();
    for (let i = 0; i < 5; i++) await store.putScan(scan(String(i), i, accountId));
    f.kv.set("rs:scan:4", JSON.stringify(scan("other", 4, accountId)));
    f.kv.set("rs:scan:3", JSON.stringify(scan("3", 8, accountId)));
    const first = (await get("/v1/scans?limit=2.5")).json;
    expect(first.scans.map((s: ScanRecord) => s.id)).toEqual(["2", "1"]);
    expect(first.missingScans).toBe(2);
    const before = new Date(BASE + 1).toISOString();
    expect((await get("/v1/scans?before=" + before)).json.scans.map((s: ScanRecord) => s.id)).toEqual(["0"]);
    for (const query of ["before=", "cursor=", "before=12", "cursor=" + first.nextCursor + "a",
      "cursor=" + encodeScanCursor({ createdAtMs: BASE, id: "1" })]) {
      expect((await get("/v1/scans?" + query)).status).toBe(400);
    }
  });
  it("only a further real scan triggers truncation past 5000, even across a mock tail", async () => {
    const { store, get, accountId } = await setup();
    for (let i = 1; i <= 5000; i++) await store.putScan(scan(String(i), i, accountId));
    await store.putScan(scan("sample", 0, accountId, "mock"));
    expect((await get("/v1/export")).json).toMatchObject({ scansIncluded: 5000, truncated: false, missingScansComplete: true });
    await store.putScan(scan("older", -1, accountId));
    const result = (await get("/v1/export")).json;
    expect(result).toMatchObject({ scansIncluded: 5000, truncated: true, missingScansComplete: false });
    expect(result.scans.at(-1).id).toBe("1");
  }, 15000);
  it("history loses nothing at a same millisecond edge, leaves sample rows out, and refuses a foreign cursor", async () => {
    const { store, get, accountId } = await setup();
    for (let i = 0; i < 7; i++) await store.putScan(scan(`s${i}`, 5, accountId));
    await store.putScan(scan("sample", 5, accountId, "mock"));
    const seen: string[] = []; let cursor: string | null = null;
    do {
      const r = await get(`/v1/scans?limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      seen.push(...r.json.scans.map((s: any) => s.id)); cursor = r.json.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    expect((await get("/v1/scans?cursor=zzz")).status).toBe(400);
    expect((await get("/v1/scans?before=not-a-date")).status).toBe(400);
  });
  it("export leaves sample rows out and never claims every scan when a record cannot be read", async () => {
    const { f, store, get, accountId } = await setup();
    for (let i = 0; i < 150; i++) await store.putScan(scan(`s${String(i).padStart(3, "0")}`, 5, accountId));
    await store.putScan(scan("sample", 6, accountId, "mock"));
    f.kv.delete("rs:scan:s149");
    const r = await get("/v1/export");
    expect(r.json.scansIncluded).toBe(149);
    expect(r.json.missingScans).toBe(1);
    expect(r.json.scanLimit).toBe(5000);
    expect(r.json.note).not.toMatch(/every saved scan/);
    expect(r.json.note).toMatch(/could not be read/);
    expect(r.json.scans.map((s: any) => s.id)).not.toContain("sample");
  });
  it("export cap with an unreadable record says readable and at least, never a false total", async () => {
    const { f, store, get, accountId } = await setup();
    for (let i = 0; i < 5002; i++) await store.putScan(scan(`s${String(i).padStart(5, "0")}`, i, accountId));
    f.kv.delete("rs:scan:s05001");
    const r = await get("/v1/export");
    expect(r.json.scansIncluded).toBe(5000);
    expect(r.json.truncated).toBe(true);
    expect(r.json.missingScans).toBe(1);
    expect(r.json.missingScansComplete).toBe(false);
    expect(r.json.note).toMatch(/newest 5000 readable scans/);
    expect(r.json.note).toMatch(/At least 1 saved scan record/);
  });
});
