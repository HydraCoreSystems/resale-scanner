/**
 * A Google Play purchase travels through the app as one opaque string, the way an Apple signed transaction does,
 * so the paywall code is the same on both platforms. The string is "play:<productId>:<purchaseToken>".
 * An Apple signed transaction is a JWS that never starts with "play:", and the dev mock starts with "mock:".
 */
const PREFIX = "play:";

export function encodePlayReceipt(productId: string, purchaseToken: string): string {
  return `${PREFIX}${productId}:${purchaseToken}`;
}

export function parsePlayReceipt(receipt: string): { productId: string; purchaseToken: string } | null {
  if (!receipt.startsWith(PREFIX)) return null;
  const rest = receipt.slice(PREFIX.length);
  const i = rest.indexOf(":");
  if (i <= 0 || i === rest.length - 1) return null;
  return { productId: rest.slice(0, i), purchaseToken: rest.slice(i + 1) };
}
