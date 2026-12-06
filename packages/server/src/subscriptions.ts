import {
  APIException,
  AppStoreServerAPIClient,
  Environment,
  SignedDataVerifier,
  VerificationException,
  VerificationStatus,
  type JWSTransactionDecodedPayload,
} from "@apple/app-store-server-library";
import { PACK_SIZE } from "./quota";

export const PRODUCT_MONTHLY = "scanner.monthly";
export const PRODUCT_ANNUAL = "scanner.annual";
export const PRODUCT_PACK = "scanner.pack25";

const KNOWN_PRODUCTS = new Set([PRODUCT_MONTHLY, PRODUCT_ANNUAL, PRODUCT_PACK]);

export interface VerifiedTransaction {
  transactionId: string;
  productId: string;
  /** ISO. Present for subscriptions. */
  expiresAt?: string;
}

export interface PurchaseVerifier {
  readonly dataSource: "real" | "mock";
  verify(signedTransaction: string): Promise<VerifiedTransaction>;
}

/** The server has no Apple key material, so it cannot check anything. The route answers with this, never with a pass. */
export class PurchaseNotConfiguredError extends Error {
  constructor(public missing: string[]) {
    super(`Apple purchase verification is not configured on this server. Missing: ${missing.join(", ")}.`);
  }
}

/** The receipt was checked and failed, or could not be checked. Never means "accepted". */
export class PurchaseRejectedError extends Error {}

/**
 * Development only. Accepts "mock:<productId>:<transactionId>" so purchase flows can be built and
 * tested before the app exists in App Store Connect. Never selected when Apple variables are set.
 */
export class MockPurchaseVerifier implements PurchaseVerifier {
  readonly dataSource = "mock" as const;
  async verify(signed: string): Promise<VerifiedTransaction> {
    const [tag, productId, transactionId] = signed.split(":");
    if (tag !== "mock" || !productId || !transactionId) throw new Error("not a mock transaction");
    if (productId === PRODUCT_PACK) return { transactionId, productId };
    if (productId === PRODUCT_MONTHLY || productId === PRODUCT_ANNUAL) {
      const days = productId === PRODUCT_ANNUAL ? 365 : 30;
      return { transactionId, productId, expiresAt: new Date(Date.now() + days * 86400000).toISOString() };
    }
    throw new Error("unknown product");
  }
}

/** Used when the Apple variables are missing. Refuses every receipt with a clear not configured error. */
export class UnconfiguredPurchaseVerifier implements PurchaseVerifier {
  readonly dataSource = "real" as const;
  constructor(private missing: string[] = []) {}
  async verify(): Promise<VerifiedTransaction> {
    throw new PurchaseNotConfiguredError(this.missing);
  }
}

// ---------------------------------------------------------------------------------------------
// Real verification
// ---------------------------------------------------------------------------------------------

/** The two App Store Server API calls this file needs. Lets tests swap in a clearly labeled double. */
export interface TransactionLookup {
  /** Returns the JWS Apple itself signs for this transaction id, from the App Store Server API. */
  getSignedTransaction(transactionId: string, environment: Environment): Promise<string>;
}

/** Real lookup against the App Store Server API, signed with the in app purchase key. */
export class AppStoreApiLookup implements TransactionLookup {
  constructor(
    private keyP8: string,
    private keyId: string,
    private issuerId: string,
    private bundleId: string,
  ) {}
  async getSignedTransaction(transactionId: string, environment: Environment): Promise<string> {
    const client = new AppStoreServerAPIClient(this.keyP8, this.keyId, this.issuerId, this.bundleId, environment);
    const res = await client.getTransactionInfo(transactionId);
    if (!res.signedTransactionInfo) throw new PurchaseRejectedError("App Store returned no transaction");
    return res.signedTransactionInfo;
  }
}

export interface AppleVerifierOptions {
  /** DER encoded Apple root certificates. */
  rootCertificates: Buffer[];
  bundleId: string;
  /** Numeric App Store app id. Apple's library requires it to verify Production transactions. Sandbox and TestFlight do not need it. */
  appAppleId?: number;
  lookup: TransactionLookup;
  /** OCSP revocation checks inside the Apple library. On in production, off only in tests with a private test root. */
  enableOnlineChecks: boolean;
}

/**
 * Follows Apple's documented flow for signed transactions:
 * 1. Verify the JWS locally. The certificate chain must lead to an Apple root we hold, the signature must
 *    match the leaf key, and the bundle id and environment must match.
 * 2. Ask the App Store Server API for the same transaction by id and verify what Apple returns the same way.
 *    The API answer, not the phone's copy, is what we trust for product and expiry.
 * 3. Refuse unknown products, revoked transactions, and subscriptions with no expiry.
 * Anything that fails any step throws. There is no path that returns a transaction it did not verify.
 */
export class AppleStoreVerifier implements PurchaseVerifier {
  readonly dataSource = "real" as const;
  private verifiers: { environment: Environment; verifier: SignedDataVerifier }[] = [];

  constructor(private opts: AppleVerifierOptions) {
    if (opts.appAppleId !== undefined) {
      this.verifiers.push({
        environment: Environment.PRODUCTION,
        verifier: new SignedDataVerifier(opts.rootCertificates, opts.enableOnlineChecks, Environment.PRODUCTION, opts.bundleId, opts.appAppleId),
      });
    }
    this.verifiers.push({
      environment: Environment.SANDBOX,
      verifier: new SignedDataVerifier(opts.rootCertificates, opts.enableOnlineChecks, Environment.SANDBOX, opts.bundleId),
    });
  }

  /** Tries each environment. Only an environment mismatch moves on to the next one; any other failure stops. */
  private async decode(
    signed: string,
  ): Promise<{ environment: Environment; tx: JWSTransactionDecodedPayload; verifier: SignedDataVerifier }> {
    let sawEnvironmentMismatch = false;
    for (const { environment, verifier } of this.verifiers) {
      try {
        return { environment, tx: await verifier.verifyAndDecodeTransaction(signed), verifier };
      } catch (e) {
        if (e instanceof VerificationException && e.status === VerificationStatus.INVALID_ENVIRONMENT) {
          sawEnvironmentMismatch = true;
          continue;
        }
        throw new PurchaseRejectedError("transaction failed signature or chain verification");
      }
    }
    if (sawEnvironmentMismatch && this.opts.appAppleId === undefined) {
      throw new PurchaseRejectedError("production transactions cannot be verified until APPLE_APP_ID is set");
    }
    throw new PurchaseRejectedError("transaction environment did not match");
  }

  async verify(signedTransaction: string): Promise<VerifiedTransaction> {
    const phone = await this.decode(signedTransaction);
    if (!phone.tx.transactionId) throw new PurchaseRejectedError("no transaction id");

    // Step 2: Apple's own copy.
    let apple: JWSTransactionDecodedPayload;
    try {
      const signedByApple = await this.opts.lookup.getSignedTransaction(phone.tx.transactionId, phone.environment);
      apple = await phone.verifier.verifyAndDecodeTransaction(signedByApple);
    } catch (e) {
      if (e instanceof PurchaseRejectedError) throw e;
      if (e instanceof APIException && e.httpStatusCode === 404) throw new PurchaseRejectedError("App Store does not know this transaction");
      throw new PurchaseRejectedError("could not confirm the transaction with the App Store");
    }
    if (apple.transactionId !== phone.tx.transactionId || apple.productId !== phone.tx.productId) {
      throw new PurchaseRejectedError("App Store copy does not match the phone's copy");
    }

    const { transactionId, productId, expiresDate, revocationDate } = apple;
    if (!transactionId || !productId || !KNOWN_PRODUCTS.has(productId)) throw new PurchaseRejectedError("unknown product");
    if (revocationDate) throw new PurchaseRejectedError("transaction was refunded or revoked");

    if (productId === PRODUCT_PACK) return { transactionId, productId };
    if (!expiresDate) throw new PurchaseRejectedError("subscription has no expiry");
    return { transactionId, productId, expiresAt: new Date(expiresDate).toISOString() };
  }
}

export interface AppleEnv {
  APPLE_IAP_KEY_ID?: string;
  APPLE_IAP_ISSUER_ID?: string;
  APPLE_IAP_KEY_P8?: string;
  APPLE_BUNDLE_ID?: string;
  /** Not in the original brief. Needed only to verify Production transactions. */
  APPLE_APP_ID?: string;
  /** Not in the original brief. Comma separated base64 DER Apple root certificates. See .env.example. */
  APPLE_ROOT_CERTS_B64?: string;
}

/**
 * Builds the real verifier when every variable is present, otherwise a verifier that answers not configured.
 * The P8 key may be stored with literal "\n" sequences, which many hosts require; they are turned back into newlines.
 */
export function createPurchaseVerifier(env: AppleEnv): PurchaseVerifier {
  const missing: string[] = [];
  for (const k of ["APPLE_IAP_KEY_ID", "APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_P8", "APPLE_BUNDLE_ID", "APPLE_ROOT_CERTS_B64"] as const) {
    if (!env[k]?.trim()) missing.push(k);
  }
  if (missing.length) return new UnconfiguredPurchaseVerifier(missing);

  const roots = env.APPLE_ROOT_CERTS_B64!.split(",").map((s) => Buffer.from(s.trim(), "base64")).filter((b) => b.length > 0);
  if (roots.length === 0) return new UnconfiguredPurchaseVerifier(["APPLE_ROOT_CERTS_B64 (no readable certificate)"]);
  const appId = env.APPLE_APP_ID?.trim() ? Number(env.APPLE_APP_ID.trim()) : undefined;
  if (appId !== undefined && !Number.isInteger(appId)) return new UnconfiguredPurchaseVerifier(["APPLE_APP_ID (must be a whole number)"]);

  try {
    return new AppleStoreVerifier({
      rootCertificates: roots,
      bundleId: env.APPLE_BUNDLE_ID!.trim(),
      appAppleId: appId,
      enableOnlineChecks: true,
      lookup: new AppStoreApiLookup(env.APPLE_IAP_KEY_P8!.replace(/\\n/g, "\n"), env.APPLE_IAP_KEY_ID!.trim(), env.APPLE_IAP_ISSUER_ID!.trim(), env.APPLE_BUNDLE_ID!.trim()),
    });
  } catch {
    // A certificate the library cannot read must not take the whole server down. Purchases answer not configured instead.
    return new UnconfiguredPurchaseVerifier(["APPLE_ROOT_CERTS_B64 (a certificate could not be read)"]);
  }
}

export function packScans(productId: string): number {
  return productId === PRODUCT_PACK ? PACK_SIZE : 0;
}
