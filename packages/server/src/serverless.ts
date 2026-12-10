import { randomBytes } from "node:crypto";
import { createApp } from "./app";
import { AppleIdentityVerifier, DevIdentityVerifier, GoogleIdentityVerifier, Sessions, UnconfiguredGoogleVerifier } from "./auth";
import { MockGooglePlayVerifier, createGooglePlayVerifier } from "./google-play";
import { createStore } from "./durable-store";
import { buildStatus } from "./health";
import { CompSniper } from "./providers/compsniper";
import { MockBarcode, MockNaming, MockSold } from "./providers/mock";
import { SerpApiLens } from "./providers/serpapi";
import { UpcItemDb } from "./providers/upcitemdb";
import { createPurchaseVerifier, MockPurchaseVerifier } from "./subscriptions";

/**
 * Serverless build of the scanner app, for Vercel.
 *
 * Differences from src/index.ts (the long running local server):
 * - No port and no serve() call. The platform calls the handler per request.
 * - The store comes from createStore, the same factory the local server uses.
 *   With the Upstash variables set it is durable across cold starts. Without
 *   them it falls back to a FileStore with no path, which is in memory only:
 *   a serverless filesystem does not persist, and accounts and scans then
 *   live only as long as the warm instance lives and are lost on a cold
 *   start, a redeploy, or a move to a parallel instance. DATA_FILE is passed
 *   through for parity with the local server; it stays unset on Vercel.
 * - Purchases mirror the local server too. With APPLE_BUNDLE_ID set, the real
 *   verifier from createPurchaseVerifier runs; it answers not configured and
 *   grants nothing until the App Store Server API key variables are set.
 *   Without a bundle id, the mock verifier stays for local development only.
 * - SESSION_SECRET must be set in the host environment. Sessions are signed
 *   tokens, so a stable secret keeps a signed in phone signed in across cold
 *   starts even though the in memory account rows do not survive one.
 */
export function createServerlessApp() {
  const env = process.env;
  const log = (m: string) => console.log(`[server] ${m}`);
  const naming = env.SERPAPI_KEY ? new SerpApiLens(env.SERPAPI_KEY) : new MockNaming();
  const barcode =
    env.USE_MOCK_BARCODE === "1" ? new MockBarcode() : new UpcItemDb(env.UPCITEMDB_USER_KEY);
  const sold = env.COMPSNIPER_KEY ? new CompSniper(env.COMPSNIPER_KEY) : new MockSold();
  const identity = env.APPLE_BUNDLE_ID
    ? new AppleIdentityVerifier(env.APPLE_BUNDLE_ID)
    : new DevIdentityVerifier();
  const purchases = env.APPLE_BUNDLE_ID
    ? createPurchaseVerifier(env)
    : new MockPurchaseVerifier();
  const googleIdentity = env.GOOGLE_WEB_CLIENT_ID
    ? new GoogleIdentityVerifier(env.GOOGLE_WEB_CLIENT_ID.trim())
    : env.APPLE_BUNDLE_ID
      ? new UnconfiguredGoogleVerifier()
      : new DevIdentityVerifier();
  const googlePlay =
    env.APPLE_BUNDLE_ID || env.GOOGLE_PLAY_PACKAGE_NAME ? createGooglePlayVerifier(env) : new MockGooglePlayVerifier();
  const { store, durable } = createStore(env, log, { filePath: env.DATA_FILE });
  const secret = env.SESSION_SECRET || randomBytes(32).toString("hex");

  return createApp({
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
}
