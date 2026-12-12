import { describe, expect, it } from "vitest";
import { DurableStore, UpstashRest, createStore } from "../src/durable-store";
import { FileStore, type Account, type ScanRecord } from "../src/store";
import { fakeUpstash } from "./fake-upstash";

const acct = (id: string, sub: string): Account => ({ id, appleSub: sub, createdAt: "2026-11-08T00:00:00Z", freeUsed: 1, subscription: null, monthUsed: 0, monthStart: null, packBalance: 3, seenTransactions: ["t1"] });
const scan = (id: string, accountId: string, createdAt: string): ScanRecord => ({ id, accountId, createdAt, kind: "photo", candidates: ["a"], dataSource: "mock", priceCalls: 0, spentFrom: "free" });

describe("DurableStore", () => {
  const make = () => { const f = fakeUpstash(); return { f, store: new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch)) }; };

  it("round trips accounts by id and by Apple subject, and survives a new instance", async () => {
    const { f, store } = make();
    await store.putAccount(acct("a1", "sub1"));
    expect(await store.getAccount("a1")).toEqual(acct("a1", "sub1"));
    expect((await store.getAccountByApple("sub1"))?.id).toBe("a1");
    expect(await store.getAccountByApple("nobody")).toBeUndefined();
    const after = new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
    expect((await after.getAccount("a1"))?.packBalance).toBe(3);
  });

  it("lists scans newest first, per account, honoring the limit", async () => {
    const { store } = make();
    await store.putScan(scan("s1", "a1", "2026-11-01T00:00:00Z"));
    await store.putScan(scan("s2", "a1", "2026-11-03T00:00:00Z"));
    await store.putScan(scan("s3", "a1", "2026-11-02T00:00:00Z"));
    await store.putScan(scan("x1", "a2", "2026-11-04T00:00:00Z"));
    expect((await store.listScans("a1", 10)).map((s) => s.id)).toEqual(["s2", "s3", "s1"]);
    expect((await store.listScans("a1", 2)).map((s) => s.id)).toEqual(["s2", "s3"]);
    expect(await store.listScans("nobody", 5)).toEqual([]);
  });

  it("deletes a scan and removes it from the account list", async () => {
    const { store } = make();
    await store.putScan(scan("s1", "a1", "2026-11-01T00:00:00Z"));
    await store.deleteScan("s1");
    expect(await store.getScan("s1")).toBeUndefined();
    expect(await store.listScans("a1", 10)).toEqual([]);
  });

  it("caches with an expiry", async () => {
    const { f, store } = make();
    await store.putCache("k", { rows: [], fetchedAt: 5, vendor: "v" });
    expect((await store.getCache("k"))?.fetchedAt).toBe(5);
    expect(f.log.some((c) => c[0] === "SET" && c[1] === "rs:cache:k" && c.includes("EX"))).toBe(true);
  });

  it("fails loudly on a bad token instead of pretending", async () => {
    const f = fakeUpstash();
    const bad = new DurableStore(new UpstashRest("https://x.example", "wrong", f.doFetch));
    await expect(bad.getAccount("a1")).rejects.toThrow(/401/);
  });
});

describe("createStore", () => {
  it("uses the in memory store and logs plainly that data will not persist when nothing is set", () => {
    const lines: string[] = [];
    const { store, durable } = createStore({}, (m) => lines.push(m));
    expect(durable).toBe(false);
    expect(store).toBeInstanceOf(FileStore);
    expect(lines.join(" ")).toMatch(/IN MEMORY/);
    expect(lines.join(" ")).toMatch(/will NOT persist/);
  });

  it("uses the in memory store when only one of the two variables is set", () => {
    expect(createStore({ UPSTASH_REDIS_REST_URL: "https://x" }, () => {}).durable).toBe(false);
  });

  it("uses the durable store with Upstash names or Vercel KV names", () => {
    expect(createStore({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }, () => {}).durable).toBe(true);
    expect(createStore({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" }, () => {}).durable).toBe(true);
  });
});
