import type { PurchaseClient, StoreProduct } from "../../src/purchases-client";

/** Test only. Never imported by app code, so it is not in the app bundle. It has no prices. */
export class MockPurchaseClient implements PurchaseClient {
  readonly kind = "mock" as const;
  async products(): Promise<StoreProduct[]> {
    return [];
  }
  async buy(productId: string) {
    return `mock:${productId}:1`;
  }
  async restore() {
    return [];
  }
}
