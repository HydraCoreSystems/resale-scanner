/**
 * Sign in with Google on Android. The library is loaded only when this runs, so iOS never touches it.
 * The ID token we ask for is for the WEB client, because that is the audience the server checks. The Android
 * OAuth client (package plus signing key SHA-1) only has to exist in Google Cloud for the sign in sheet to open.
 */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "";

/** The slice of the library this file uses. Tests bind a fake. */
export interface GoogleSignInApi {
  configure(o: { webClientId: string }): void;
  hasPlayServices(): Promise<boolean>;
  signIn(): Promise<{ type: string; data?: { idToken?: string | null } | null }>;
}

export class GoogleSignInFailure extends Error {
  constructor(
    message: string,
    public cancelled = false,
  ) {
    super(message);
  }
}

/** Returns the Google ID token, or throws GoogleSignInFailure with plain words. A cancelled sheet has cancelled set. */
export async function googleIdToken(api: GoogleSignInApi, webClientId: string = GOOGLE_WEB_CLIENT_ID): Promise<string> {
  if (!webClientId) throw new GoogleSignInFailure("Sign in with Google is not set up in this version of the app. Check Google Play for an update, then try again. You can still look around without signing in.");
  try {
    api.configure({ webClientId });
    await api.hasPlayServices();
    const r = await api.signIn();
    if (r.type === "cancelled") throw new GoogleSignInFailure("Sign in cancelled.", true);
    const token = r.data?.idToken;
    if (!token) throw new GoogleSignInFailure("Google did not return a sign in token.");
    return token;
  } catch (e) {
    if (e instanceof GoogleSignInFailure) throw e;
    const code = (e as { code?: string }).code;
    if (code === "SIGN_IN_CANCELLED" || code === "12501") throw new GoogleSignInFailure("Sign in cancelled.", true);
    throw new GoogleSignInFailure(e instanceof Error && e.message ? `Google sign in failed. ${e.message}` : "Google sign in failed.");
  }
}

/** Binds the real library, loaded on demand. Android only. */
export function realGoogleSignIn(): GoogleSignInApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GoogleSignin } = require("@react-native-google-signin/google-signin") as typeof import("@react-native-google-signin/google-signin");
  return {
    configure: (o) => GoogleSignin.configure(o),
    hasPlayServices: () => GoogleSignin.hasPlayServices(),
    signIn: () => GoogleSignin.signIn() as Promise<{ type: string; data?: { idToken?: string | null } | null }>,
  };
}
