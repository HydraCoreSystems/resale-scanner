/**
 * What the server can say about its own state, with no secret values and no user data.
 *
 * "configured" means the variable values are present on the server. It does NOT prove the vendor accepts them.
 * Proof comes only from the hand checks in docs/build-reports, which the desk records and then switches on with
 * SOLD_DATA_VERIFIED=1. Until then the app does not describe the data as real recorded sales.
 */

export type ProviderState = "live" | "sample";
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
  signIn: { apple: ConfigState; google: ConfigState };
  purchases: { apple: ConfigState; google: ConfigState };
  /** Whether the app may offer purchases for each store: the verifier is configured AND history is durable. */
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

export function buildStatus(env: HealthEnv, storeDurable: boolean): ServerStatus {
  const production = isProduction(env);
  const soldLive = has(env.COMPSNIPER_KEY);

  const appleKeys = ["APPLE_IAP_KEY_ID", "APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_P8", "APPLE_ROOT_CERTS_B64"] as const;
  const appleConfigured = production && appleKeys.every((k) => has(env[k]));
  const applePurchases: ConfigState = !production ? "sample" : appleConfigured ? "configured" : "not_configured";

  const googleKeys = ["GOOGLE_PLAY_PACKAGE_NAME", "GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PLAY_SERVICE_ACCOUNT_KEY"] as const;
  const googlePlayOn = production || has(env.GOOGLE_PLAY_PACKAGE_NAME);
  const googleConfigured = googlePlayOn && googleKeys.every((k) => has(env[k]));
  const googlePurchases: ConfigState = !googlePlayOn ? "sample" : googleConfigured ? "configured" : "not_configured";

  return {
    ok: true,
    meaning:
      "configured means the values are present on the server. It does not prove the vendor accepts them. live means a vendor key is set. sample means built in sample data.",
    providers: {
      naming: has(env.SERPAPI_KEY) ? "live" : "sample",
      barcode: env.USE_MOCK_BARCODE === "1" ? "sample" : "live",
      sold: soldLive ? "live" : "sample",
      soldVerified: soldLive && env.SOLD_DATA_VERIFIED === "1",
    },
    store: storeDurable ? "durable" : "memory",
    signIn: {
      apple: production ? "configured" : "sample",
      google: has(env.GOOGLE_WEB_CLIENT_ID) ? "configured" : production ? "not_configured" : "sample",
    },
    purchases: { apple: applePurchases, google: googlePurchases },
    purchasesOpen: {
      apple: applePurchases === "sample" || (applePurchases === "configured" && storeDurable),
      google: googlePurchases === "sample" || (googlePurchases === "configured" && storeDurable),
    },
  };
}
