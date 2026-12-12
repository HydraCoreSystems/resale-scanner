import { randomBytes } from "node:crypto";
import { createApp } from "./app";
import { AppleIdentityVerifier, GoogleIdentityVerifier, Sessions, UnconfiguredAppleVerifier, UnconfiguredGoogleVerifier } from "./auth";
import { createGooglePlayVerifier } from "./google-play";
import { createStore } from "./durable-store";
import { buildStatus } from "./health";
import { CompSniper } from "./providers/compsniper";
import { UnavailableNaming, UnavailableSold } from "./providers/unavailable";
import { SerpApiLens } from "./providers/serpapi";
import { UpcItemDb } from "./providers/upcitemdb";
import { createPurchaseVerifier, UnconfiguredPurchaseVerifier } from "./subscriptions";

/**
 * Serverless build of the scanner app, for Vercel. This entry fails closed. It never imports sample data, development
 * identity or mock purchases, so a missing value means a feature answers 503 and nothing is invented.
 *
 * - Naming and sold prices: with no key the provider answers 503, the route refunds the scan and the phone says the
 *   data is not available. No invented items, no invented sales.
 * - Store: with the Upstash variables the store is durable. Without them the app refuses every request except /health,
 *   because accounts, balances and history would vanish on a cold start.
 * - Identity and purchases: real verifiers when configured, otherwise ones that refuse everything.
 * - SESSION_SECRET must be set. Without it the app refuses every request, since a random secret would sign everybody out
 *   on each cold start.
 */
export function createServerlessApp() {
  const env = process.env;
  const log = (m: string) => console.log(`[server] ${m}`);
  const naming = env.SERPAPI_KEY ? new SerpApiLens(env.SERPAPI_KEY) : new UnavailableNaming();
  const barcode = new UpcItemDb(env.UPCITEMDB_USER_KEY);
  const sold = env.COMPSNIPER_KEY ? new CompSniper(env.COMPSNIPER_KEY) : new UnavailableSold();
  const identity = env.APPLE_BUNDLE_ID ? new AppleIdentityVerifier(env.APPLE_BUNDLE_ID) : new UnconfiguredAppleVerifier();
  const purchases = env.APPLE_BUNDLE_ID ? createPurchaseVerifier(env) : new UnconfiguredPurchaseVerifier(["APPLE_BUNDLE_ID"]);
  const googleIdentity = env.GOOGLE_WEB_CLIENT_ID ? new GoogleIdentityVerifier(env.GOOGLE_WEB_CLIENT_ID.trim()) : new UnconfiguredGoogleVerifier();
  const googlePlay = createGooglePlayVerifier(env);
  const { store, durable } = createStore(env, log, { filePath: env.DATA_FILE });
  const secret = env.SESSION_SECRET?.trim() || "";

  return createApp({
    store,
    naming,
    barcode,
    sold,
    identity,
    googleIdentity,
    googlePlay,
    status: buildStatus(env, durable, { hosted: true, sessionSecret: secret.length >= 16 }),
    sessions: new Sessions(secret || randomBytes(32).toString("hex")),
    purchases,
    probe: durable ? () => (store.ping ? store.ping() : Promise.resolve(false)) : undefined,
    rateSecret: secret || undefined,
  });
}
