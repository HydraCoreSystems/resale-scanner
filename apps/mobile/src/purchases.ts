import { Platform } from "react-native";
import * as ExpoIap from "expo-iap";
import { selectPurchaseClient, type IapApi, type IapPurchase, type IapStoreProduct, type PurchaseClient } from "./purchases-client";

export type { PurchaseClient, StoreProduct } from "./purchases-client";
export { PurchaseFailure } from "./purchases-client";

/** Binds the real expo-iap module (6.4.1 line) to the small surface the client uses. */
const iap: IapApi = {
  initConnection: () => ExpoIap.initConnection(),
  fetchProducts: async (req) => (await ExpoIap.fetchProducts(req)) as IapStoreProduct[] | null | undefined,
  requestPurchase: (req) => ExpoIap.requestPurchase(req as unknown as Parameters<typeof ExpoIap.requestPurchase>[0]),
  getAvailablePurchases: async () => (await ExpoIap.getAvailablePurchases()) as IapPurchase[],
  restorePurchases: async () => {
    await ExpoIap.restorePurchases();
  },
  finishTransaction: async ({ purchase, isConsumable }) => {
    await ExpoIap.finishTransaction({ purchase: purchase as unknown as ExpoIap.Purchase, isConsumable });
  },
  onPurchase: (listener) => ExpoIap.purchaseUpdatedListener((p) => listener(p as unknown as IapPurchase)),
  onError: (listener) => ExpoIap.purchaseErrorListener((e) => listener({ code: e.code, message: e.message, productId: e.productId })),
};

/**
 * The real StoreKit client, unless the explicit development flag EXPO_PUBLIC_MOCK_PURCHASES=1 is set in a development build.
 * A production build ignores the flag, so the mock can never be what a customer's phone runs.
 */
export const purchases: PurchaseClient = selectPurchaseClient({
  mockFlag: process.env.EXPO_PUBLIC_MOCK_PURCHASES,
  isDevBuild: typeof __DEV__ !== "undefined" && __DEV__ === true,
  iap,
  platform: Platform.OS === "android" ? "android" : "ios",
});
