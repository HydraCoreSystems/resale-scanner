import { SignJWT, importPKCS8 } from "jose";
import { PurchaseNotConfiguredError, PurchaseRejectedError, PRODUCT_ANNUAL, PRODUCT_MONTHLY, PRODUCT_PACK, type VerifiedTransaction } from "./subscriptions";

const KNOWN_PRODUCTS = new Set([PRODUCT_MONTHLY, PRODUCT_ANNUAL, PRODUCT_PACK]);
const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";

export interface GooglePlayVerifier {
  readonly dataSource: "real" | "mock";
  /** Checks a Play purchase token with Google and returns what it grants. Never returns a purchase it did not verify. */
  verify(productId: string, purchaseToken: string): Promise<VerifiedTransaction>;
}

/** Google could not be reached, or refused our own credentials. The buyer can try again; nothing was granted. */
export class PurchaseUnavailableError extends Error {}
/** Google has the purchase but the buyer has not paid yet (a delayed method). Nothing is granted until it completes. */
export class PurchasePendingError extends Error {}

/** The Google Play values are not set. The route answers 503 and grants nothing. */
export class GooglePlayNotConfiguredError extends PurchaseNotConfiguredError {
  constructor(missing: string[]) {
    super(missing);
    this.message = `Google Play purchase verification is not configured on this server. Missing: ${missing.join(", ")}.`;
  }
}

export class UnconfiguredGooglePlayVerifier implements GooglePlayVerifier {
  readonly dataSource = "real" as const;
  constructor(private missing: string[] = []) {}
  async verify(): Promise<VerifiedTransaction> {
    throw new GooglePlayNotConfiguredError(this.missing);
  }
}

/**
 * Development only. Accepts "mock:<productId>:<orderId>" as the purchase token so the Android flow can be built and
 * tested without Play. Never selected when the Google Play variables are set, and never selected in production.
 */
export class MockGooglePlayVerifier implements GooglePlayVerifier {
  readonly dataSource = "mock" as const;
  async verify(productId: string, token: string): Promise<VerifiedTransaction> {
    const [tag, pid, orderId] = token.split(":");
    if (tag !== "mock" || pid !== productId || !orderId) throw new PurchaseRejectedError("not a mock purchase");
    if (productId === PRODUCT_PACK) return { transactionId: orderId, productId };
    if (productId === PRODUCT_MONTHLY || productId === PRODUCT_ANNUAL) {
      const days = productId === PRODUCT_ANNUAL ? 365 : 30;
      return { transactionId: orderId, productId, expiresAt: new Date(Date.now() + days * 86400000).toISOString() };
    }
    throw new PurchaseRejectedError("unknown product");
  }
}

export interface GooglePlayOptions {
  packageName: string;
  serviceAccountEmail: string;
  /** PKCS8 PEM private key of the service account. */
  privateKeyPem: string;
  doFetch?: typeof fetch;
  now?: () => Date;
}

interface ProductPurchaseV2 {
  productLineItem?: { productId?: string }[];
  purchaseStateContext?: { purchaseState?: string };
  orderId?: string;
}
interface SubscriptionPurchaseV2 {
  subscriptionState?: string;
  lineItems?: { productId?: string; expiryTime?: string; latestSuccessfulOrderId?: string }[];
}

/** Subscription states that mean the buyer has paid access right now. A canceled subscription keeps access until it expires. */
const ENTITLED_STATES = new Set(["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"]);

/**
 * Verifies purchases with the Google Play Developer API, signed in as a service account the desk grants access to
 * the app in Play Console. The answer from Google, not the phone, decides the product, the state and the expiry.
 * One time scan packs use purchases.productsv2, subscriptions use purchases.subscriptionsv2.
 */
export class GooglePlayStoreVerifier implements GooglePlayVerifier {
  readonly dataSource = "real" as const;
  private doFetch: typeof fetch;
  private now: () => Date;
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(private o: GooglePlayOptions) {
    this.doFetch = o.doFetch ?? fetch;
    this.now = o.now ?? (() => new Date());
  }

  private async accessToken(): Promise<string> {
    const t = this.now().getTime();
    if (this.cached && this.cached.expiresAt - 60_000 > t) return this.cached.token;
    let assertion: string;
    try {
      const key = await importPKCS8(this.o.privateKeyPem, "RS256");
      assertion = await new SignJWT({ scope: SCOPE })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(this.o.serviceAccountEmail)
        .setSubject(this.o.serviceAccountEmail)
        .setAudience(TOKEN_URL)
        .setIssuedAt(Math.floor(t / 1000))
        .setExpirationTime(Math.floor(t / 1000) + 3600)
        .sign(key);
    } catch {
      throw new PurchaseUnavailableError("the Google service account key could not be used");
    }
    let res: Response;
    try {
      res = await this.doFetch(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      });
    } catch {
      throw new PurchaseUnavailableError("could not reach Google");
    }
    if (!res.ok) throw new PurchaseUnavailableError(`Google refused the service account (${res.status})`);
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new PurchaseUnavailableError("Google sent no access token");
    this.cached = { token: body.access_token, expiresAt: t + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }

  private async getJson<T>(path: string): Promise<T> {
    const bearer = await this.accessToken();
    let res: Response;
    try {
      res = await this.doFetch(`${API}/${encodeURIComponent(this.o.packageName)}/${path}`, { headers: { authorization: `Bearer ${bearer}` } });
    } catch {
      throw new PurchaseUnavailableError("could not reach Google Play");
    }
    // 400, 404 and 410 mean Google does not know this token (or it is for another app). That is a bad receipt.
    if (res.status === 400 || res.status === 404 || res.status === 410) throw new PurchaseRejectedError("Google Play does not know this purchase");
    // 401, 403 and 5xx are about our access or Google's health, not the buyer's receipt.
    if (!res.ok) throw new PurchaseUnavailableError(`Google Play answered ${res.status}`);
    return (await res.json()) as T;
  }

  async verify(productId: string, purchaseToken: string): Promise<VerifiedTransaction> {
    if (!KNOWN_PRODUCTS.has(productId)) throw new PurchaseRejectedError("unknown product");
    if (!purchaseToken || purchaseToken.length < 10) throw new PurchaseRejectedError("no purchase token");
    const token = encodeURIComponent(purchaseToken);

    if (productId === PRODUCT_PACK) {
      const p = await this.getJson<ProductPurchaseV2>(`purchases/productsv2/tokens/${token}`);
      if (p.purchaseStateContext?.purchaseState === "PENDING") throw new PurchasePendingError("payment is pending");
      if (p.purchaseStateContext?.purchaseState !== "PURCHASED") throw new PurchaseRejectedError("purchase is not completed");
      if (!p.productLineItem?.some((l) => l.productId === productId)) throw new PurchaseRejectedError("token is for a different product");
      if (!p.orderId) throw new PurchaseRejectedError("purchase has no order id");
      return { transactionId: p.orderId, productId };
    }

    const s = await this.getJson<SubscriptionPurchaseV2>(`purchases/subscriptionsv2/tokens/${token}`);
    if (!s.subscriptionState || !ENTITLED_STATES.has(s.subscriptionState)) throw new PurchaseRejectedError("subscription is not active");
    const line = s.lineItems?.find((l) => l.productId === productId);
    if (!line) throw new PurchaseRejectedError("token is for a different product");
    const expiry = line.expiryTime ? Date.parse(line.expiryTime) : NaN;
    if (!Number.isFinite(expiry)) throw new PurchaseRejectedError("subscription has no expiry");
    if (expiry <= this.now().getTime()) throw new PurchaseRejectedError("subscription has expired");
    if (!line.latestSuccessfulOrderId) throw new PurchaseRejectedError("subscription has no order id");
    return { transactionId: line.latestSuccessfulOrderId, productId, expiresAt: new Date(expiry).toISOString() };
  }
}

export interface GooglePlayEnv {
  GOOGLE_PLAY_PACKAGE_NAME?: string;
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL?: string;
  GOOGLE_PLAY_SERVICE_ACCOUNT_KEY?: string;
}

/**
 * The real verifier when every variable is present, otherwise one that answers not configured. The key may be stored
 * with literal "\n" sequences, which many hosts require; they are turned back into newlines.
 */
export function createGooglePlayVerifier(env: GooglePlayEnv, extra: Partial<GooglePlayOptions> = {}): GooglePlayVerifier {
  const missing: string[] = [];
  for (const k of ["GOOGLE_PLAY_PACKAGE_NAME", "GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PLAY_SERVICE_ACCOUNT_KEY"] as const) {
    if (!env[k]?.trim()) missing.push(k);
  }
  if (missing.length) return new UnconfiguredGooglePlayVerifier(missing);
  return new GooglePlayStoreVerifier({
    packageName: env.GOOGLE_PLAY_PACKAGE_NAME!.trim(),
    serviceAccountEmail: env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL!.trim(),
    privateKeyPem: env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY!.replace(/\\n/g, "\n"),
    ...extra,
  });
}
