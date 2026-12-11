import { encodePlayReceipt, parsePlayReceipt } from "./play-receipt";
import { platformCopy, type StorePlatform } from "./platform-copy";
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
  /**
   * Android only. After the server accepts a purchase the store returned on restore, closes it out: consumes a scan pack
   * that was never consumed, so it can be bought again, and acknowledges a subscription that was never acknowledged.
   * Does nothing on iOS and on the mock.
   */
  finishRestored?(receipt: string): Promise<void>;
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
// Mock. Tests and local development only. It carries no prices at all. Real prices come only from the store.
// ---------------------------------------------------------------------------------------------

const MOCK_PRODUCTS: StoreProduct[] = [
  { id: PRODUCT_MONTHLY, ...DETAIL[PRODUCT_MONTHLY], priceText: "Test build, no price" },
  { id: PRODUCT_ANNUAL, ...DETAIL[PRODUCT_ANNUAL], priceText: "Test build, no price" },
  { id: PRODUCT_PACK, ...DETAIL[PRODUCT_PACK], priceText: "Test build, no price" },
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
// Real client on expo-iap (StoreKit 2 on iOS, Google Play Billing on Android).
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
  /** Android subscriptions: one entry per offer on the product. Each carries the token a purchase request needs. */
  subscriptionOffers?: IapSubscriptionOffer[] | null;
}
export interface IapSubscriptionOffer {
  offerTokenAndroid?: string | null;
  pricingPhasesAndroid?: { pricingPhaseList: { billingPeriod: string; formattedPrice: string; recurrenceMode: number }[] } | null;
}
export interface IapPurchase {
  productId: string;
  transactionId: string;
  /** On iOS this carries the StoreKit 2 signed transaction (JWS). On Android it is the Play purchase token. */
  purchaseToken?: string | null;
  /** Android. "pending" means the buyer has not paid yet (a cash or delayed method). Nothing may be granted. */
  purchaseState?: "pending" | "purchased" | "unknown";
  isAcknowledgedAndroid?: boolean | null;
}
/** Apple sends one sku. Google Play sends a list of skus, and for a subscription the offer token the store gave for it. */
export type IapPurchaseRequest =
  | { apple: { sku: string } }
  | { google: { skus: string[]; subscriptionOffers?: { sku: string; offerToken: string }[] } };

export interface IapApi {
  initConnection(): Promise<boolean>;
  fetchProducts(req: { skus: string[]; type: "in-app" | "subs" | "all" }): Promise<IapStoreProduct[] | null | undefined>;
  requestPurchase(req: { type: "in-app" | "subs"; request: IapPurchaseRequest }): Promise<unknown>;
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

/** ISO 8601 billing periods Play uses for our plans. Anything else is shown without a period rather than guessed. */
const androidPeriodText = (iso: string | undefined): string => {
  const m = /^P(\d+)([DWMY])$/.exec(iso ?? "");
  if (!m) return "";
  const n = Number(m[1]);
  const unit = { D: "day", W: "week", M: "month", Y: "year" }[m[2] as "D" | "W" | "M" | "Y"];
  return n === 1 ? ` per ${unit}` : ` every ${n} ${unit}s`;
};

/**
 * The offer to sell on Play: the plain base plan price, one phase that repeats until cancelled. A free trial or an
 * introductory price has more than one phase, so those offers are skipped. With no plain offer, the first one is used.
 */
function pickAndroidOffer(p: IapStoreProduct): { token: string; formattedPrice: string; billingPeriod: string } | null {
  const offers = (p.subscriptionOffers ?? []).filter((o) => !!o.offerTokenAndroid);
  const phases = (o: IapSubscriptionOffer) => o.pricingPhasesAndroid?.pricingPhaseList ?? [];
  const plain = offers.find((o) => phases(o).length === 1 && phases(o)[0]?.recurrenceMode === 1) ?? offers[0];
  if (!plain) return null;
  const list = phases(plain);
  const last = list[list.length - 1];
  if (!last) return null;
  return { token: plain.offerTokenAndroid as string, formattedPrice: last.formattedPrice, billingPeriod: last.billingPeriod };
}

export class ExpoIapPurchaseClient implements PurchaseClient {
  readonly kind = "storekit" as const;
  private connected: Promise<void> | null = null;
  private open = new Map<string, IapPurchase>();
  /** Android: the offer token Play needs for each subscription, read when the products load. */
  private offers = new Map<string, string>();
  private copy;

  constructor(
    private iap: IapApi,
    private buyTimeoutMs = 10 * 60 * 1000,
    private platform: StorePlatform = "ios",
  ) {
    this.copy = platformCopy(platform);
  }

  private connect(): Promise<void> {
    this.connected ??= this.iap.initConnection().then(
      (ok) => {
        if (!ok) throw new PurchaseFailure(this.copy.storeUnavailable);
      },
      (e) => {
        this.connected = null;
        throw new PurchaseFailure(`${this.copy.storeUnreachable} ${e instanceof Error ? e.message : ""}`.trim());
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
      if (this.platform === "android" && SUBSCRIPTIONS.has(id)) {
        const offer = pickAndroidOffer(p);
        // A plan with no sellable offer is left out, never filled from the spec.
        if (!offer) continue;
        this.offers.set(id, offer.token);
        out.push({ id, title: DETAIL[id].title, priceText: offer.formattedPrice + androidPeriodText(offer.billingPeriod), detail: DETAIL[id].detail });
        continue;
      }
      out.push({ id, title: DETAIL[id].title, priceText: p.displayPrice + (SUBSCRIPTIONS.has(id) && this.platform === "ios" ? periodText(p) : ""), detail: DETAIL[id].detail });
    }
    if (out.length === 0) throw new PurchaseFailure("The store has no prices for this app yet. Try again later.");
    return out;
  }

  /** The string the app and the server pass around for this purchase. iOS: the signed transaction. Android: a Play receipt. */
  private remember(p: IapPurchase): string | null {
    if (!p.purchaseToken) return null;
    const receipt = this.platform === "android" ? encodePlayReceipt(p.productId, p.purchaseToken) : p.purchaseToken;
    this.open.set(receipt, p);
    return receipt;
  }

  /** Android subscriptions need the offer token. If the products were not loaded yet, load them now. */
  private async offerTokenFor(productId: string): Promise<string> {
    if (!this.offers.has(productId)) await this.products().catch(() => []);
    const t = this.offers.get(productId);
    if (!t) throw new PurchaseFailure("This plan is not available right now. Try again later.");
    return t;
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
          // Play can report a purchase the buyer has not paid for yet. Nothing is granted and nothing is closed out.
          if (p.purchaseState === "pending") {
            finish(() => reject(new PurchaseFailure("Your payment is still pending. You will get your scans when it goes through. Use Restore purchases after that.")));
            return;
          }
          const signed = this.remember(p);
          if (signed) finish(() => resolve(signed));
          else finish(() => reject(new PurchaseFailure(this.copy.noReceipt)));
        }),
        this.iap.onError((e) => {
          if (e.productId && e.productId !== productId) return;
          const cancelled = e.code === "user-cancelled";
          finish(() => reject(new PurchaseFailure(cancelled ? "Purchase cancelled." : e.message || "The purchase did not go through.", cancelled)));
        }),
      );
      void (async () => {
        const type = SUBSCRIPTIONS.has(productId) ? "subs" : "in-app";
        let request: IapPurchaseRequest;
        if (this.platform === "android") {
          request =
            type === "subs"
              ? { google: { skus: [productId], subscriptionOffers: [{ sku: productId, offerToken: await this.offerTokenFor(productId) }] } }
              : { google: { skus: [productId] } };
        } else {
          request = { apple: { sku: productId } };
        }
        await this.iap.requestPurchase({ type, request });
      })().catch((e: unknown) => finish(() => reject(e instanceof PurchaseFailure ? e : new PurchaseFailure(e instanceof Error ? e.message : "The purchase did not go through."))));
    });
  }

  async restore(): Promise<string[]> {
    await this.connect();
    try {
      // Play has nothing to sync. The owned list below is read straight from the store.
      if (this.platform === "ios") await this.iap.restorePurchases();
    } catch (e) {
      throw new PurchaseFailure(`Could not restore purchases. ${e instanceof Error ? e.message : ""}`.trim());
    }
    const owned = await this.iap.getAvailablePurchases();
    const out: string[] = [];
    for (const p of owned) {
      if (!isProductId(p.productId)) continue;
      if (this.platform === "android" && p.purchaseState === "pending") continue;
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

  async finishRestored(receipt: string): Promise<void> {
    if (this.platform !== "android" || !parsePlayReceipt(receipt)) return;
    const p = this.open.get(receipt);
    if (!p) return;
    const isPack = p.productId === PRODUCT_PACK;
    // An owned scan pack was never consumed, so it blocks buying another. A subscription only needs acknowledging once.
    if (!isPack && p.isAcknowledgedAndroid !== false) return;
    await this.iap.finishTransaction({ purchase: p, isConsumable: isPack });
    this.open.delete(receipt);
  }
}

// ---------------------------------------------------------------------------------------------
// Selection. The mock needs two things at once: the development flag and a development build.
// ---------------------------------------------------------------------------------------------

export function selectPurchaseClient(o: { mockFlag: string | undefined; isDevBuild: boolean; iap: IapApi; platform?: StorePlatform }): PurchaseClient {
  if (o.mockFlag === "1" && o.isDevBuild) return new MockPurchaseClient();
  return new ExpoIapPurchaseClient(o.iap, undefined, o.platform ?? "ios");
}
