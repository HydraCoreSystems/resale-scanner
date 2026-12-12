import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { AppleIdentityVerifier, DevIdentityVerifier, GoogleIdentityVerifier, Sessions, UnconfiguredGoogleVerifier } from "./auth";
import { MockGooglePlayVerifier, createGooglePlayVerifier } from "./google-play";
import { CompSniper } from "./providers/compsniper";
import { MockBarcode, MockNaming, MockSold } from "./providers/mock";
import { UnavailableNaming, UnavailableSold } from "./providers/unavailable";
import { SerpApiLens } from "./providers/serpapi";
import { UpcItemDb } from "./providers/upcitemdb";
import { createStore } from "./durable-store";
import { buildStatus } from "./health";
import { createPurchaseVerifier, MockPurchaseVerifier } from "./subscriptions";

const env = process.env;
const log = (m: string) => console.log(`[server] ${m}`);

// The free UPCitemdb tier needs no key, so barcode lookups are always real unless USE_MOCK_BARCODE=1.
// Sample data is for local development only. With APPLE_BUNDLE_ID set (production), a missing key means unavailable, never sample.
const production = !!env.APPLE_BUNDLE_ID;
const naming = env.SERPAPI_KEY ? new SerpApiLens(env.SERPAPI_KEY) : production ? new UnavailableNaming() : new MockNaming();
const barcode = !production && env.USE_MOCK_BARCODE === "1" ? new MockBarcode() : new UpcItemDb(env.UPCITEMDB_USER_KEY);
const sold = env.COMPSNIPER_KEY ? new CompSniper(env.COMPSNIPER_KEY) : production ? new UnavailableSold() : new MockSold();
const identity = env.APPLE_BUNDLE_ID ? new AppleIdentityVerifier(env.APPLE_BUNDLE_ID) : new DevIdentityVerifier();
// Real Apple verification once the store keys are set in the environment; before that, a verifier that
// answers not configured and grants nothing. The mock verifier stays for local development only, when no
// bundle id is set at all.
const purchases = env.APPLE_BUNDLE_ID ? createPurchaseVerifier(env) : new MockPurchaseVerifier();
// Sign in with Google and Google Play. With an Apple bundle id set (production), a missing Google value means the Google
// routes answer 503 and sign in or grant nothing. With no bundle id at all (local development), dev tokens and mock purchases.
const googleIdentity = env.GOOGLE_WEB_CLIENT_ID
  ? new GoogleIdentityVerifier(env.GOOGLE_WEB_CLIENT_ID.trim())
  : env.APPLE_BUNDLE_ID
    ? new UnconfiguredGoogleVerifier()
    : new DevIdentityVerifier();
const googlePlay = env.APPLE_BUNDLE_ID || env.GOOGLE_PLAY_PACKAGE_NAME ? createGooglePlayVerifier(env) : new MockGooglePlayVerifier();
const { store, durable } = createStore(env, log, { filePath: env.DATA_FILE });

const secret = env.SESSION_SECRET || randomBytes(32).toString("hex");
if (!env.SESSION_SECRET) log("SESSION_SECRET not set: using a random one, sessions end when the server restarts.");

log(`naming: ${naming.id} (${naming.dataSource})`);
log(`barcode: ${barcode.id} (${barcode.dataSource})`);
log(`sold data: ${sold.id} (${sold.dataSource})`);
if (env.APPLE_BUNDLE_ID && !env.GOOGLE_WEB_CLIENT_ID) log("GOOGLE_WEB_CLIENT_ID not set: Sign in with Google answers 503 until it is.");
if (env.APPLE_BUNDLE_ID && !(env.GOOGLE_PLAY_PACKAGE_NAME && env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY)) log("Google Play values not all set: POST /v1/purchases/google answers 503 and grants nothing until they are.");
if (!env.APPLE_BUNDLE_ID) log("APPLE_BUNDLE_ID not set: dev sign in and mock purchases are ON. Never run this way in production.");

const app = createApp({
  store,
  naming,
  barcode,
  sold,
  identity,
  googleIdentity,
  googlePlay,
  status: buildStatus(env, durable),
  sessions: new Sessions(secret),
  purchases,
});

const port = Number(env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => log(`listening on ${port}`));
