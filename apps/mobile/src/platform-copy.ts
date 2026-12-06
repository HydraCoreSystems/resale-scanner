/**
 * Fixed copy that names the store or the account the store charges, per platform. Everything else in the app is
 * the same on both platforms. The iOS strings here are the ones the iOS build shipped, unchanged.
 */
export type StorePlatform = "ios" | "android";

export interface PlatformCopy {
  /** Paywall footer about renewal and where the charge lands. */
  renewalNotice: string;
  /** Restore found nothing. */
  nothingToRestore: string;
  /** The store connection is not available. */
  storeUnavailable: string;
  /** The store could not be reached. Followed by detail. */
  storeUnreachable: string;
  /** The purchase came back with nothing the server can check. */
  noReceipt: string;
}

const COPY: Record<StorePlatform, PlatformCopy> = {
  ios: {
    renewalNotice:
      "Subscriptions renew automatically each period until you cancel in your Apple ID settings, at least 24 hours before the period ends. Payment is charged to your Apple ID.",
    nothingToRestore: "No earlier purchases found on this Apple ID.",
    storeUnavailable: "The App Store is not available on this device right now.",
    storeUnreachable: "Could not reach the App Store.",
    noReceipt: "The App Store did not send a signed receipt. Use Restore purchases.",
  },
  android: {
    renewalNotice:
      "Subscriptions renew automatically each period until you cancel in Google Play, before the renewal date. Payment is charged to your Google Play account.",
    nothingToRestore: "No earlier purchases found on this Google account.",
    storeUnavailable: "Google Play is not available on this device right now.",
    storeUnreachable: "Could not reach Google Play.",
    noReceipt: "Google Play did not send a purchase token. Use Restore purchases.",
  },
};

export const platformCopy = (p: StorePlatform): PlatformCopy => COPY[p];

/** Where a buyer manages or cancels a subscription. The Android package is read from the app config by the caller. */
export function manageSubscriptionsUrl(p: StorePlatform, androidPackage?: string): string {
  if (p === "ios") return "https://apps.apple.com/account/subscriptions";
  return androidPackage
    ? `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(androidPackage)}`
    : "https://play.google.com/store/account/subscriptions";
}
