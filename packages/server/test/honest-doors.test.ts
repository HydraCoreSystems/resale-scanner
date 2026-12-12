import { describe, expect, it } from "vitest";
import { createApp, type Deps } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { buildStatus } from "../src/health";
import { UnavailableBarcode, UnavailableNaming, UnavailableSold } from "../src/providers/unavailable";
import { FileStore, type Store } from "../src/store";
import { DurableStore, UpstashRest } from "../src/durable-store";
import { MockPurchaseVerifier } from "../src/subscriptions";
import { fakeUpstash } from "./fake-upstash";

const ENV = { SESSION_SECRET: "x".repeat(32), COMPSNIPER_KEY: "k", SERPAPI_KEY: "k", APPLE_BUNDLE_ID: "com.example.app", APPLE_IAP_KEY_ID: "a", APPLE_IAP_ISSUER_ID: "b", APPLE_IAP_KEY_P8: "c", APPLE_ROOT_CERTS_B64: "d" };
const status = (env: Record<string, string | undefined> = {}) => buildStatus({ ...ENV, ...env } as Parameters<typeof buildStatus>[0], true, { hosted: true, sessionSecret: true });

function mk(extra: Partial<Deps> = {}, env: Record<string, string | undefined> = {}) {
  let t = 1_000_000;
  const clock = { advance: (ms: number) => (t += ms) };
  const deps: Deps = {
    store: new FileStore(),
    naming: new UnavailableNaming(),
    barcode: new UnavailableBarcode(),
    sold: new UnavailableSold(),
    identity: new DevIdentityVerifier(),
    sessions: new Sessions("test-secret-test-secret-test-secret"),
    purchases: new MockPurchaseVerifier(),
    status: status(env),
    now: () => new Date(t),
    ...extra,
  };
  return { app: createApp(deps), clock, deps };
}
const json = async (r: Response) => (await r.json()) as Record<string, any>;
const signIn = async (app: ReturnType<typeof createApp>) => {
  const r = await app.request("/v1/auth/apple", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identityToken: "dev:phil" }) });
  return (await json(r)).token as string;
};

describe("item 1: ready means the store answered", () => {
  it("health says ready false and /v1 answers 503 when the store round trip fails", async () => {
    const { app } = mk({ probe: async () => false });
    const h = await json(await app.request("/health"));
    expect(h.ready).toBe(false);
    expect((await app.request("/v1/me")).status).toBe(503);
  });
  it("health says ready false when the probe throws or never answers (bounded wait)", async () => {
    const boom = mk({ probe: async () => { throw new Error("secret-token-xyz exploded"); } });
    const h1 = await boom.app.request("/health");
    expect((await json(h1)).ready).toBe(false);
    const hung = mk({ probe: () => new Promise<boolean>(() => {}), probeTimeoutMs: 30 });
    const t0 = Date.now();
    expect((await json(await hung.app.request("/health"))).ready).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
  it("health says ready true only when the probe answers, and keeps the other fields", async () => {
    const { app } = mk({ probe: async () => true });
    const h = await json(await app.request("/health"));
    expect(h.ready).toBe(true);
    expect(h.store).toBe("durable");
    expect(h.purchasesOpen).toEqual({ apple: false, google: false });
  });
  it("caches the answer so repeated health calls cannot burn the store quota, and rechecks after the window", async () => {
    let calls = 0;
    const { app, clock } = mk({ probe: async () => { calls++; return true; } });
    for (let i = 0; i < 20; i++) await app.request("/health");
    expect(calls).toBe(1);
    clock.advance(60_000);
    await app.request("/health");
    expect(calls).toBe(2);
  });
  it("a failed check is remembered briefly, then retried, so a recovered store comes back", async () => {
    let ok = false;
    let calls = 0;
    const { app, clock } = mk({ probe: async () => { calls++; return ok; } });
    expect((await json(await app.request("/health"))).ready).toBe(false);
    await app.request("/health");
    expect(calls).toBe(1);
    ok = true;
    clock.advance(30_000);
    expect((await json(await app.request("/health"))).ready).toBe(true);
  });
  it("the legal pages and scan gate follow the same answer", async () => {
    const { app } = mk({ probe: async () => false }, {});
    const del = await (await app.request("/delete-account")).text();
    expect(del).not.toContain("<form");
  });
  it("DurableStore.ping writes one named expiring key and answers true; a rejecting store answers false", async () => {
    const fake = fakeUpstash();
    const s = new DurableStore(new UpstashRest("https://x", "tok", fake.doFetch));
    expect(await s.ping()).toBe(true);
    const sets = fake.log.filter((c) => c[0] === "SET");
    expect(sets).toHaveLength(1);
    expect(sets[0]![1]).toBe("rs:health");
    expect(sets[0]).toContain("EX");
    const bad = new DurableStore(new UpstashRest("https://x", "wrong", fake.doFetch));
    expect(await bad.ping()).toBe(false);
  });
});

describe("item 1: honest error handler", () => {
  it("a store failure at sign in is an honest JSON 500, with no stack, no secret and no raw message", async () => {
    const store = new FileStore();
    (store as Store).getAccountByApple = () => { throw new Error("Durable store answered 401 token=secret-token-xyz at /var/task/handler.js:12"); };
    const { app } = mk({ store });
    const res = await app.request("/v1/auth/apple", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identityToken: "dev:phil" }) });
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toMatch(/json/);
    const text = JSON.stringify(await res.json());
    expect(text).toMatch(/Nothing was charged/);
    expect(text).not.toMatch(/secret-token|handler\.js|Durable store|at \//);
  });
});

describe("item 3: purchase grants follow the same switches as health", () => {
  const body = (s: string) => ({ method: "POST", headers: { "content-type": "application/json" }, body: s });
  it("a valid Apple receipt grants nothing while purchasesOpen is false", async () => {
    const { app } = mk();
    const token = await signIn(app);
    const res = await app.request("/v1/purchases", { ...body(JSON.stringify({ signedTransaction: "mock:scanner.pack25:abc" })), headers: { "content-type": "application/json", authorization: `Bearer ${token}` } });
    expect(res.status).toBe(503);
    expect((await json(res)).error).toMatch(/paused/i);
    const me = await json(await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } }));
    expect(me.entitlement.packBalance).toBe(0);
  });
  it("the Google route is also closed while its store is closed", async () => {
    const { app } = mk();
    const token = await signIn(app);
    const res = await app.request("/v1/purchases/google", { ...body(JSON.stringify({ productId: "scanner.pack25", purchaseToken: "tok-12345" })), headers: { "content-type": "application/json", authorization: `Bearer ${token}` } });
    expect(res.status).toBe(503);
  });
  it("grants only when the desk switches say purchases are open for that store", async () => {
    const { app } = mk({}, { SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" });
    const token = await signIn(app);
    const res = await app.request("/v1/purchases", { ...body(JSON.stringify({ signedTransaction: "mock:scanner.pack25:abc" })), headers: { "content-type": "application/json", authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
  });
  it("closes when the store stops answering even with every switch set", async () => {
    const { app } = mk({ probe: async () => false }, { SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" });
    expect((await app.request("/v1/purchases", body("{}"))).status).toBe(503);
  });
});

describe("item 6: feedback rate limit", () => {
  const note = (app: ReturnType<typeof createApp>, ip: string) =>
    app.request("/v1/feedback", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ text: "hello there" }) });
  it("limits one network to a few notes an hour with an honest 429, others unaffected", async () => {
    const { app } = mk();
    for (let i = 0; i < 5; i++) expect((await note(app, "203.0.113.9")).status).toBe(200);
    const sixth = await note(app, "203.0.113.9");
    expect(sixth.status).toBe(429);
    expect((await json(sixth)).error).toMatch(/too many/i);
    expect((await note(app, "198.51.100.4")).status).toBe(200);
  });
  it("allows the same network again after the window", async () => {
    const { app, clock } = mk();
    for (let i = 0; i < 6; i++) await note(app, "203.0.113.9");
    clock.advance(61 * 60 * 1000);
    expect((await note(app, "203.0.113.9")).status).toBe(200);
  });
  it("has a global ceiling across many networks", async () => {
    const { app } = mk();
    let last = 200;
    for (let i = 0; i < 130; i++) last = (await note(app, `10.0.${Math.floor(i / 250)}.${i % 250}`)).status;
    expect(last).toBe(429);
  });
  it("stores no raw address and no rejected note, in the durable store", async () => {
    const fake = fakeUpstash();
    const store = new DurableStore(new UpstashRest("https://x", "tok", fake.doFetch));
    const { app } = mk({ store });
    for (let i = 0; i < 7; i++) await note(app, "203.0.113.9");
    const all = JSON.stringify([...fake.kv.entries()]) + JSON.stringify(fake.log);
    expect(all).not.toContain("203.0.113.9");
    expect([...fake.kv.keys()].filter((k) => k.startsWith("rs:fb:"))).toHaveLength(5);
    expect(fake.log.some((c) => c[0] === "INCR")).toBe(true);
    expect(fake.log.some((c) => c[0] === "EXPIRE")).toBe(true);
  });
});

describe("export pages by scan id and says when it cuts", () => {
  const mkScan = (i: number, ms: number, accountId = "A") => ({ id: `s${String(i).padStart(5, "0")}`, accountId, createdAt: new Date(Date.UTC(2026, 11, 1) + ms).toISOString(), kind: "text" as const, candidates: ["x"], dataSource: "real" as const, priceCalls: 0, spentFrom: "free" as const });
  async function walk(store: Store) {
    const out: string[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await store.listScansAfter("A", after, 100);
      if (!page.length) break;
      out.push(...page.map((s) => s.id));
      after = page[page.length - 1]?.id;
      if (page.length < 100) break;
    }
    return out;
  }
  it("keeps every scan when 250 scans share one millisecond, on both stores", async () => {
    const f = fakeUpstash();
    const durable = new DurableStore(new UpstashRest("https://x.example", "tok", f.doFetch));
    const mem = new FileStore();
    for (const store of [durable, mem] as Store[]) {
      for (let i = 0; i < 250; i++) await store.putScan(mkScan(i, 5));
      const ids = await walk(store);
      expect(ids).toHaveLength(250);
      expect(new Set(ids).size).toBe(250);
    }
  });
  async function exportOf(n: number) {
    const { app, deps } = mk();
    const token = await signIn(app);
    const me = await json(await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } }));
    for (let i = 0; i < n; i++) await deps.store.putScan(mkScan(i, 5, me.accountId));
    return json(await app.request("/v1/export", { headers: { authorization: `Bearer ${token}` } }));
  }
  it("route: carries all 250 same millisecond scans and says nothing was cut", async () => {
    const r = await exportOf(250);
    expect(r.scansIncluded).toBe(250);
    expect(r.scans).toHaveLength(250);
    expect(r.truncated).toBe(false);
    expect(r.scanLimit).toBe(5000);
  });
  it("route: past the cap it keeps the newest 5000 and says so", async () => {
    const r = await exportOf(5003);
    expect(r.scans).toHaveLength(5000);
    expect(r.scansIncluded).toBe(5000);
    expect(r.truncated).toBe(true);
    expect(r.note).toMatch(/newest 5000 readable scans/);
  });
});
