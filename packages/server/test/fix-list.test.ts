import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createApp, type Deps } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { DurableStore, UpstashRest } from "../src/durable-store";
import { buildStatus } from "../src/health";
import { UnavailableNaming, UnavailableSold, UnavailableBarcode } from "../src/providers/unavailable";
import { VendorError, type NamingProvider, type SoldProvider } from "../src/providers/types";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier } from "../src/subscriptions";
import { fakeUpstash } from "./fake-upstash";
import type { SoldRow } from "@rs/core";

// Test doubles. Labeled so: none of this is vendor data.
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]).toString("base64");
const goodNaming: NamingProvider = {
  id: "double-naming",
  dataSource: "real",
  async matchImage() {
    return [{ title: "Sony WH-1000XM4 Headphones" }, { title: "Sony WH-1000XM4 Wireless Headphones Black" }, { title: "Sony WH1000XM4 headphones" }];
  },
};
const days = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const sale = (i: number, price: number, ago = 5): SoldRow => ({ title: `Sony WH-1000XM4 Headphones lot${i}`.replace(" lot" + i, ` ${i}`), price, soldDate: days(ago + (i % 60)), url: `https://sold.invalid/${i}` });

function build(over: Partial<Deps> = {}, store = new FileStore()) {
  const sold: SoldProvider = over.sold ?? { id: "double-sold", dataSource: "real", async fetchSold() { return []; } };
  const app = createApp({
    store,
    naming: goodNaming,
    barcode: new UnavailableBarcode(),
    sold,
    identity: new DevIdentityVerifier(),
    sessions: new Sessions("test-secret-test-secret-test-secret"),
    purchases: new MockPurchaseVerifier(),
    ...over,
  });
  const call = async (path: string, init: { method?: string; body?: unknown; token?: string } = {}) => {
    const res = await app.request(path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    return { status: res.status, json: (await res.json()) as any };
  };
  const login = async (n = "phil") => (await call("/v1/auth/apple", { body: { identityToken: `dev:${n}` } })).json.token as string;
  return { call, login, store };
}
const left = async (call: ReturnType<typeof build>["call"], token: string) => (await call("/v1/me", { token })).json.entitlement.freeRemaining as number;
const WORDS = "Sony WH-1000XM4 Headphones";

describe("1.2 production never invents data", () => {
  it("unavailable vendors answer 503 and refund the scan", async () => {
    const { call, login } = build({ naming: new UnavailableNaming(), sold: new UnavailableSold() });
    const t = await login();
    const photo = await call("/v1/scans/photo", { body: { imageBase64: jpeg, mime: "image/jpeg" }, token: t });
    expect(photo.status).toBe(503);
    expect(photo.json.error).toMatch(/not charged/);
    expect(await left(call, t)).toBe(5);
    const typed = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    const price = await call(`/v1/scans/${typed.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(price.status).toBe(503);
    expect(price.json.stats).toBeUndefined();
    expect(await left(call, t)).toBe(5);
  });
  it("the hosted entry point imports no sample data, dev identity or mock purchases", () => {
    const src = readFileSync(new URL("../src/serverless.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/providers\/mock/);
    expect(src).not.toMatch(/DevIdentityVerifier|MockPurchaseVerifier|MockGooglePlayVerifier|MockNaming|MockSold|MockBarcode/);
  });
  it("a hosted server with no durable store or session secret refuses every request", async () => {
    const status = buildStatus({ APPLE_BUNDLE_ID: "com.example.app" }, false, { hosted: true, sessionSecret: true });
    expect(status.ready).toBe(false);
    const { call } = build({ status });
    expect((await call("/v1/auth/apple", { body: { identityToken: "dev:x" } })).status).toBe(503);
    expect((await call("/health")).json.ready).toBe(false);
    expect(buildStatus({}, true, { hosted: true, sessionSecret: false }).ready).toBe(false);
    expect(buildStatus({}, true, { hosted: true, sessionSecret: true }).ready).toBe(true);
  });
  it("health calls missing vendors unavailable, never sample, on a hosted build", () => {
    const s = buildStatus({}, true, { hosted: true, sessionSecret: true });
    expect(s.providers.naming).toBe("unavailable");
    expect(s.providers.sold).toBe("unavailable");
  });
});

describe("1.5 one median", () => {
  it("answer, history and saved scan use the median of all 240 rows, never the newest 100", async () => {
    // The newest 100 sales are $10 and the older 140 are $100, so the median of all 240 is $100 and of the newest 100 is $10.
    const rows: SoldRow[] = Array.from({ length: 240 }, (_, i) => ({ ...sale(i, i < 100 ? 10 : 100, 1), soldDate: days(1 + Math.floor(i / 4)) }));
    const { call, login } = build({ sold: { id: "d", dataSource: "real", async fetchSold() { return rows; } } });
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    const price = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(price.status).toBe(200);
    expect(price.json.stats.count).toBe(240);
    expect(price.json.listings).toHaveLength(240);
    expect(price.json.stats.median).toBe(100);
    expect(price.json.possiblyMore).toBe(true);
    expect(price.json.rowLimit).toBe(240);
    const saved = await call(`/v1/scans/${scan.json.scanId}`, { token: t });
    expect(saved.json.stats.median).toBe(100);
    expect(saved.json.listings).toHaveLength(240);
    const hist = await call("/v1/scans", { token: t });
    expect(hist.json.scans[0].median).toBe(100);
    // the three numbers agree, and none is the newest 100 median
    expect(new Set([price.json.stats.median, saved.json.stats.median, hist.json.scans[0].median]).size).toBe(1);
    expect(price.json.stats.median).not.toBe(10);
  });
});

describe("1.9 charge only for value", () => {
  it("no solid photo match is not charged", async () => {
    const vague: NamingProvider = { id: "v", dataSource: "real", async matchImage() { return [{ title: "Lamp" }]; } };
    const { call, login } = build({ naming: vague });
    const t = await login();
    const r = await call("/v1/scans/photo", { body: { imageBase64: jpeg, mime: "image/jpeg" }, token: t });
    expect(r.json.nothingSolid).toBe(true);
    expect(r.json.charged).toBe(false);
    expect(await left(call, t)).toBe(5);
  });
  it("zero sales and thin sales are not charged, solid sales are", async () => {
    let rows: SoldRow[] = [];
    const { call, login } = build({ sold: { id: "d", dataSource: "real", async fetchSold() { return rows; } } });
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    expect(await left(call, t)).toBe(4);
    const zero = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(zero.json.thin).toBe(true);
    expect(zero.json.charged).toBe(false);
    expect(await left(call, t)).toBe(5);
    rows = [sale(1, 50), sale(2, 55), sale(3, 60)];
    const thin = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(thin.json.charged).toBe(false);
    expect(await left(call, t)).toBe(5);
    rows = [1, 2, 3, 4, 5, 6].map((i) => sale(i, 40 + i));
    const solid = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS + " black" }, token: t });
    expect(solid.json.thin).toBe(false);
    expect(solid.json.charged).toBe(true);
    expect(await left(call, t)).toBe(4);
    // a second solid pricing of the same scan does not charge again
    await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS + " black" }, token: t });
    expect(await left(call, t)).toBe(4);
  });
  it("a service failure is not charged", async () => {
    const { call, login } = build({ sold: { id: "d", dataSource: "real", async fetchSold() { throw new VendorError("x", "down", 500); } } });
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    const r = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(r.status).toBe(502);
    expect(await left(call, t)).toBe(5);
  });
  it("if widening fails, the shorter window comes back with a plain note", async () => {
    const { call, login } = build({
      sold: {
        id: "d",
        dataSource: "real",
        async fetchSold(q) {
          if (q.lookbackDays > 90) throw new VendorError("x", "down", 500);
          return [sale(1, 50), sale(2, 55)];
        },
      },
    });
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    const r = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    expect(r.status).toBe(200);
    expect(r.json.lookbackDays).toBe(90);
    expect(r.json.note).toMatch(/last 90 days only/);
    expect(r.json.thin).toBe(true);
  });
  it("words without a brand and a model number are refused and not charged", async () => {
    const { call, login } = build();
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: "blue headphones" }, token: t });
    const r = await call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: "blue headphones" }, token: t });
    expect(r.status).toBe(400);
    expect(await left(call, t)).toBe(5);
  });
  it("typed scans are recorded as typed", async () => {
    const { call, login, store } = build();
    const t = await login();
    const scan = await call("/v1/scans/text", { body: { words: WORDS }, token: t });
    expect((await store.getScan(scan.json.scanId))?.kind).toBe("text");
  });
});

describe("1.4 durability and parallel requests (test double Redis)", () => {
  const durable = () => {
    const f = fakeUpstash();
    return new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
  };
  it("ten parallel scans on one account spend exactly five free scans", async () => {
    const store = durable();
    const { call, login } = build({}, store as never);
    const t = await login();
    const out = await Promise.all(Array.from({ length: 10 }, (_, i) => call("/v1/scans/text", { body: { words: `Sony WH-1000XM${i + 1} item` }, token: t })));
    expect(out.filter((r) => r.status === 200)).toHaveLength(5);
    expect(out.filter((r) => r.status === 402)).toHaveLength(5);
    expect(await left(call, t)).toBe(0);
  });
  it("the same purchase sent in parallel is granted once", async () => {
    const store = durable();
    const { call, login } = build({}, store as never);
    const t = await login();
    const out = await Promise.all(Array.from({ length: 6 }, () => call("/v1/purchases", { body: { signedTransaction: "mock:scanner.pack25:same" }, token: t })));
    expect(out.every((r) => r.status === 200)).toBe(true);
    expect((await call("/v1/me", { token: t })).json.entitlement.packBalance).toBe(25);
  });
  it("balances, pack and history survive a cold start", async () => {
    const f = fakeUpstash();
    const mk = () => new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
    const a = build({ sold: { id: "d", dataSource: "real", async fetchSold() { return [1, 2, 3, 4, 5, 6].map((i) => sale(i, 40 + i)); } } }, mk() as never);
    const t = await a.login();
    await a.call("/v1/purchases", { body: { signedTransaction: "mock:scanner.pack25:p1" }, token: t });
    const scan = await a.call("/v1/scans/text", { body: { words: WORDS }, token: t });
    await a.call(`/v1/scans/${scan.json.scanId}/price`, { body: { words: WORDS }, token: t });
    const cold = build({}, mk() as never);
    const me = await cold.call("/v1/me", { token: t });
    expect(me.json.entitlement.packBalance).toBe(25);
    expect(me.json.entitlement.freeRemaining).toBe(4);
    const saved = await cold.call(`/v1/scans/${scan.json.scanId}`, { token: t });
    expect(saved.json.stats.count).toBe(6);
  });
});

describe("2.8 and 2.12 accounts, history, ledger, deletion", () => {
  it("a store transaction belongs to one account only", async () => {
    const { call, login } = build();
    const a = await login("a");
    const b = await login("b");
    expect((await call("/v1/purchases", { body: { signedTransaction: "mock:scanner.pack25:shared" }, token: a })).status).toBe(200);
    const stolen = await call("/v1/purchases", { body: { signedTransaction: "mock:scanner.pack25:shared" }, token: b });
    expect(stolen.status).toBe(409);
    expect((await call("/v1/me", { token: b })).json.entitlement.packBalance).toBe(0);
    // the owner can restore it any time without a second grant
    expect((await call("/v1/purchases", { body: { signedTransaction: "mock:scanner.pack25:shared" }, token: a })).json.entitlement.packBalance).toBe(25);
  });
  it("history is paged", async () => {
    const { call, login, store } = build();
    const t = await login();
    const me = await call("/v1/me", { token: t });
    for (let i = 0; i < 7; i++) {
      await store.putScan({ id: `s${i}`, accountId: me.json.accountId, createdAt: `2026-12-0${i + 1}T10:00:00.000Z`, kind: "text", candidates: [`item ${i}`], dataSource: "real", priceCalls: 0, spentFrom: "free" });
    }
    const p1 = await call("/v1/scans?limit=3", { token: t });
    expect(p1.json.scans.map((s: any) => s.id)).toEqual(["s6", "s5", "s4"]);
    const p2 = await call(`/v1/scans?limit=3&before=${encodeURIComponent(p1.json.nextBefore)}`, { token: t });
    expect(p2.json.scans.map((s: any) => s.id)).toEqual(["s3", "s2", "s1"]);
    const p3 = await call(`/v1/scans?limit=3&before=${encodeURIComponent(p2.json.nextBefore)}`, { token: t });
    expect(p3.json.scans.map((s: any) => s.id)).toEqual(["s0"]);
    expect(p3.json.nextBefore).toBeNull();
  });
  it("export carries every scan, and deletion removes the account and its scans", async () => {
    const { call, login, store } = build();
    const t = await login();
    const me = await call("/v1/me", { token: t });
    await store.putScan({ id: "s1", accountId: me.json.accountId, createdAt: "2026-12-01T10:00:00.000Z", kind: "text", candidates: ["x"], dataSource: "real", priceCalls: 0, spentFrom: "free" });
    const ex = await call("/v1/export", { token: t });
    expect(ex.json.scans).toHaveLength(1);
    expect((await call("/v1/me", { method: "DELETE", body: {}, token: t })).status).toBe(400);
    const del = await call("/v1/me", { method: "DELETE", body: { confirm: true }, token: t });
    expect(del.status).toBe(200);
    expect(del.json.message).toMatch(/Cancel it in Google Play or the App Store/);
    expect(await store.getScan("s1")).toBeUndefined();
    expect((await call("/v1/me", { token: t })).status).toBe(401);
  });
  it("deletion works on the durable store too", async () => {
    const f = fakeUpstash();
    const store = new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
    const { call, login } = build({}, store as never);
    const t = await login();
    const me = await call("/v1/me", { token: t });
    await store.putScan({ id: "s1", accountId: me.json.accountId, createdAt: "2026-12-01T10:00:00.000Z", kind: "text", candidates: ["x"], dataSource: "real", priceCalls: 0, spentFrom: "free" });
    await call("/v1/me", { method: "DELETE", body: { confirm: true }, token: t });
    expect(await store.getScan("s1")).toBeUndefined();
    expect(await store.getAccount(me.json.accountId)).toBeUndefined();
  });
  it("sign out everywhere ends older sessions", async () => {
    const { call, login } = build();
    const t = await login();
    expect((await call("/v1/me", { token: t })).status).toBe(200);
    await call("/v1/auth/signout-all", { method: "POST", body: {}, token: t });
    expect((await call("/v1/me", { token: t })).status).toBe(401);
  });
});

describe("3.6 image bytes", () => {
  it("rejects bytes that are not the image type claimed", async () => {
    const { call, login } = build();
    const t = await login();
    const fake = Buffer.alloc(2000, 7).toString("base64");
    const r = await call("/v1/scans/photo", { body: { imageBase64: fake, mime: "image/jpeg" }, token: t });
    expect(r.status).toBe(415);
    expect(await left(call, t)).toBe(5);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 1)]).toString("base64");
    expect((await call("/v1/scans/photo", { body: { imageBase64: png, mime: "image/jpeg" }, token: t })).status).toBe(415);
    expect((await call("/v1/scans/photo", { body: { imageBase64: png, mime: "image/png" }, token: t })).status).toBe(200);
  });
});

describe("3.5 feedback", () => {
  it("works signed out, and rejects empty or oversize notes", async () => {
    const { call, store } = build();
    expect((await call("/v1/feedback", { body: { text: "sign in does not work", context: "signin" } })).status).toBe(200);
    expect((store as FileStore).feedback).toHaveLength(1);
    expect((await call("/v1/feedback", { body: { text: "x" } })).status).toBe(400);
    expect((await call("/v1/feedback", { body: { text: "y".repeat(2001) } })).status).toBe(400);
  });
});

describe("3.6 the built hosted bundle carries no sample data", () => {
  it("api/_p*.js unpacked has no sample item names, example links, dev identity or mock purchases", async () => {
    const { gunzipSync } = await import("node:zlib");
    const dir = new URL("../../../api/", import.meta.url);
    const packed = [0, 1, 2, 3].map((i) => readFileSync(new URL(`_p${i}.js`, dir), "utf8").match(/"([A-Za-z0-9+/=]+)"/)?.[1] ?? "").join("");
    const text = gunzipSync(Buffer.from(packed, "base64")).toString();
    expect(text.length).toBeGreaterThan(100000);
    for (const bad of ["Fiesta Ware", "Butterprint", "example.invalid", "dev:phil", "mock:scanner", "MockSold", "MockNaming", "MockPurchaseVerifier", "DevIdentityVerifier"]) {
      expect(text.includes(bad), bad).toBe(false);
    }
    expect(text.includes("claimTransaction")).toBe(true);
  });
});
