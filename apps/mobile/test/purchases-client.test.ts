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
    requestPurchase: async (r) => { calls.push(`request:${r.type}:${"apple" in r.request ? r.request.apple.sku : r.request.google.skus[0]}`); },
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

// ---------------------------------------------------------------------------------------------
// Android: Google Play shape. Same test double, not Play Billing. Real behavior needs a device and real products.
// ---------------------------------------------------------------------------------------------

import { platformCopy, manageSubscriptionsUrl } from "../src/platform-copy";
import { encodePlayReceipt, parsePlayReceipt } from "../src/play-receipt";
import { GoogleSignInFailure, googleIdToken } from "../src/google-signin";
import { signInRoute } from "../src/signin-route";
import type { IapPurchaseRequest } from "../src/purchases-client";

const playProducts = [
  {
    id: "scanner.monthly",
    displayPrice: "$11.49",
    subscriptionOffers: [
      // A free trial offer comes first and has two phases. It must not be the one we sell.
      { offerTokenAndroid: "TRIAL-TOKEN", pricingPhasesAndroid: { pricingPhaseList: [
        { billingPeriod: "P1W", formattedPrice: "Free", recurrenceMode: 2 },
        { billingPeriod: "P1M", formattedPrice: "$11.49", recurrenceMode: 1 },
      ] } },
      { offerTokenAndroid: "MONTHLY-BASE-TOKEN", pricingPhasesAndroid: { pricingPhaseList: [{ billingPeriod: "P1M", formattedPrice: "$11.49", recurrenceMode: 1 }] } },
    ],
  },
  {
    id: "scanner.annual",
    displayPrice: "$83.99",
    subscriptionOffers: [{ offerTokenAndroid: "ANNUAL-BASE-TOKEN", pricingPhasesAndroid: { pricingPhaseList: [{ billingPeriod: "P1Y", formattedPrice: "$83.99", recurrenceMode: 1 }] } }],
  },
  { id: "scanner.pack25", displayPrice: "$3.49" },
];

function fakePlay(over: Partial<IapApi> = {}) {
  const requests: { type: string; request: IapPurchaseRequest }[] = [];
  const f = fakeIap({
    fetchProducts: async () => playProducts,
    requestPurchase: async (r) => { requests.push(r); },
    ...over,
  });
  return { ...f, requests };
}
const android = (api: IapApi) => new ExpoIapPurchaseClient(api, undefined, "android");

describe("Android products", () => {
  it("shows Play prices with the period, never the spec prices, and returns both plans and the pack", async () => {
    const f = fakePlay();
    const list = await android(f.api).products();
    expect(list.map((p) => [p.id, p.priceText])).toEqual([
      ["scanner.monthly", "$11.49 per month"],
      ["scanner.annual", "$83.99 per year"],
      ["scanner.pack25", "$3.49"],
    ]);
  });

  it("asks Play for subscriptions and one time products together", async () => {
    let asked: unknown;
    const f = fakePlay({ fetchProducts: async (r) => { asked = r; return playProducts; } });
    await android(f.api).products();
    expect(asked).toEqual({ skus: ["scanner.monthly", "scanner.annual", "scanner.pack25"], type: "all" });
  });

  it("leaves out a plan that has no sellable offer instead of inventing one", async () => {
    const f = fakePlay({ fetchProducts: async () => [{ id: "scanner.monthly", displayPrice: "$11.49", subscriptionOffers: [] }, { id: "scanner.pack25", displayPrice: "$3.49" }] });
    expect((await android(f.api).products()).map((p) => p.id)).toEqual(["scanner.pack25"]);
  });
});

describe("Android buy: the purchase request is the Google shape, chosen by platform", () => {
  it("sends a plan with its base plan offer token, not the trial offer", async () => {
    const f = fakePlay();
    const c = android(f.api);
    const p = c.buy("scanner.monthly");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    expect(f.requests[0]).toEqual({ type: "subs", request: { google: { skus: ["scanner.monthly"], subscriptionOffers: [{ sku: "scanner.monthly", offerToken: "MONTHLY-BASE-TOKEN" }] } } });
    f.emitPurchase({ productId: "scanner.monthly", transactionId: "GPA.1", purchaseToken: "PLAYTOKEN-1", purchaseState: "purchased" });
    expect(await p).toBe("play:scanner.monthly:PLAYTOKEN-1");
  });

  it("sends the scan pack as an in app product with no offer", async () => {
    const f = fakePlay();
    const c = android(f.api);
    const p = c.buy("scanner.pack25");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    expect(f.requests[0]).toEqual({ type: "in-app", request: { google: { skus: ["scanner.pack25"] } } });
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "GPA.2", purchaseToken: "PLAYTOKEN-2", purchaseState: "purchased" });
    expect(await p).toBe("play:scanner.pack25:PLAYTOKEN-2");
  });

  it("never sends the Apple shape on Android, and never sends the Google shape on iOS", async () => {
    const a = fakePlay();
    const pa = android(a.api).buy("scanner.pack25");
    await vi.waitFor(() => expect(a.requests).toHaveLength(1));
    expect("apple" in a.requests[0]!.request).toBe(false);
    a.emitPurchase({ productId: "scanner.pack25", transactionId: "1", purchaseToken: "T-android-1", purchaseState: "purchased" });
    await pa;

    const i = fakePlay();
    const pi = new ExpoIapPurchaseClient(i.api).buy("scanner.pack25");
    await vi.waitFor(() => expect(i.requests).toHaveLength(1));
    expect(i.requests[0]).toEqual({ type: "in-app", request: { apple: { sku: "scanner.pack25" } } });
    i.emitPurchase({ productId: "scanner.pack25", transactionId: "1", purchaseToken: "JWS.PACK" });
    expect(await pi).toBe("JWS.PACK");
  });

  it("loads the offer token itself when the buyer taps before the products loaded", async () => {
    const f = fakePlay();
    const p = android(f.api).buy("scanner.annual");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    expect(f.requests[0]!.request).toMatchObject({ google: { subscriptionOffers: [{ offerToken: "ANNUAL-BASE-TOKEN" }] } });
    f.emitPurchase({ productId: "scanner.annual", transactionId: "1", purchaseToken: "T-annual-1", purchaseState: "purchased" });
    await p;
  });

  it("refuses to grant or finish a pending Play purchase", async () => {
    const f = fakePlay();
    const p = android(f.api).buy("scanner.pack25");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "1", purchaseToken: "T-pending-1", purchaseState: "pending" });
    await expect(p).rejects.toThrow(/pending/);
    expect(f.calls.some((c) => c.startsWith("finish"))).toBe(false);
  });

  it("reports a cancelled purchase as cancelled", async () => {
    const f = fakePlay();
    const p = android(f.api).buy("scanner.pack25");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.emitError({ code: "user-cancelled", message: "x", productId: "scanner.pack25" });
    await expect(p).rejects.toMatchObject({ cancelled: true });
  });
});

describe("Android finish and restore", () => {
  it("consumes a bought pack after the server accepts it, so it can be bought again, and acknowledges a plan", async () => {
    const f = fakePlay();
    const c = android(f.api);
    const pack = c.buy("scanner.pack25");
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.emitPurchase({ productId: "scanner.pack25", transactionId: "1", purchaseToken: "T-pack-1", purchaseState: "purchased" });
    await c.finish!(await pack);
    expect(f.calls).toContain("finish:scanner.pack25:true");

    const plan = c.buy("scanner.monthly");
    await vi.waitFor(() => expect(f.requests).toHaveLength(2));
    f.emitPurchase({ productId: "scanner.monthly", transactionId: "2", purchaseToken: "T-plan-1", purchaseState: "purchased" });
    await c.finish!(await plan);
    expect(f.calls).toContain("finish:scanner.monthly:false");
  });

  it("restore reads the active Play purchases and returns Play receipts, skipping unknown and pending ones", async () => {
    const f = fakePlay({
      getAvailablePurchases: async () => [
        { productId: "scanner.annual", transactionId: "a", purchaseToken: "T-annual-owned", purchaseState: "purchased" },
        { productId: "scanner.pack25", transactionId: "b", purchaseToken: "T-pack-unconsumed", purchaseState: "pending" },
        { productId: "something.else", transactionId: "c", purchaseToken: "T-other", purchaseState: "purchased" },
      ],
    });
    expect(await android(f.api).restore()).toEqual(["play:scanner.annual:T-annual-owned"]);
    expect(f.calls).not.toContain("restore");
  });

  it("closes out a restored pack that was never consumed, and an unacknowledged plan, but not an acknowledged plan", async () => {
    const f = fakePlay({
      getAvailablePurchases: async () => [
        { productId: "scanner.pack25", transactionId: "b", purchaseToken: "T-pack-unconsumed", purchaseState: "purchased" },
        { productId: "scanner.monthly", transactionId: "c", purchaseToken: "T-plan-unacked", purchaseState: "purchased", isAcknowledgedAndroid: false },
        { productId: "scanner.annual", transactionId: "d", purchaseToken: "T-plan-acked", purchaseState: "purchased", isAcknowledgedAndroid: true },
      ],
    });
    const c = android(f.api);
    for (const r of await c.restore()) await c.finishRestored!(r);
    expect(f.calls.filter((x) => x.startsWith("finish"))).toEqual(["finish:scanner.pack25:true", "finish:scanner.monthly:false"]);
  });

  it("finishRestored does nothing on iOS", async () => {
    const f = fakeIap({ getAvailablePurchases: async () => [{ productId: "scanner.pack25", transactionId: "1", purchaseToken: "JWS.PACK" }] });
    const c = new ExpoIapPurchaseClient(f.api);
    for (const r of await c.restore()) await c.finishRestored!(r);
    expect(f.calls.some((x) => x.startsWith("finish"))).toBe(false);
  });

  it("iOS restore still syncs with the store first", async () => {
    const f = fakeIap();
    await new ExpoIapPurchaseClient(f.api).restore();
    expect(f.calls).toContain("restore");
  });
});

describe("Play receipts", () => {
  it("round trip, and an Apple signed transaction or a mock string is never read as a Play receipt", () => {
    expect(parsePlayReceipt(encodePlayReceipt("scanner.pack25", "a.b-c_d:e"))).toEqual({ productId: "scanner.pack25", purchaseToken: "a.b-c_d:e" });
    expect(parsePlayReceipt("eyJhbGciOiJFUzI1NiJ9.payload.sig")).toBeNull();
    expect(parsePlayReceipt("mock:scanner.pack25:1")).toBeNull();
    expect(parsePlayReceipt("play:")).toBeNull();
    expect(parsePlayReceipt("play:scanner.pack25:")).toBeNull();
  });
});

describe("Platform wording", () => {
  it("Android names Google Play, never Apple, and iOS keeps the wording it shipped with", () => {
    const a = platformCopy("android");
    expect(Object.values(a).join(" ")).not.toMatch(/Apple|App Store/);
    expect(a.renewalNotice).toMatch(/Google Play/);
    const i = platformCopy("ios");
    expect(i.renewalNotice).toBe("Subscriptions renew automatically each period until you cancel in your Apple ID settings, at least 24 hours before the period ends. Payment is charged to your Apple ID.");
    expect(i.nothingToRestore).toBe("No earlier purchases found on this Apple ID.");
  });
  it("has no dash characters in any fixed copy", () => {
    for (const p of ["ios", "android"] as const) for (const v of Object.values(platformCopy(p))) expect(v).not.toMatch(/[–—]|--/);
  });
  it("the manage subscription link lands on the Play page on Android and the App Store page on iOS", () => {
    expect(manageSubscriptionsUrl("android", "com.gatheringmoss.resalescanner")).toBe("https://play.google.com/store/account/subscriptions?package=com.gatheringmoss.resalescanner");
    expect(manageSubscriptionsUrl("ios")).toBe("https://apps.apple.com/account/subscriptions");
  });
  it("Android client error wording names Google Play", async () => {
    const f = fakePlay({ initConnection: async () => false });
    await expect(android(f.api).products()).rejects.toThrow("Google Play is not available on this device right now.");
    const g = fakeIap({ initConnection: async () => false });
    await expect(new ExpoIapPurchaseClient(g.api).products()).rejects.toThrow("The App Store is not available on this device right now.");
  });
});

describe("Sign in route by platform", () => {
  it("Android uses Google and everything else keeps Apple", () => {
    expect(signInRoute("android")).toBe("google");
    expect(signInRoute("ios")).toBe("apple");
    expect(signInRoute("web")).toBe("apple");
  });

  const fakeGoogle = (r: { type: string; data?: { idToken?: string | null } | null } | Error) => {
    const calls: string[] = [];
    return {
      calls,
      api: {
        configure: (o: { webClientId: string }) => { calls.push(`configure:${o.webClientId}`); },
        hasPlayServices: async () => true,
        signIn: async () => { if (r instanceof Error) throw r; return r; },
      },
    };
  };
  it("asks Google for a token for the web client and returns it", async () => {
    const g = fakeGoogle({ type: "success", data: { idToken: "GOOGLE.ID.TOKEN" } });
    expect(await googleIdToken(g.api, "web-client-id")).toBe("GOOGLE.ID.TOKEN");
    expect(g.calls).toEqual(["configure:web-client-id"]);
  });
  it("treats a closed sheet as cancelled, not as an error", async () => {
    await expect(googleIdToken(fakeGoogle({ type: "cancelled" }).api, "w")).rejects.toMatchObject({ cancelled: true });
    await expect(googleIdToken(fakeGoogle(Object.assign(new Error("x"), { code: "SIGN_IN_CANCELLED" })).api, "w")).rejects.toMatchObject({ cancelled: true });
  });
  it("fails in plain words when no client id is set in the build, or Google returns no token", async () => {
    await expect(googleIdToken(fakeGoogle({ type: "success", data: { idToken: "t" } }).api, "")).rejects.toBeInstanceOf(GoogleSignInFailure);
    await expect(googleIdToken(fakeGoogle({ type: "success", data: { idToken: null } }).api, "w")).rejects.toThrow(/did not return/);
    await expect(googleIdToken(fakeGoogle(new Error("DEVELOPER_ERROR")).api, "w")).rejects.toThrow(/Google sign in failed/);
  });
});
