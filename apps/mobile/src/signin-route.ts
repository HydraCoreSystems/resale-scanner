/** Which sign in route a platform uses. iOS keeps Sign in with Apple. Android uses Sign in with Google. */
export type SignInProvider = "apple" | "google";

export function signInRoute(os: string): SignInProvider {
  return os === "android" ? "google" : "apple";
}
