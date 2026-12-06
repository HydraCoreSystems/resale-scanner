import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { X509Certificate } from "node:crypto";
import { SignJWT, importPKCS8 } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import {
  AppleStoreVerifier,
  PRODUCT_ANNUAL,
  PRODUCT_MONTHLY,
  PRODUCT_PACK,
  PurchaseNotConfiguredError,
  PurchaseRejectedError,
  createPurchaseVerifier,
  type TransactionLookup,
} from "../src/subscriptions";

/**
 * TEST FIXTURES. Nothing here is real Apple data.
 * A private test root, intermediate and leaf are generated with openssl at test time. The leaf and
 * intermediate carry the same marker OIDs Apple's library requires, so the real SignedDataVerifier code
 * runs unmodified; only the trusted root is ours instead of Apple's.
 */
const BUNDLE = "com.gatheringmoss.resalescanner";

interface Chain { rootDer: Buffer; leafPem: string; leafKeyPkcs8: string; x5c: string[]; otherRootDer: Buffer }
let chain: Chain;

const sh = (cwd: string, ...args: string[]) => execFileSync("openssl", args, { cwd, stdio: "pipe" });

function makeChain(): Chain {
  const d = mkdtempSync(join(tmpdir(), "rs-test-ca-"));
  const ext = (name: string, body: string) => writeFileSync(join(d, name), body);
  const mkRoot = (prefix: string) => {
    sh(d, "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${prefix}.key`);
    sh(d, "req", "-x509", "-new", "-key", `${prefix}.key`, "-subj", `/CN=TEST DOUBLE ${prefix}`, "-days", "3650", "-out", `${prefix}.pem`,
      "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign");
  };
  mkRoot("root");
  mkRoot("other");
  sh(d, "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", "int.key");
  sh(d, "req", "-new", "-key", "int.key", "-subj", "/CN=TEST DOUBLE intermediate", "-out", "int.csr");
  ext("int.ext", "basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.1=ASN1:NULL\n");
  sh(d, "x509", "-req", "-in", "int.csr", "-CA", "root.pem", "-CAkey", "root.key", "-CAcreateserial", "-days", "3650", "-extfile", "int.ext", "-out", "int.pem");
  sh(d, "ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", "leaf.key");
  sh(d, "req", "-new", "-key", "leaf.key", "-subj", "/CN=TEST DOUBLE leaf", "-out", "leaf.csr");
  ext("leaf.ext", "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n1.2.840.113635.100.6.11.1=ASN1:NULL\n");
  sh(d, "x509", "-req", "-in", "leaf.csr", "-CA", "int.pem", "-CAkey", "int.key", "-CAcreateserial", "-days", "3650", "-extfile", "leaf.ext", "-out", "leaf.pem");
  sh(d, "pkcs8", "-topk8", "-nocrypt", "-in", "leaf.key", "-out", "leaf.p8");
  const der = (f: string) => new X509Certificate(readFileSync(join(d, f))).raw;
  return {
    rootDer: der("root.pem"),
    otherRootDer: der("other.pem"),
    leafPem: readFileSync(join(d, "leaf.pem"), "utf8"),
    leafKeyPkcs8: readFileSync(join(d, "leaf.p8"), "utf8"),
    x5c: [der("leaf.pem"), der("int.pem"), der("root.pem")].map((b) => b.toString("base64")),
  };
}

async function sign(payload: Record<string, unknown>, c = chain): Promise<string> {
  const key = await importPKCS8(c.leafKeyPkcs8, "ES256");
  return new SignJWT(payload).setProtectedHeader({ alg: "ES256", x5c: c.x5c }).sign(key);
}

const now = Date.now();
const basePayload = (over: Record<string, unknown> = {}) => ({
  transactionId: "2000000111",
  originalTransactionId: "2000000111",
  bundleId: BUNDLE,
  productId: PRODUCT_MONTHLY,
  purchaseDate: now - 1000,
  expiresDate: now + 30 * 86400000,
  signedDate: now,
  environment: "Sandbox",
  type: "Auto-Renewable Subscription",
  ...over,
});

/** TEST DOUBLE for the App Store Server API. Returns whatever JWS the test hands it, keyed by transaction id. */
class LookupTestDouble implements TransactionLookup {
  calls: string[] = [];
  constructor(private answers: Record<string, string | Error>) {}
  async getSignedTransaction(id: string): Promise<string> {
    this.calls.push(id);
    const a = this.answers[id];
    if (!a) throw new Error("test double: no answer set for " + id);
    if (a instanceof Error) throw a;
    return a;
  }
}

const verifierFor = (lookup: TransactionLookup, roots?: Buffer[], appAppleId?: number) =>
  new AppleStoreVerifier({ rootCertificates: roots ?? [chain.rootDer], bundleId: BUNDLE, lookup, enableOnlineChecks: false, appAppleId });

beforeAll(() => {
  chain = makeChain();
});

describe("AppleStoreVerifier (test root, real library code)", () => {
  it("accepts a subscription signed by the trusted chain and confirmed by the lookup", async () => {
    const jws = await sign(basePayload());
    const lookup = new LookupTestDouble({ "2000000111": jws });
    const tx = await verifierFor(lookup).verify(jws);
    expect(tx.transactionId).toBe("2000000111");
    expect(tx.productId).toBe(PRODUCT_MONTHLY);
    expect(new Date(tx.expiresAt!).getTime()).toBe(basePayload().expiresDate);
    expect(lookup.calls).toEqual(["2000000111"]);
  });

  it("accepts a consumable pack with no expiry", async () => {
    const jws = await sign(basePayload({ transactionId: "2000000222", productId: PRODUCT_PACK, expiresDate: undefined, type: "Consumable" }));
    const tx = await verifierFor(new LookupTestDouble({ "2000000222": jws })).verify(jws);
    expect(tx).toEqual({ transactionId: "2000000222", productId: PRODUCT_PACK });
  });

  it("uses the App Store copy for expiry, not the phone's copy", async () => {
    const phone = await sign(basePayload({ expiresDate: now + 400 * 86400000 }));
    const apple = await sign(basePayload({ expiresDate: now + 5 * 86400000 }));
    const tx = await verifierFor(new LookupTestDouble({ "2000000111": apple })).verify(phone);
    expect(new Date(tx.expiresAt!).getTime()).toBe(now + 5 * 86400000);
  });

  it("rejects a chain that does not lead to a trusted root", async () => {
    const jws = await sign(basePayload());
    const lookup = new LookupTestDouble({ "2000000111": jws });
    await expect(verifierFor(lookup, [chain.otherRootDer]).verify(jws)).rejects.toBeInstanceOf(PurchaseRejectedError);
    expect(lookup.calls).toEqual([]);
  });

  it("rejects a tampered payload", async () => {
    const jws = await sign(basePayload());
    const [h, p, s] = jws.split(".");
    if (h === undefined || p === undefined || s === undefined) throw new Error("test JWS does not have three segments");
    const body = JSON.parse(Buffer.from(p, "base64url").toString());
    body.productId = PRODUCT_ANNUAL;
    const forged = [h, Buffer.from(JSON.stringify(body)).toString("base64url"), s].join(".");
    await expect(verifierFor(new LookupTestDouble({ "2000000111": jws })).verify(forged)).rejects.toBeInstanceOf(PurchaseRejectedError);
  });

  it("rejects garbage and mock style strings", async () => {
    const v = verifierFor(new LookupTestDouble({}));
    await expect(v.verify("not a jws")).rejects.toBeInstanceOf(PurchaseRejectedError);
    await expect(v.verify("mock:scanner.monthly:1")).rejects.toBeInstanceOf(PurchaseRejectedError);
  });

  it("rejects a transaction for another bundle id", async () => {
    const jws = await sign(basePayload({ bundleId: "com.someone.else" }));
    await expect(verifierFor(new LookupTestDouble({ "2000000111": jws })).verify(jws)).rejects.toBeInstanceOf(PurchaseRejectedError);
  });

  it("rejects a Production transaction when no app id is configured", async () => {
    const jws = await sign(basePayload({ environment: "Production" }));
    await expect(verifierFor(new LookupTestDouble({ "2000000111": jws })).verify(jws)).rejects.toThrow(/APPLE_APP_ID/);
  });

  it("accepts a Production transaction once an app id is configured", async () => {
    const jws = await sign(basePayload({ environment: "Production" }));
    const tx = await verifierFor(new LookupTestDouble({ "2000000111": jws }), undefined, 123456789).verify(jws);
    expect(tx.productId).toBe(PRODUCT_MONTHLY);
  });

  it("rejects when the App Store does not know the transaction or cannot be reached", async () => {
    const jws = await sign(basePayload());
    await expect(verifierFor(new LookupTestDouble({ "2000000111": new Error("network down") })).verify(jws)).rejects.toBeInstanceOf(PurchaseRejectedError);
    await expect(verifierFor(new LookupTestDouble({})).verify(jws)).rejects.toBeInstanceOf(PurchaseRejectedError);
  });

  it("rejects when the App Store copy names a different product", async () => {
    const phone = await sign(basePayload());
    const apple = await sign(basePayload({ productId: PRODUCT_ANNUAL }));
    await expect(verifierFor(new LookupTestDouble({ "2000000111": apple })).verify(phone)).rejects.toThrow(/does not match/);
  });

  it("rejects an App Store copy that is not signed by the trusted chain", async () => {
    const phone = await sign(basePayload());
    const lookup = new LookupTestDouble({ "2000000111": "eyJhbGciOiJub25lIn0.e30." });
    await expect(verifierFor(lookup).verify(phone)).rejects.toBeInstanceOf(PurchaseRejectedError);
  });

  it("rejects unknown products, revoked transactions and subscriptions with no expiry", async () => {
    for (const over of [
      { productId: "scanner.other" },
      { revocationDate: now - 5, revocationReason: 1 },
      { expiresDate: undefined },
    ]) {
      const jws = await sign(basePayload(over));
      await expect(verifierFor(new LookupTestDouble({ "2000000111": jws })).verify(jws)).rejects.toBeInstanceOf(PurchaseRejectedError);
    }
  });
});

describe("createPurchaseVerifier", () => {
  it("answers not configured, naming each missing variable, when nothing is set", async () => {
    const v = createPurchaseVerifier({});
    expect(v.dataSource).toBe("real");
    const e = await v.verify("anything").catch((x) => x);
    expect(e).toBeInstanceOf(PurchaseNotConfiguredError);
    for (const k of ["APPLE_IAP_KEY_ID", "APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_P8", "APPLE_BUNDLE_ID", "APPLE_ROOT_CERTS_B64"]) expect(e.message).toContain(k);
  });

  it("still refuses when only some variables are set", async () => {
    const v = createPurchaseVerifier({ APPLE_IAP_KEY_ID: "K", APPLE_BUNDLE_ID: BUNDLE });
    await expect(v.verify("x")).rejects.toBeInstanceOf(PurchaseNotConfiguredError);
  });

  it("refuses with a clear message when the root certificate variable holds nothing readable", async () => {
    const v = createPurchaseVerifier({ APPLE_IAP_KEY_ID: "K", APPLE_IAP_ISSUER_ID: "I", APPLE_IAP_KEY_P8: "P", APPLE_BUNDLE_ID: BUNDLE, APPLE_ROOT_CERTS_B64: " , " });
    await expect(v.verify("x")).rejects.toBeInstanceOf(PurchaseNotConfiguredError);
  });

  it("refuses when APPLE_APP_ID is not a whole number", async () => {
    const v = createPurchaseVerifier({ APPLE_IAP_KEY_ID: "K", APPLE_IAP_ISSUER_ID: "I", APPLE_IAP_KEY_P8: "P", APPLE_BUNDLE_ID: BUNDLE, APPLE_ROOT_CERTS_B64: "AAAA", APPLE_APP_ID: "abc" });
    await expect(v.verify("x")).rejects.toBeInstanceOf(PurchaseNotConfiguredError);
  });

  it("builds the real verifier when everything is set", () => {
    const v = createPurchaseVerifier({ APPLE_IAP_KEY_ID: "K", APPLE_IAP_ISSUER_ID: "I", APPLE_IAP_KEY_P8: "P", APPLE_BUNDLE_ID: BUNDLE, APPLE_ROOT_CERTS_B64: chain.rootDer.toString("base64") });
    expect(v).toBeInstanceOf(AppleStoreVerifier);
  });
});

