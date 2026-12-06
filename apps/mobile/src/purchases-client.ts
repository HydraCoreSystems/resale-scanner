import { PRODUCT_ANNUAL, PRODUCT_MONTHLY, PRODUCT_PACK } from "./products";

export interface StoreProduct {
  id: string;
  title: string;
  /** Text shown for the price. With the real client this always comes from the store's own product data. */
  priceText: string;
  detail: string;
}

/** What the app needs from Apple's purchase system. Anything that talks to StoreKit sits behind this. */
export interface PurchaseClient {
  readonly kind: "mock" | "storekit";
  products(): Promise<StoreProduct[]>;
  /** Returns the signed transaction the server verifies. */
  buy(productId: string): Promise<string>;
  /** Returns signed transactions for everything the Apple ID already owns. */
  restore(): Promise<string[]>;
  /**
   * Tells the store the server has granted a signed transaction, so it can be closed out.
   * Call it after the server accepts the purchase. Until then the store keeps the transaction and offers it again,
   * so a paid pack is never lost to a dropped connection. The mock client does nothing here.
   */
  finish?(signedTransaction: string): Promise<void>;
}

export const PRODUCT_IDS: ProductId[] = [PRODUCT_MONTHLY, PRODUCT_ANNUAL, PRODUCT_PACK];

const isProductId = (id: string): id is ProductId => (PRODUCT_IDS as readonly string[]).includes(id);

export type ProductId = typeof PRODUCT_MONTHLY | typeof PRODUCT_ANNUAL | typeof PRODUCT_PACK;

const DETAIL: Record<ProductId, { title: string; detail: string }> = {
  [PRODUCT_MONTHLY]: { title: "Monthly", detail: "100 scans each month. Renews until cancelled." },
  [PRODUCT_ANNUAL]: { title: "Yearly", detail: "100 scans each month. Renews until cancelled." },
  [PRODUCT_PACK]: { title: "25 scan pack", detail: "25 more scans. One time purchase." },
};
const SUBSCRIPTIONS = new Set([PRODUCT_MONTHLY, PRODUCT_ANNUAL]);

// ---------------------------------------------------------------------------------------------
// Mock. Tests and local development only. Its prices are the spec's and are never shown by the real client.
// ---------------------------------------------------------------------------------------------

const MOCK_PRODUCTS: StoreProduct[] = [
  { id: PRODUCT_MONTHLY, ...DETAIL[PRODUCT_MONTHLY], priceText: "$9.99 per month" },
  { id: PRODUCT_ANNUAL, ...DETAIL[PRODUCT_ANNUAL], priceText: "$79.99 per year" },
  { id: PRODUCT_PACK, ...DETAIL[PRODUCT_PACK], priceText: "$2.99" },
];

export class MockPurchaseClient implements PurchaseClient {
  readonly kind = "mock" as const;
  async products() {
    return MOCK_PRODUCTS;
  }
  async buy(productId: string) {
    return `mock:${productId}:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
  async restore() {
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// Real client on expo-iap (StoreKit 2).
// ---------------------------------------------------------------------------------------------

/** The slice of expo-iap this client uses. purchases.ts binds the real module; tests bind a fake. */
export interface IapStoreProduct {
  id: string;
  displayPrice: string;
  displayName?: string | null;
  title?: string;
  type?: string;
  subscriptionPeriodUnitIOS?: string | null;
  subscriptionPeriodNumberIOS?: string | null;
}
export interface IapPurchase {
  productId: string;
  transactionId: string;
  /** On iOS this carries the StoreKit 2 signed transaction (JWS). */
  purchaseToken?: string | null;
}
export interface IapApi {
  initConnection(): Promise<boolean>;
  fetchProducts(req: { skus: string[]; type: "in-app" | "subs" | "all" }): Promise<IapStoreProduct[] | null | undefined>;
  requestPurchase(req: { type: "in-app" | "subs"; request: { apple: { sku: string } } }): Promise<unknown>;
  getAvailablePurchases(): Promise<IapPurchase[]>;
  restorePurchases(): Promise<void>;
  finishTransaction(a: { purchase: IapPurchase; isConsumable: boolean }): Promise<void>;
  onPurchase(listener: (p: IapPurchase) => void): { remove(): void };
  onError(listener: (e: { code?: string; message: string; productId?: string | null }) => void): { remove(): void };
}

/** Plain failure the screens can show as is. */
export class PurchaseFailure extends Error {
  constructor(
    message: string,
    public cancelled = false,
  ) {
    super(message);
  }
}

const periodText = (p: IapStoreProduct): string => {
  const unit = p.subscriptionPeriodUnitIOS;
  if (!unit || unit === "empty") return "";
  const n = Number(p.subscriptionPeriodNumberIOS ?? "1") || 1;
  return n === 1 ? ` per ${unit}` : ` every ${n} ${unit}s`;
};

export class ExpoIapPurchaseClient implements PurchaseClient {
  readonly kind = "storekit" as const;
  private connected: Promise<void> | null = null;
  private open = new Map<string, IapPurchase>();

  constructor(
    private iap: IapApi,
    private buyTimeoutMs = 10 * 60 * 1000,
  ) {}

  private connect(): Promise<void> {
    this.connected ??= this.iap.initConnection().then(
      (ok) => {
        if (!ok) throw new PurchaseFailure("The App Store is not available on this device right now.");
      },
      (e) => {
        this.connected = null;
        throw new PurchaseFailure(`Could not reach the App Store. ${e instanceof Error ? e.message : ""}`.trim());
      },
    );
    return this.connected;
  }

  /** Prices, names and renewal periods come from the store. A product the store does not return is left out, never filled from the spec. */
  async products(): Promise<StoreProduct[]> {
    await this.connect();
    const got = (await this.iap.fetchProducts({ skus: PRODUCT_IDS, type: "all" })) ?? [];
    const out: StoreProduct[] = [];
    for (const id of PRODUCT_IDS) {
      const p = got.find((x) => x.id === id);
      if (!p || !p.displayPrice) continue;
      out.push({ id, title: DETAIL[id].title, priceText: p.displayPrice + (SUBSCRIPTIONS.has(id) ? periodText(p) : ""), detail: DETAIL[id].detail });
    }
    if (out.length === 0) throw new PurchaseFailure("The store has no prices for this app yet. Try again later.");
    return out;
  }

  private remember(p: IapPurchase): string | null {
    if (!p.purchaseToken) return null;
    this.open.set(p.purchaseToken, p);
    return p.purchaseToken;
  }

  async buy(productId: string): Promise<string> {
    if (!isProductId(productId)) throw new PurchaseFailure("That product is not for sale.");
    await this.connect();
    return new Promise<string>((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => finish(() => reject(new PurchaseFailure("The purchase took too long. If you were charged, use Restore purchases."))), this.buyTimeoutMs);
      const subs: { remove(): void }[] = [];
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        subs.forEach((s) => s.remove());
        fn();
      };
      subs.push(
        this.iap.onPurchase((p) => {
          if (p.productId !== productId) return;
          const signed = this.remember(p);
          if (signed) finish(() => resolve(signed));
          else finish(() => reject(new PurchaseFailure("The App Store did not send a signed receipt. Use Restore purchases.")));
        }),
        this.iap.onError((e) => {
          if (e.productId && e.productId !== productId) return;
          const cancelled = e.code === "user-cancelled";
          finish(() => reject(new PurchaseFailure(cancelled ? "Purchase cancelled." : e.message || "The purchase did not go through.", cancelled)));
        }),
      );
      this.iap
        .requestPurchase({ type: SUBSCRIPTIONS.has(productId) ? "subs" : "in-app", request: { apple: { sku: productId } } })
        .catch((e: unknown) => finish(() => reject(new PurchaseFailure(e instanceof Error ? e.message : "The purchase did not go through."))));
    });
  }

  async restore(): Promise<string[]> {
    await this.connect();
    try {
      await this.iap.restorePurchases();
    } catch (e) {
      throw new PurchaseFailure(`Could not restore purchases. ${e instanceof Error ? e.message : ""}`.trim());
    }
    const owned = await this.iap.getAvailablePurchases();
    const out: string[] = [];
    for (const p of owned) {
      if (!isProductId(p.productId)) continue;
      const signed = this.remember(p);
      if (signed) out.push(signed);
    }
    return out;
  }

  async finish(signedTransaction: string): Promise<void> {
    const p = this.open.get(signedTransaction);
    if (!p) return;
    await this.iap.finishTransaction({ purchase: p, isConsumable: p.productId === PRODUCT_PACK });
    this.open.delete(signedTransaction);
  }
}

// ---------------------------------------------------------------------------------------------
// Selection. The mock needs two things at once: the development flag and a development build.
// ---------------------------------------------------------------------------------------------

export function selectPurchaseClient(o: { mockFlag: string | undefined; isDevBuild: boolean; iap: IapApi }): PurchaseClient {
  if (o.mockFlag === "1" && o.isDevBuild) return new MockPurchaseClient();
  return new ExpoIapPurchaseClient(o.iap);
}
