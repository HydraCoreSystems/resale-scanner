import { describe, expect, it, vi } from "vitest";
import {
  ExpoIapPurchaseClient,
  MockPurchaseClient,
  PurchaseFailure,
  selectPurchaseClient,
  type IapApi,
  type IapPurchase,
} from "../src/purchases-client";

/**
 * TEST DOUBLE for expo-iap. Not StoreKit. It records calls and lets each test decide what the store answers.
 * Real store behavior can only be checked on a device with the products created in App Store Connect.
 */
function fakeIap(over: Partial<IapApi> = {}) {
  let onPurchase: ((p: IapPurchase) => void) | null = null;
  let onError: ((e: { code?: string; message: string; productId?: string | null }) => void) | null = null;
  const calls: string[] = [];
  const api: IapApi = {
    initConnection: async () => { calls.push("init"); return true; },
    fetchProducts: async () => [
      { id: "scanner.monthly", displayPrice: "$11.49", subscriptionPeriodUnitIOS: "month", subscriptionPeriodNumberIOS: "1" },
      { id: "scanner.annual", displayPrice: "$83.99", subscriptionPeriodUnitIOS: "year", subscriptionPeriodNumberIOS: "1" },
      { id: "scanner.pack25", displayPrice: "$3.49" },
    ],
    requestPurchase: async (r) => { calls.push(`request:${r.type}:${r.request.apple.sku}`); },
    getAvailablePurchases: async () => [],
    restorePurchases: async () => { calls.push("restore"); },
    finishTransaction: async (a) => { calls.push(`finish:${a.purchase.productId}:${a.isConsumable}`); },
    onPurchase: (l) => { onPurchase = l; return { remove: () => { onPurchase = null; } }; },
    onError: (l) => { onError = l; return { remove: () => { onError = null; } }; },
    ...over,
  };
  return { api, calls, emitPurchase: (p: IapPurchase) => onPurchase?.(p), emitError: (e: { code?: string; message: string; productId?: string | null }) => onError?.(e), listening: () => !!onPurchase || !!onError };
}

describe("ExpoIapPurchaseClient.products", () => {
  it("shows store prices, never the spec prices", async () => {
    const f = fakeIap();
    const list = await new ExpoIapPurchaseClient(f.api).products();
    expect(list.map((p) => p.priceText)).toEqual(["$11.49 per month", "$83.99 per year", "$3.49"]);
    expect(list.some((p) => /9\.99|79\.99|2\.99/.test(p.priceText))).toBe(false);
  });

  it("leaves out a product the store did not return instead of filling in a spec price", async () => {
    const f = fakeIap({ fetchProducts: async () => [{ id: "scanner.pack25", displayPrice: "$3.49" }] });
    const list = await new ExpoIapPurchaseClient(f.api).products();
    expect(list.map((p) => p.id)).toEqual(["scanner.pack25"]);
  });

  it("fails plainly when the store returns nothing", async () => {
    const f = fakeIap({ fetchProducts: async () => [] });
    await expect(new ExpoIapPurchaseClient(f.api).products()).rejects.toBeInstanceOf(PurchaseFailure);
  });

  it("connects once", async () => {
    const f = fakeIap();
    const c = new ExpoIapPurchaseClient(f.api);
    await c.products();
    await c.products();
    expect(f.calls.filter((x) => x === "init")).toHaveLength(1);
  });

  it("fails plainly when the store connection fails, and tries again next time", async () => {
    let n = 0;
    const f = fakeIap({ initConnection: async () => { if (n++ === 0) throw new Error("offline"); return true; } });
    const c = new ExpoIapPurchaseClient(f.api);
    await expect(c.products()).rejects.toBeInstanceOf(PurchaseFailure);
    await expect(c.products()).resolves.toHaveLength(3);
  });
});

describe("ExpoIapPurchaseClient.buy", () => {
  it("returns the signed transaction and requests a subscription for a subscription id", async () => {
    const f = fakeIap();
    const c = new ExpoIapPurchaseClient(f.api);
    const p = c.buy("scanner.monthly");
    await vi.waitFor(() => expect(f.calls).toContain("request:subs:scanner.monthly"));
    f.emitPurchase({ productId: "scanner.monthly", transactionId: "1", purchaseToken: "JWS.MONTHLY" });
    expect(await p).toBe("JWS.MONTHLY");
    expect(f.listening()).toBe(false);
  });

  it("requests an in app purchase for the pack", async () => {
    const f = fakeIap();
    const p = new ExpoIapPurchaseClient(f.api).buy("scanner.pack25");
    await vi.waitFor(() => expect(f.calls).toContain("request:in-app:scanner.pack25"));
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "2", purchaseToken: "JWS.PACK" });
    expect(await p).toBe("JWS.PACK");
  });

  it("ignores updates for other products", async () => {
    const f = fakeIap();
    const p = new ExpoIapPurchaseClient(f.api).buy("scanner.monthly");
    await vi.waitFor(() => expect(f.calls).toContain("request:subs:scanner.monthly"));
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "9", purchaseToken: "OTHER" });
    f.emitPurchase({ productId: "scanner.monthly", transactionId: "1", purchaseToken: "MINE" });
    expect(await p).toBe("MINE");
  });

  it("reports a cancel as a cancel", async () => {
    const f = fakeIap();
    const p = new ExpoIapPurchaseClient(f.api).buy("scanner.monthly");
    await vi.waitFor(() => expect(f.calls.length).toBeGreaterThan(1));
    f.emitError({ code: "user-cancelled", message: "x", productId: "scanner.monthly" });
    await expect(p).rejects.toMatchObject({ cancelled: true });
  });

  it("fails plainly when the store sends no signed receipt, and never invents one", async () => {
    const f = fakeIap();
    const p = new ExpoIapPurchaseClient(f.api).buy("scanner.monthly");
    await vi.waitFor(() => expect(f.calls.length).toBeGreaterThan(1));
    f.emitPurchase({ productId: "scanner.monthly", transactionId: "1", purchaseToken: null });
    await expect(p).rejects.toBeInstanceOf(PurchaseFailure);
  });

  it("refuses an unknown product without touching the store", async () => {
    const f = fakeIap();
    await expect(new ExpoIapPurchaseClient(f.api).buy("scanner.free")).rejects.toBeInstanceOf(PurchaseFailure);
    expect(f.calls).toEqual([]);
  });

  it("times out instead of hanging", async () => {
    vi.useFakeTimers();
    const f = fakeIap();
    const p = new ExpoIapPurchaseClient(f.api, 1000).buy("scanner.monthly");
    const assertion = expect(p).rejects.toThrow(/took too long/);
    await vi.advanceTimersByTimeAsync(1500);
    await assertion;
    vi.useRealTimers();
  });

  it("surfaces a request failure", async () => {
    const f = fakeIap({ requestPurchase: async () => { throw new Error("store busy"); } });
    await expect(new ExpoIapPurchaseClient(f.api).buy("scanner.monthly")).rejects.toThrow(/store busy/);
  });
});

describe("ExpoIapPurchaseClient.restore and finish", () => {
  it("restores signed transactions for our products only, through the same interface", async () => {
    const f = fakeIap({
      getAvailablePurchases: async () => [
        { productId: "scanner.annual", transactionId: "5", purchaseToken: "JWS.ANNUAL" },
        { productId: "something.else", transactionId: "6", purchaseToken: "NOPE" },
        { productId: "scanner.pack25", transactionId: "7", purchaseToken: null },
      ],
    });
    const out = await new ExpoIapPurchaseClient(f.api).restore();
    expect(out).toEqual(["JWS.ANNUAL"]);
    expect(f.calls).toContain("restore");
  });

  it("finishes a transaction only after being told, marking the pack as consumable", async () => {
    const f = fakeIap();
    const c = new ExpoIapPurchaseClient(f.api);
    const p = c.buy("scanner.pack25");
    await vi.waitFor(() => expect(f.calls).toContain("request:in-app:scanner.pack25"));
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "2", purchaseToken: "JWS.PACK" });
    await p;
    expect(f.calls.some((x) => x.startsWith("finish"))).toBe(false);
    await c.finish("JWS.PACK");
    expect(f.calls).toContain("finish:scanner.pack25:true");
    await c.finish("JWS.PACK");
    expect(f.calls.filter((x) => x.startsWith("finish"))).toHaveLength(1);
  });

  it("finish does nothing for a transaction it never handed out", async () => {
    const f = fakeIap();
    await new ExpoIapPurchaseClient(f.api).finish("unknown");
    expect(f.calls).toEqual([]);
  });
});

describe("selectPurchaseClient", () => {
  const iap = fakeIap().api;
  it("is the real client by default", () => {
    expect(selectPurchaseClient({ mockFlag: undefined, isDevBuild: true, iap }).kind).toBe("storekit");
    expect(selectPurchaseClient({ mockFlag: undefined, isDevBuild: false, iap }).kind).toBe("storekit");
  });
  it("is the mock only with the explicit flag in a development build", () => {
    const c = selectPurchaseClient({ mockFlag: "1", isDevBuild: true, iap });
    expect(c.kind).toBe("mock");
    expect(c).toBeInstanceOf(MockPurchaseClient);
  });
  it("ignores the flag in a production build", () => {
    expect(selectPurchaseClient({ mockFlag: "1", isDevBuild: false, iap }).kind).toBe("storekit");
  });
  it("ignores any other flag value", () => {
    expect(selectPurchaseClient({ mockFlag: "true", isDevBuild: true, iap }).kind).toBe("storekit");
  });
});
