import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier, createPurchaseVerifier } from "../src/subscriptions";
import { DurableStore, UpstashRest } from "../src/durable-store";
import { fakeUpstash } from "./fake-upstash";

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
    const doFetch = fakeUpstash().doFetch;
    const mk = () => createApp(deps(new MockPurchaseVerifier(), new DurableStore(new UpstashRest("https://x", "tok", doFetch)) as never));
    const first = mk();
    const token = await signedIn(first);
    expect((await post(first, token, "mock:scanner.pack25:t1")).status).toBe(200);
    const cold = mk(); // new app and new store object, same hosted data
    const me = (await (await cold.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { entitlement: { packBalance: number } };
    expect(me.entitlement.packBalance).toBe(25);
  });
});
