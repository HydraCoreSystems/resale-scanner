import { SignJWT, createLocalJWKSet, exportJWK, exportPKCS8, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { DevIdentityVerifier, GoogleIdentityVerifier, Sessions, UnconfiguredGoogleVerifier } from "../src/auth";
import { DurableStore, UpstashRest } from "../src/durable-store";
import { GooglePlayStoreVerifier, MockGooglePlayVerifier, PurchaseUnavailableError, createGooglePlayVerifier } from "../src/google-play";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier, PurchaseRejectedError } from "../src/subscriptions";

/**
 * TEST DOUBLES. Nothing here talks to Google. A private test key stands in for Google's signing keys, and a fake fetch
 * stands in for the Play Developer API. Real Google behavior can only be checked with a real Android client, a Google
 * Cloud OAuth client and a Play service account.
 */

const WEB_CLIENT = "123456-web.apps.googleusercontent.com";

async function googleKeys() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const jwks = createLocalJWKSet({ keys: [jwk] });
  const mint = (claims: { sub?: string; aud?: string; iss?: string; exp?: string }, key = privateKey) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setSubject(claims.sub ?? "g-subject-1")
      .setIssuer(claims.iss ?? "https://accounts.google.com")
      .setAudience(claims.aud ?? WEB_CLIENT)
      .setIssuedAt()
      .setExpirationTime(claims.exp ?? "1h")
      .sign(key);
  return { jwks, mint };
}

const naming = { id: "test-double-naming", dataSource: "mock" as const, async matchImage() { return []; } };
const barcode = { id: "test-double-barcode", dataSource: "mock" as const, async lookup() { return null; } };
const sold = { id: "test-double", dataSource: "mock" as const, async fetchSold() { return []; } };

const mkApp = (over: Partial<Parameters<typeof createApp>[0]> = {}) =>
  createApp({
    store: new FileStore(),
    naming, barcode, sold,
    identity: new DevIdentityVerifier(),
    sessions: new Sessions("test-secret-test-secret-test-secret"),
    purchases: new MockPurchaseVerifier(),
    ...over,
  });

const json = (body: unknown, token?: string) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const me = async (app: ReturnType<typeof createApp>, token: string) =>
  (await (await app.request("/v1/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { accountId: string; entitlement: { packBalance: number; plan: string } };

describe("GoogleIdentityVerifier", () => {
  it("accepts a token for our web client from Google and returns only the subject", async () => {
    const k = await googleKeys();
    expect(await new GoogleIdentityVerifier(WEB_CLIENT, k.jwks).verify(await k.mint({}))).toEqual({ sub: "g-subject-1" });
  });
  it("accepts Google's bare issuer form too", async () => {
    const k = await googleKeys();
    await expect(new GoogleIdentityVerifier(WEB_CLIENT, k.jwks).verify(await k.mint({ iss: "accounts.google.com" }))).resolves.toBeTruthy();
  });
  it("refuses a token for another client, another issuer, an expired token, and one signed by a key Google does not publish", async () => {
    const k = await googleKeys();
    const v = new GoogleIdentityVerifier(WEB_CLIENT, k.jwks);
    await expect(v.verify(await k.mint({ aud: "someone-else.apps.googleusercontent.com" }))).rejects.toThrow();
    await expect(v.verify(await k.mint({ iss: "https://evil.example.com" }))).rejects.toThrow();
    await expect(v.verify(await k.mint({ exp: "-1m" }))).rejects.toThrow();
    const other = await generateKeyPair("RS256");
    await expect(v.verify(await k.mint({}, other.privateKey))).rejects.toThrow();
    await expect(v.verify("not.a.token")).rejects.toThrow();
  });
});

describe("POST /v1/auth/google", () => {
  it("signs in with a verified Google token and creates an account keyed on the Google subject", async () => {
    const k = await googleKeys();
    const app = mkApp({ googleIdentity: new GoogleIdentityVerifier(WEB_CLIENT, k.jwks) });
    const res = await app.request("/v1/auth/google", json({ idToken: await k.mint({}) }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; entitlement: { plan: string; freeRemaining: number } };
    expect(body.entitlement).toMatchObject({ plan: "free", freeRemaining: 5 });
    expect((await me(app, body.token)).accountId).toBeTruthy();
  });

  it("signing in again with the same Google subject loads the same account", async () => {
    const k = await googleKeys();
    const app = mkApp({ googleIdentity: new GoogleIdentityVerifier(WEB_CLIENT, k.jwks) });
    const a = (await (await app.request("/v1/auth/google", json({ idToken: await k.mint({}) }))).json()) as { token: string };
    const b = (await (await app.request("/v1/auth/google", json({ idToken: await k.mint({}) }))).json()) as { token: string };
    expect((await me(app, a.token)).accountId).toBe((await me(app, b.token)).accountId);
  });

  it("refuses a bad token with 401 and creates no account", async () => {
    const k = await googleKeys();
    const store = new FileStore();
    const app = mkApp({ store, googleIdentity: new GoogleIdentityVerifier(WEB_CLIENT, k.jwks) });
    const res = await app.request("/v1/auth/google", json({ idToken: await k.mint({ aud: "wrong-client" }) }));
    expect(res.status).toBe(401);
    expect(await store.getAccountByGoogle("g-subject-1")).toBeUndefined();
  });

  it("answers 503 and signs nobody in while GOOGLE_WEB_CLIENT_ID is not set", async () => {
    const withUnconfigured = mkApp({ googleIdentity: new UnconfiguredGoogleVerifier() });
    expect((await withUnconfigured.request("/v1/auth/google", json({ idToken: "anything-at-all" }))).status).toBe(503);
    const withNone = mkApp();
    expect((await withNone.request("/v1/auth/google", json({ idToken: "anything-at-all" }))).status).toBe(503);
  });

  it("rejects a request with no token", async () => {
    expect((await mkApp({ googleIdentity: new DevIdentityVerifier() }).request("/v1/auth/google", json({}))).status).toBe(400);
  });
});

describe("Google accounts are kept apart from Apple accounts", () => {
  it("the same subject string on each provider makes two different accounts with separate balances", async () => {
    const app = mkApp({ googleIdentity: new DevIdentityVerifier() });
    const apple = (await (await app.request("/v1/auth/apple", json({ identityToken: "dev:same" }))).json()) as { token: string };
    const google = (await (await app.request("/v1/auth/google", json({ idToken: "dev:same" }))).json()) as { token: string };
    const a = await me(app, apple.token);
    const g = await me(app, google.token);
    expect(a.accountId).not.toBe(g.accountId);
    // A pack bought on the Apple account does not show on the Google account.
    await app.request("/v1/purchases", json({ signedTransaction: "mock:scanner.pack25:apple-1" }, apple.token));
    expect((await me(app, apple.token)).entitlement.packBalance).toBe(25);
    expect((await me(app, google.token)).entitlement.packBalance).toBe(0);
  });

  it("an Apple lookup never finds a Google account and a Google lookup never finds an Apple account", async () => {
    const store = new FileStore();
    const app = mkApp({ store, googleIdentity: new DevIdentityVerifier() });
    await app.request("/v1/auth/google", json({ idToken: "dev:only-google" }));
    await app.request("/v1/auth/apple", json({ identityToken: "dev:only-apple" }));
    expect(await store.getAccountByApple("dev:only-google")).toBeUndefined();
    expect(await store.getAccountByGoogle("dev:only-apple")).toBeUndefined();
    expect((await store.getAccountByGoogle("dev:only-google"))?.appleSub).toBeUndefined();
    expect((await store.getAccountByApple("dev:only-apple"))?.googleSub).toBeUndefined();
  });

  it("in the durable store the two providers write under separate key prefixes", async () => {
    const written: string[] = [];
    const doFetch = (async (_u: string, init: { body: string }) => {
      const b = JSON.parse(init.body) as (string | number)[][];
      for (const c of Array.isArray(b[0]) ? b : [b as unknown as (string | number)[]]) written.push(`${c[0]} ${c[1]}`);
      return new Response(JSON.stringify(Array.isArray(b[0]) ? b.map(() => ({ result: "OK" })) : { result: "OK" }), { status: 200 });
    }) as unknown as typeof fetch;
    const store = new DurableStore(new UpstashRest("https://x", "t", doFetch));
    const base = { createdAt: "2026-12-06T00:00:00Z", freeUsed: 0, subscription: null, monthUsed: 0, monthStart: null, packBalance: 0, seenTransactions: [] };
    await store.putAccount({ id: "a1", appleSub: "same", ...base });
    await store.putAccount({ id: "g1", googleSub: "same", ...base });
    expect(written).toContain("SET rs:apple:same");
    expect(written).toContain("SET rs:google:same");
    expect(written.filter((w) => w.startsWith("SET rs:apple:"))).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Google Play purchases
// ---------------------------------------------------------------------------------------------

const PACKAGE = "com.gatheringmoss.resalescanner";
const FUTURE = new Date(Date.now() + 20 * 86400000).toISOString();
const PAST = new Date(Date.now() - 86400000).toISOString();

/** Fake Play Developer API. `answers` maps a path fragment to a status and body. */
function fakeGoogle(answers: Record<string, { status?: number; body?: unknown }>) {
  const calls: { url: string; auth?: string }[] = [];
  const doFetch = (async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
    if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
      calls.push({ url: "token" });
      return new Response(JSON.stringify({ access_token: "test-access", expires_in: 3600 }), { status: 200 });
    }
    calls.push({ url: String(url), auth: init?.headers?.authorization });
    const hit = Object.entries(answers).find(([frag]) => String(url).includes(frag));
    if (!hit) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(hit[1].body ?? {}), { status: hit[1].status ?? 200 });
  }) as unknown as typeof fetch;
  return { doFetch, calls };
}

async function verifierWith(answers: Parameters<typeof fakeGoogle>[0]) {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const f = fakeGoogle(answers);
  const v = new GooglePlayStoreVerifier({
    packageName: PACKAGE,
    serviceAccountEmail: "play@project.iam.gserviceaccount.com",
    privateKeyPem: await exportPKCS8(privateKey),
    doFetch: f.doFetch,
  });
  return { v, f };
}

const packAnswer = (orderId = "GPA.1111-2222-3333-44444", state = "PURCHASED", productId = "scanner.pack25") => ({
  body: { productLineItem: [{ productId }], purchaseStateContext: { purchaseState: state }, orderId },
});
const subAnswer = (state: string, expiry = FUTURE, productId = "scanner.monthly", order = "GPA.5555-6666-7777-88888") => ({
  body: { subscriptionState: state, lineItems: [{ productId, expiryTime: expiry, latestSuccessfulOrderId: order }] },
});
const TOKEN = "tok-abcdefghijklmnop";

describe("GooglePlayStoreVerifier", () => {
  it("verifies a scan pack with Google and returns the order id as the transaction", async () => {
    const { v, f } = await verifierWith({ "productsv2/tokens": packAnswer() });
    expect(await v.verify("scanner.pack25", TOKEN)).toEqual({ transactionId: "GPA.1111-2222-3333-44444", productId: "scanner.pack25" });
    expect(f.calls.some((c) => c.url.includes(`/applications/${PACKAGE}/purchases/productsv2/tokens/${TOKEN}`) && c.auth === "Bearer test-access")).toBe(true);
  });

  it("verifies an active subscription and returns its expiry from Google", async () => {
    const { v } = await verifierWith({ "subscriptionsv2/tokens": subAnswer("SUBSCRIPTION_STATE_ACTIVE") });
    expect(await v.verify("scanner.monthly", TOKEN)).toEqual({ transactionId: "GPA.5555-6666-7777-88888", productId: "scanner.monthly", expiresAt: FUTURE });
  });

  it("keeps access for grace period and for a canceled subscription that has not expired yet", async () => {
    for (const state of ["SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"]) {
      const { v } = await verifierWith({ "subscriptionsv2/tokens": subAnswer(state) });
      await expect(v.verify("scanner.monthly", TOKEN)).resolves.toMatchObject({ expiresAt: FUTURE });
    }
  });

  it("refuses subscriptions that are pending, on hold, paused or expired, and ones past their expiry time", async () => {
    for (const state of ["SUBSCRIPTION_STATE_PENDING", "SUBSCRIPTION_STATE_ON_HOLD", "SUBSCRIPTION_STATE_PAUSED", "SUBSCRIPTION_STATE_EXPIRED"]) {
      const { v } = await verifierWith({ "subscriptionsv2/tokens": subAnswer(state) });
      await expect(v.verify("scanner.monthly", TOKEN)).rejects.toThrow();
    }
    const { v } = await verifierWith({ "subscriptionsv2/tokens": subAnswer("SUBSCRIPTION_STATE_ACTIVE", PAST) });
    await expect(v.verify("scanner.monthly", TOKEN)).rejects.toThrow(/expired/);
  });

  it("refuses a pending or canceled one time purchase", async () => {
    for (const state of ["PENDING", "CANCELLED"]) {
      const { v } = await verifierWith({ "productsv2/tokens": packAnswer("GPA.1", state) });
      await expect(v.verify("scanner.pack25", TOKEN)).rejects.toThrow();
    }
  });

  it("refuses a token that is for a different product than the one claimed", async () => {
    const a = await verifierWith({ "subscriptionsv2/tokens": subAnswer("SUBSCRIPTION_STATE_ACTIVE", FUTURE, "scanner.monthly") });
    await expect(a.v.verify("scanner.annual", TOKEN)).rejects.toThrow(/different product/);
    const b = await verifierWith({ "productsv2/tokens": packAnswer("GPA.1", "PURCHASED", "something.else") });
    await expect(b.v.verify("scanner.pack25", TOKEN)).rejects.toThrow(/different product/);
  });

  it("refuses unknown product ids without asking Google", async () => {
    const { v, f } = await verifierWith({});
    await expect(v.verify("scanner.free_forever", TOKEN)).rejects.toThrow(/unknown product/);
    expect(f.calls).toHaveLength(0);
  });

  it("treats a token Google does not know as a bad receipt, and Google trouble as unavailable", async () => {
    const unknown = await verifierWith({ "productsv2/tokens": { status: 404 } });
    await expect(unknown.v.verify("scanner.pack25", TOKEN)).rejects.toBeInstanceOf(PurchaseRejectedError);
    const denied = await verifierWith({ "productsv2/tokens": { status: 403 } });
    await expect(denied.v.verify("scanner.pack25", TOKEN)).rejects.toBeInstanceOf(PurchaseUnavailableError);
  });
});

describe("POST /v1/purchases/google", () => {
  const setup = async (answers: Parameters<typeof fakeGoogle>[0]) => {
    const { v } = await verifierWith(answers);
    const app = mkApp({ googlePlay: v, googleIdentity: new DevIdentityVerifier() });
    const token = ((await (await app.request("/v1/auth/google", json({ idToken: "dev:buyer" }))).json()) as { token: string }).token;
    const buy = (productId: string, purchaseToken = TOKEN) => app.request("/v1/purchases/google", json({ productId, purchaseToken }, token));
    return { app, token, buy };
  };

  it("grants a scan pack from the verified Google answer, once, however many times the receipt is sent", async () => {
    const { app, token, buy } = await setup({ "productsv2/tokens": packAnswer() });
    expect((await buy("scanner.pack25")).status).toBe(200);
    expect((await buy("scanner.pack25")).status).toBe(200);
    expect((await me(app, token)).entitlement.packBalance).toBe(25);
  });

  it("credits a second pack bought after the first was consumed, because it has a new order id", async () => {
    const answers: Parameters<typeof fakeGoogle>[0] = { "productsv2/tokens/tok-first": packAnswer("GPA.A"), "productsv2/tokens/tok-second": packAnswer("GPA.B") };
    const { app, token, buy } = await setup(answers);
    await buy("scanner.pack25", "tok-first-abcdefgh");
    await buy("scanner.pack25", "tok-second-abcdefg");
    expect((await me(app, token)).entitlement.packBalance).toBe(50);
  });

  it("grants the plan from a verified active subscription", async () => {
    const { app, token, buy } = await setup({ "subscriptionsv2/tokens": subAnswer("SUBSCRIPTION_STATE_ACTIVE") });
    expect((await buy("scanner.monthly")).status).toBe(200);
    expect((await me(app, token)).entitlement.plan).toBe("paid");
  });

  it("grants nothing for a receipt Google does not accept", async () => {
    const { app, token, buy } = await setup({ "productsv2/tokens": packAnswer("GPA.1", "CANCELLED") });
    expect((await buy("scanner.pack25")).status).toBe(400);
    expect((await me(app, token)).entitlement.packBalance).toBe(0);
  });

  it("a pending payment answers 202 pending and grants nothing", async () => {
    const { app, token, buy } = await setup({ "productsv2/tokens": packAnswer("GPA.1", "PENDING") });
    const r = await buy("scanner.pack25");
    expect(r.status).toBe(202);
    expect((await me(app, token)).entitlement.packBalance).toBe(0);
  });

  it("answers 502 and grants nothing when Google cannot be reached or refuses our service account", async () => {
    const { app, token, buy } = await setup({ "productsv2/tokens": { status: 403 } });
    expect((await buy("scanner.pack25")).status).toBe(502);
    expect((await me(app, token)).entitlement.packBalance).toBe(0);
  });

  it("answers 503 not configured, and grants nothing, while the Google Play values are absent", async () => {
    const app = mkApp({ googlePlay: createGooglePlayVerifier({}), googleIdentity: new DevIdentityVerifier() });
    const token = ((await (await app.request("/v1/auth/google", json({ idToken: "dev:buyer" }))).json()) as { token: string }).token;
    const res = await app.request("/v1/purchases/google", json({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:abc" }, token));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/not switched on/);
    expect((await me(app, token)).entitlement.packBalance).toBe(0);
  });

  it("answers 503 and grants nothing when no Google Play verifier is wired at all", async () => {
    const app = mkApp({ googleIdentity: new DevIdentityVerifier() });
    const token = ((await (await app.request("/v1/auth/google", json({ idToken: "dev:buyer" }))).json()) as { token: string }).token;
    expect((await app.request("/v1/purchases/google", json({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:abc" }, token))).status).toBe(503);
  });

  it("needs a signed in account", async () => {
    const app = mkApp({ googlePlay: new MockGooglePlayVerifier() });
    expect((await app.request("/v1/purchases/google", json({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:abc" }))).status).toBe(401);
  });

  it("the development mock grants a pack and refuses a token that is not a mock", async () => {
    const app = mkApp({ googlePlay: new MockGooglePlayVerifier(), googleIdentity: new DevIdentityVerifier() });
    const token = ((await (await app.request("/v1/auth/google", json({ idToken: "dev:buyer" }))).json()) as { token: string }).token;
    expect((await app.request("/v1/purchases/google", json({ productId: "scanner.pack25", purchaseToken: "mock:scanner.pack25:abc" }, token))).status).toBe(200);
    expect((await app.request("/v1/purchases/google", json({ productId: "scanner.pack25", purchaseToken: "real-looking-token-1" }, token))).status).toBe(400);
  });

  it("the Apple route is unchanged: it still grants from an Apple shaped answer", async () => {
    const app = mkApp();
    const token = ((await (await app.request("/v1/auth/apple", json({ identityToken: "dev:phil" }))).json()) as { token: string }).token;
    expect((await app.request("/v1/purchases", json({ signedTransaction: "mock:scanner.pack25:x1" }, token))).status).toBe(200);
    expect((await me(app, token)).entitlement.packBalance).toBe(25);
  });
});

describe("createGooglePlayVerifier", () => {
  it("is not configured until all three values are set, and names the ones missing", async () => {
    const v = createGooglePlayVerifier({ GOOGLE_PLAY_PACKAGE_NAME: PACKAGE });
    await expect(v.verify("scanner.pack25", TOKEN)).rejects.toThrow(/GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY/);
  });
  it("accepts a key stored with literal backslash n sequences", async () => {
    const { privateKey } = await generateKeyPair("RS256", { extractable: true });
    const pem = (await exportPKCS8(privateKey)).replace(/\n/g, "\\n");
    const f = fakeGoogle({ "productsv2/tokens": packAnswer() });
    const v = createGooglePlayVerifier({ GOOGLE_PLAY_PACKAGE_NAME: PACKAGE, GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: "p@x.iam.gserviceaccount.com", GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: pem }, { doFetch: f.doFetch });
    await expect(v.verify("scanner.pack25", TOKEN)).resolves.toMatchObject({ productId: "scanner.pack25" });
  });
});
