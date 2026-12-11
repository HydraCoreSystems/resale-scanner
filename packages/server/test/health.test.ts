import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { MockGooglePlayVerifier } from "../src/google-play";
import { buildStatus } from "../src/health";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier } from "../src/subscriptions";

const naming = { id: "test-double-naming", dataSource: "mock" as const, async matchImage() { return []; } };
const barcode = { id: "test-double-barcode", dataSource: "mock" as const, async lookup() { return null; } };
const sold = { id: "test-double", dataSource: "mock" as const, async fetchSold() { return []; } };

const SECRETS = {
  SERPAPI_KEY: "serp-secret-value-111",
  COMPSNIPER_KEY: "comp-secret-value-222",
  APPLE_IAP_KEY_P8: "-----BEGIN PRIVATE KEY-----apple-secret-333",
  APPLE_IAP_KEY_ID: "applekeyid444",
  APPLE_IAP_ISSUER_ID: "appleissuer555",
  APPLE_ROOT_CERTS_B64: "cm9vdA==",
  GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: "-----BEGIN PRIVATE KEY-----google-secret-666",
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: "svc-account-777@project.iam.gserviceaccount.com",
  GOOGLE_PLAY_PACKAGE_NAME: "com.gatheringmoss.resalescanner",
  GOOGLE_WEB_CLIENT_ID: "123456-web.apps.googleusercontent.com",
  APPLE_BUNDLE_ID: "com.gatheringmoss.resalescanner",
};

describe("buildStatus", () => {
  it("local development with nothing set: everything is sample, nothing is verified, purchases stay open for testing", () => {
    const s = buildStatus({}, false);
    expect(s.providers).toEqual({ naming: "sample", barcode: "live", sold: "sample", soldVerified: false });
    expect(s.store).toBe("memory");
    expect(s.signIn).toEqual({ apple: "sample", google: "sample" });
    expect(s.purchases).toEqual({ apple: "sample", google: "sample" });
    expect(s.purchasesOpen).toEqual({ apple: true, google: true });
  });

  it("production with nothing else set: sample data, sign in with Google not configured, purchases closed", () => {
    const s = buildStatus({ APPLE_BUNDLE_ID: "com.example.app" }, false);
    expect(s.providers.naming).toBe("sample");
    expect(s.providers.sold).toBe("sample");
    expect(s.signIn).toEqual({ apple: "configured", google: "not_configured" });
    expect(s.purchases).toEqual({ apple: "not_configured", google: "not_configured" });
    expect(s.purchasesOpen).toEqual({ apple: false, google: false });
  });

  it("a vendor key makes a provider live but never verified on its own", () => {
    const s = buildStatus({ SERPAPI_KEY: "k", COMPSNIPER_KEY: "k" }, true);
    expect(s.providers).toMatchObject({ naming: "live", sold: "live", soldVerified: false });
  });

  it("soldVerified needs the sold key AND the desk's SOLD_DATA_VERIFIED=1", () => {
    expect(buildStatus({ COMPSNIPER_KEY: "k", SOLD_DATA_VERIFIED: "1" }, true).providers.soldVerified).toBe(true);
    expect(buildStatus({ SOLD_DATA_VERIFIED: "1" }, true).providers.soldVerified).toBe(false);
    expect(buildStatus({ COMPSNIPER_KEY: "k", SOLD_DATA_VERIFIED: "true" }, true).providers.soldVerified).toBe(false);
  });

  it("a configured purchase verifier is not open while history lives only in memory", () => {
    const env = { ...SECRETS };
    expect(buildStatus(env, false).purchases).toEqual({ apple: "configured", google: "configured" });
    expect(buildStatus(env, false).purchasesOpen).toEqual({ apple: false, google: false });
    expect(buildStatus({ ...env, SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" }, true).purchasesOpen).toEqual({ apple: true, google: true });
  });

  it("purchases stay paused until the desk proves BOTH sold data and the purchase chain", () => {
    const base = { ...SECRETS };
    expect(buildStatus(base, true).purchasesOpen).toEqual({ apple: false, google: false });
    expect(buildStatus({ ...base, SOLD_DATA_VERIFIED: "1" }, true).purchasesOpen).toEqual({ apple: false, google: false });
    expect(buildStatus({ ...base, PURCHASES_VERIFIED: "1" }, true).purchasesOpen).toEqual({ apple: false, google: false });
    expect(buildStatus({ ...base, SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "true" }, true).purchasesOpen).toEqual({ apple: false, google: false });
    expect(buildStatus({ ...base, SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" }, true, { hosted: true, sessionSecret: true }).purchasesOpen).toEqual({ apple: true, google: true });
    // a hosted server with no session secret is not ready, so nothing is for sale
    expect(buildStatus({ ...base, SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" }, true, { hosted: true, sessionSecret: false }).purchasesOpen).toEqual({ apple: false, google: false });
    // sold data key missing
    expect(buildStatus({ ...SECRETS, COMPSNIPER_KEY: undefined, SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1" }, true, { hosted: true, sessionSecret: true }).purchasesOpen).toEqual({ apple: false, google: false });
  });

  it("one missing Google Play value keeps Google purchases not configured", () => {
    const { GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: _drop, ...env } = SECRETS;
    const s = buildStatus(env, true);
    expect(s.purchases.google).toBe("not_configured");
    expect(s.purchasesOpen.google).toBe(false);
  });

  it("the status never contains a secret value or user data", () => {
    const text = JSON.stringify(buildStatus(SECRETS, true));
    for (const v of Object.values(SECRETS)) expect(text).not.toContain(v);
    expect(text).not.toMatch(/BEGIN PRIVATE KEY|serp-secret|comp-secret|@project/);
  });
});

const mk = (status?: ReturnType<typeof buildStatus>) =>
  createApp({
    store: new FileStore(),
    naming, barcode, sold,
    identity: new DevIdentityVerifier(),
    sessions: new Sessions("test-secret-test-secret-test-secret"),
    purchases: new MockPurchaseVerifier(),
    googlePlay: new MockGooglePlayVerifier(),
    status,
  });

const post = (body: unknown, token?: string) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

async function signedIn(app: ReturnType<typeof mk>) {
  const r = await app.request("/v1/auth/apple", post({ identityToken: "dev:tester" }));
  return ((await r.json()) as { token: string }).token;
}

describe("GET /health", () => {
  it("answers only ok when no status is wired in", async () => {
    expect(await (await mk().request("/health")).json()).toEqual({ ok: true });
  });
  it("answers the status, with ok still true", async () => {
    const status = buildStatus({ APPLE_BUNDLE_ID: "x" }, false);
    const body = (await (await mk(status).request("/health")).json()) as { ok: boolean; store: string };
    expect(body.ok).toBe(true);
    expect(body.store).toBe("memory");
  });
  it("needs no sign in", async () => {
    expect((await mk(buildStatus({}, false)).request("/health")).status).toBe(200);
  });
});

describe("durability guard on purchases", () => {
  const prod = { ...SECRETS };

  it("refuses a Google Play purchase in production while history is only in memory, and grants nothing", async () => {
    const app = mk(buildStatus(prod, false));
    const token = await signedIn(app);
    const r = await app.request("/v1/purchases/google", post({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:order-1" }, token));
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: string }).error).toMatch(/paused/i);
    const me = (await (await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { entitlement: { packBalance: number } };
    expect(me.entitlement.packBalance).toBe(0);
  });

  it("refuses an Apple purchase the same way", async () => {
    const app = mk(buildStatus(prod, false));
    const token = await signedIn(app);
    const r = await app.request("/v1/purchases", post({ signedTransaction: "mock:scanner.pack25:tx-1" }, token));
    expect(r.status).toBe(503);
  });

  it("with durable history the same purchase grants, and grants exactly once", async () => {
    const app = mk(buildStatus(prod, true));
    const token = await signedIn(app);
    const body = post({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:order-1" }, token);
    const first = await app.request("/v1/purchases/google", body);
    expect(first.status).toBe(200);
    const again = await app.request("/v1/purchases/google", post({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:order-1" }, token));
    expect(again.status).toBe(200);
    const me = (await (await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { entitlement: { packBalance: number } };
    expect(me.entitlement.packBalance).toBe(25);
  });

  it("local development with mock purchases is not guarded, so tests and local runs still work", async () => {
    const app = mk(buildStatus({}, false));
    const token = await signedIn(app);
    const r = await app.request("/v1/purchases/google", post({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:order-9" }, token));
    expect(r.status).toBe(200);
  });
});
