import { createHmac } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";

/** What a verified sign in token proves: the provider's stable subject id. Apple and Google subjects are kept apart by the caller. */
export interface Identity {
  sub: string;
}
export type AppleIdentity = Identity;

export interface IdentityVerifier {
  verify(identityToken: string): Promise<Identity>;
}

/** The Google web client id is not set, so no Google token can be checked. The route answers with this, never with a pass. */
export class GoogleNotConfiguredError extends Error {
  constructor() {
    super("Sign in with Google is not configured on this server. Missing: GOOGLE_WEB_CLIENT_ID.");
  }
}

/**
 * Real Sign in with Google check. The app signs in with the Android OAuth client and asks for an ID token for
 * the web client, so the token's audience is GOOGLE_WEB_CLIENT_ID. We verify the signature against Google's
 * published keys, the issuer, the audience and the expiry. Only the subject is used. No email or name is read.
 */
export class GoogleIdentityVerifier implements IdentityVerifier {
  constructor(
    private clientId: string,
    private jwks: JWTVerifyGetKey = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
  ) {}
  async verify(identityToken: string): Promise<Identity> {
    const { payload } = await jwtVerify(identityToken, this.jwks, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: this.clientId,
    });
    if (!payload.sub) throw new Error("no subject");
    return { sub: payload.sub };
  }
}

/** Used when GOOGLE_WEB_CLIENT_ID is missing. Refuses every token. */
export class UnconfiguredGoogleVerifier implements IdentityVerifier {
  async verify(): Promise<Identity> {
    throw new GoogleNotConfiguredError();
  }
}

/**
 * Real Sign in with Apple check: verifies the identity token signature against Apple's published keys,
 * the issuer, and that the audience is our app's bundle id.
 */
export class AppleIdentityVerifier implements IdentityVerifier {
  private jwks = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
  constructor(private bundleId: string) {}
  async verify(identityToken: string): Promise<Identity> {
    const { payload } = await jwtVerify(identityToken, this.jwks, {
      issuer: "https://appleid.apple.com",
      audience: this.bundleId,
    });
    if (!payload.sub) throw new Error("no subject");
    return { sub: payload.sub };
  }
}

/** Used when APPLE_BUNDLE_ID is missing in a hosted build. Refuses every token. */
export class UnconfiguredAppleVerifier implements IdentityVerifier {
  async verify(): Promise<Identity> {
    throw new Error("Sign in with Apple is not configured");
  }
}

/** Development only. Accepts "dev:<name>" so the app and tests run without an Apple developer account. */
export class DevIdentityVerifier implements IdentityVerifier {
  async verify(identityToken: string): Promise<Identity> {
    if (!identityToken.startsWith("dev:") || identityToken.length < 5) throw new Error("not a dev token");
    return { sub: identityToken };
  }
}

export class Sessions {
  private key: Uint8Array;
  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }
  historyMarker(accountId: string, value: string): string {
    const mac = createHmac("sha256", this.key).update(JSON.stringify(["history", accountId, value])).digest("base64url");
    return `${value}.${mac}`;
  }
  async issue(accountId: string): Promise<string> {
    return new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(accountId)
      .setIssuedAt()
      .setExpirationTime("90d")
      .sign(this.key);
  }
  async check(token: string): Promise<string | null> {
    return (await this.checkFull(token))?.sub ?? null;
  }
  /** Account id and the time the token was issued, in ms. */
  async checkFull(token: string): Promise<{ sub: string; issuedAtMs: number } | null> {
    try {
      const { payload } = await jwtVerify(token, this.key);
      if (!payload.sub) return null;
      return { sub: payload.sub, issuedAtMs: (payload.iat ?? 0) * 1000 };
    } catch {
      return null;
    }
  }
}
