/**
 * What the server can say about its own state, with no secret values and no user data.
 *
 * "configured" means the variable values are present on the server. It does NOT prove the vendor accepts them.
 * Proof comes only from the hand checks in docs/build-reports, which the desk records and then switches on with
 * SOLD_DATA_VERIFIED=1. Until then the app does not describe the data as real recorded sales.
 */

export type ProviderState = "live" | "sample" | "unavailable";
export type ConfigState = "configured" | "not_configured" | "sample";

export interface ServerStatus {
  ok: true;
  meaning: string;
  providers: {
    naming: ProviderState;
    barcode: ProviderState;
    sold: ProviderState;
    /** True only when sold is live AND the desk has set SOLD_DATA_VERIFIED=1 after hand checks. */
    soldVerified: boolean;
  };
  store: "durable" | "memory";
  /**
   * hosted is a build that never uses sample data. ready is false when it must refuse requests (no durable store or no
   * session secret), so nothing is created that a cold start would lose.
   */
  hosted: boolean;
  ready: boolean;
  /** Present when the server checks its store live: true means a real write and read just answered. ready is false when it did not. */
  storeAnswered?: boolean;
  signIn: { apple: ConfigState; google: ConfigState };
  purchases: { apple: ConfigState; google: ConfigState };
  /**
   * Whether the app may offer purchases for each store. On a hosted server this needs ALL of: the store verifier is
   * configured, history is durable, the server is ready, sold data is live and verified by the desk, and the desk has set
   * PURCHASES_VERIFIED=1. Anything less means purchases are paused. Existing buyers keep what they bought.
   */
  purchasesOpen: { apple: boolean; google: boolean };
}

export interface HealthEnv {
  APPLE_BUNDLE_ID?: string;
  APPLE_IAP_KEY_ID?: string;
  APPLE_IAP_ISSUER_ID?: string;
  APPLE_IAP_KEY_P8?: string;
  APPLE_ROOT_CERTS_B64?: string;
  SERPAPI_KEY?: string;
  COMPSNIPER_KEY?: string;
  USE_MOCK_BARCODE?: string;
  SOLD_DATA_VERIFIED?: string;
  /** Set to 1 by the desk only after the purchase chain (store verification, grant, restore, renewal) is proved by hand. */
  PURCHASES_VERIFIED?: string;
  GOOGLE_WEB_CLIENT_ID?: string;
  GOOGLE_PLAY_PACKAGE_NAME?: string;
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?: string;
  GOOGLE_PLAY_SERVICE_ACCOUNT_KEY?: string;
}

const has = (v: string | undefined) => !!v && v.trim().length > 0;

/** Production mode is the same switch the serverless entry uses: a bundle id means real verifiers. */
export function isProduction(env: HealthEnv): boolean {
  return has(env.APPLE_BUNDLE_ID);
}

export interface BuildOptions {
  /** True for the hosted entry, which has no sample data at all. */
  hosted?: boolean;
  /** True when SESSION_SECRET is present and long enough. Only checked on hosted builds. */
  sessionSecret?: boolean;
}

export function buildStatus(env: HealthEnv, storeDurable: boolean, opts: BuildOptions = {}): ServerStatus {
  const hosted = opts.hosted === true;
  const production = hosted || isProduction(env);
  const soldLive = has(env.COMPSNIPER_KEY);

  const appleKeys = ["APPLE_IAP_KEY_ID", "APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_P8", "APPLE_ROOT_CERTS_B64"] as const;
  const appleConfigured = production && has(env.APPLE_BUNDLE_ID) && appleKeys.every((k) => has(env[k]));
  const applePurchases: ConfigState = hosted ? (appleConfigured ? "configured" : "not_configured") : !production ? "sample" : appleConfigured ? "configured" : "not_configured";

  const googleKeys = ["GOOGLE_PLAY_PACKAGE_NAME", "GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PLAY_SERVICE_ACCOUNT_KEY"] as const;
  const googlePlayOn = production || has(env.GOOGLE_PLAY_PACKAGE_NAME);
  const googleConfigured = googlePlayOn && googleKeys.every((k) => has(env[k]));
  const googlePurchases: ConfigState = !googlePlayOn ? "sample" : googleConfigured ? "configured" : "not_configured";

  const ready = !hosted || (storeDurable && opts.sessionSecret === true);
  const provedForSale = storeDurable && ready && soldLive && env.SOLD_DATA_VERIFIED === "1" && env.PURCHASES_VERIFIED === "1";
  return {
    ok: true,
    meaning:
      "configured means the values are present on the server. It does not prove the vendor accepts them. live means a vendor key is set. sample means built in sample data.",
    providers: {
      naming: has(env.SERPAPI_KEY) ? "live" : hosted ? "unavailable" : "sample",
      barcode: !hosted && env.USE_MOCK_BARCODE === "1" ? "sample" : "live",
      sold: soldLive ? "live" : hosted ? "unavailable" : "sample",
      soldVerified: soldLive && env.SOLD_DATA_VERIFIED === "1",
    },
    store: storeDurable ? "durable" : "memory",
    hosted,
    ready,
    signIn: {
      apple: hosted ? (has(env.APPLE_BUNDLE_ID) ? "configured" : "not_configured") : production ? "configured" : "sample",
      google: has(env.GOOGLE_WEB_CLIENT_ID) ? "configured" : production ? "not_configured" : "sample",
    },
    purchases: { apple: applePurchases, google: googlePurchases },
    purchasesOpen: {
      apple: applePurchases === "sample" || (applePurchases === "configured" && provedForSale),
      google: googlePurchases === "sample" || (googlePurchases === "configured" && provedForSale),
    },
  };
}
