import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier, createPurchaseVerifier } from "../src/subscriptions";
import { DurableStore, UpstashRest } from "../src/durable-store";

// Stand ins for the vendor providers. Test doubles, not vendor code.
const naming = { id: "test-double-naming", dataSource: "mock" as const, async matchImage() { return []; } };
const barcode = { id: "test-double-barcode", dataSource: "mock" as const, async lookup() { return null; } };
const sold = { id: "test-double", dataSource: "mock" as const, async fetchSold() { return []; } };

async function signedIn(app: ReturnType<typeof createApp>) {
  const r = await app.request("/v1/auth/apple", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identityToken: "dev:phil" }) });
  return ((await r.json()) as { token: string }).token;
}
const post = (app: ReturnType<typeof createApp>, token: string, signedTransaction: string) =>
  app.request("/v1/purchases", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ signedTransaction }) });

const deps = (purchases: ReturnType<typeof createPurchaseVerifier> | MockPurchaseVerifier, store = new FileStore()) => ({
  store, naming, barcode, sold, identity: new DevIdentityVerifier(), sessions: new Sessions("test-secret-test-secret"), purchases,
});

describe("POST /v1/purchases", () => {
  it("answers 503 not configured, and grants nothing, when Apple variables are absent", async () => {
    const app = createApp(deps(createPurchaseVerifier({})));
    const token = await signedIn(app);
    const res = await post(app, token, "mock:scanner.pack25:abc");
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/not switched on/);
    const me = (await (await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { entitlement: { packBalance: number } };
    expect(me.entitlement.packBalance).toBe(0);
  });

  it("answers 503 and grants nothing when a root certificate cannot be read, and does not crash at startup", async () => {
    const real = createPurchaseVerifier({ APPLE_IAP_KEY_ID: "K", APPLE_IAP_ISSUER_ID: "I", APPLE_IAP_KEY_P8: "P", APPLE_BUNDLE_ID: "com.gatheringmoss.resalescanner", APPLE_ROOT_CERTS_B64: "AAAA" });
    const app = createApp(deps(real));
    const res = await post(app, await signedIn(app), "mock:scanner.pack25:abc");
    expect(res.status).toBe(503);
  });

  it("still works end to end with the mock verifier in development", async () => {
    const app = createApp(deps(new MockPurchaseVerifier()));
    const token = await signedIn(app);
    const res = await post(app, token, "mock:scanner.pack25:abc");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { entitlement: { packBalance: number } }).entitlement.packBalance).toBe(25);
  });

  it("runs the whole app against the durable store (test double Redis), including a cold start", async () => {
    const kv = new Map<string, string>();
    const z = new Map<string, Map<string, number>>();
    const run = (c: (string | number)[]): unknown => {
      const [op, ...a] = c.map(String);
      if (op === undefined) throw new Error("fake redis: empty command");
      // Every command the store sends carries its arguments; a missing one is a bug in the test, so fail loudly.
      const arg = (i: number): string => {
        const v = a[i];
        if (v === undefined) throw new Error(`fake redis: ${op} is missing argument ${i}`);
        return v;
      };
      if (op === "GET") return kv.get(arg(0)) ?? null;
      if (op === "SET") { kv.set(arg(0), arg(1)); return "OK"; }
      if (op === "DEL") return kv.delete(arg(0)) ? 1 : 0;
      if (op === "MGET") return a.map((k) => kv.get(k) ?? null);
      if (op === "ZADD") { const s = z.get(arg(0)) ?? new Map(); s.set(arg(2), Number(arg(1))); z.set(arg(0), s); return 1; }
      if (op === "ZREM") { z.get(arg(0))?.delete(arg(1)); return 1; }
      if (op === "ZREVRANGE") return [...(z.get(arg(0)) ?? new Map<string, number>()).entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
      return null;
    };
    const doFetch = (async (url: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      const out = String(url).endsWith("/pipeline") ? b.map((c: (string | number)[]) => ({ result: run(c) })) : { result: run(b) };
      return new Response(JSON.stringify(out), { status: 200 });
    }) as unknown as typeof fetch;
    const mk = () => createApp(deps(new MockPurchaseVerifier(), new DurableStore(new UpstashRest("https://x", "t", doFetch)) as never));
    const first = mk();
    const token = await signedIn(first);
    expect((await post(first, token, "mock:scanner.pack25:t1")).status).toBe(200);
    const cold = mk(); // new app and new store object, same hosted data
    const me = (await (await cold.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { entitlement: { packBalance: number } };
    expect(me.entitlement.packBalance).toBe(25);
  });
});
