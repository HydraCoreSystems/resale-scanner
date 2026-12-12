import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, computeStats, type SoldRow } from "@rs/core";
import { buildAnswer, fetchedText, filterRows, safeLink } from "../src/answer-model";
import { RULES, parseSetting, sanitizeSettings } from "../src/settings-validate";
import { syncOwnedPurchases } from "../src/sync-purchases";
import { wordsProblem } from "../src/words";

const row = (price: number, condition?: string, i = 0): SoldRow => ({ title: `t${i}`, price, soldDate: "2026-12-01", condition });

describe("1.5 the answer screen uses the server median", () => {
  it("server median $100 never becomes a phone median $10", () => {
    // The newest 100 are $10 and the older 140 are $100. The server's median over all 240 is $100.
    const rows = Array.from({ length: 240 }, (_, i) => row(i < 100 ? 10 : 100, "Pre-Owned", i));
    const serverStats = computeStats(rows);
    expect(serverStats.median).toBe(100);
    const view = buildAnswer({ serverStats, rows: rows.slice(0, 100), condition: "any", tagPrice: null, settings: DEFAULT_SETTINGS });
    expect(view.stats.median).toBe(100);
    expect(view.stats.count).toBe(240);
  });
  it("a condition filter is the only thing that recomputes, and it says so by changing the count", () => {
    const rows = [row(10, "New", 1), row(12, "New", 2), row(100, "Pre-Owned", 3), row(110, "Pre-Owned", 4), row(120, "Pre-Owned", 5), row(130, "Pre-Owned", 6)];
    const serverStats = computeStats(rows);
    expect(buildAnswer({ serverStats, rows, condition: "used", tagPrice: null, settings: DEFAULT_SETTINGS }).stats.count).toBe(4);
    expect(buildAnswer({ serverStats, rows, condition: "any", tagPrice: null, settings: DEFAULT_SETTINGS }).stats).toBe(serverStats);
  });
  it("unknown condition stays unknown: neither new nor used", () => {
    const rows = [row(10, "New"), row(20, undefined), row(30, "Pre-Owned")];
    expect(filterRows(rows, "new")).toHaveLength(1);
    expect(filterRows(rows, "used")).toHaveLength(1);
    expect(buildAnswer({ serverStats: computeStats(rows), rows, condition: "any", tagPrice: null, settings: DEFAULT_SETTINGS }).unknownCount).toBe(1);
  });
});

describe("2.3 thin and zero states", () => {
  it("two sales at $10 and $1,000 do not get a big median", () => {
    const rows = [row(10, "Used", 1), row(1000, "Used", 2)];
    const v = buildAnswer({ serverStats: computeStats(rows), rows, condition: "any", tagPrice: 5, settings: DEFAULT_SETTINGS });
    expect(v.thin).toBe(true);
    expect(v.showMedian).toBe(false);
    expect(v.verdict?.call).toBe("not_enough_sales");
  });
  it("zero sales is its own empty state", () => {
    const v = buildAnswer({ serverStats: computeStats([]), rows: [], condition: "any", tagPrice: null, settings: DEFAULT_SETTINGS });
    expect(v.empty).toBe(true);
    expect(v.showMedian).toBe(false);
  });
});

describe("2.10 settings validation", () => {
  const fee = RULES.find((r) => r.key === "feePercent")!;
  it("empty never becomes zero", () => {
    expect(parseSetting("", fee).ok).toBe(false);
    expect(parseSetting("   ", fee).ok).toBe(false);
    expect(parseSetting("$", fee).ok).toBe(false);
  });
  it("junk and out of range values are refused with the range shown", () => {
    for (const t of ["abc", "1.2.3", "-5", "200", "41"]) {
      const r = parseSetting(t, fee);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/0 and 40/);
    }
  });
  it("good values pass", () => {
    expect(parseSetting("13.6%", fee)).toEqual({ ok: true, value: 13.6 });
    expect(parseSetting("0", fee)).toEqual({ ok: true, value: 0 });
  });
  it("a bad saved value falls back to the starting value", () => {
    const s = sanitizeSettings({ feePercent: 200, shipping: -1, minProfit: 5 }, DEFAULT_SETTINGS);
    expect(s.feePercent).toBe(DEFAULT_SETTINGS.feePercent);
    expect(s.shipping).toBe(DEFAULT_SETTINGS.shipping);
    expect(s.minProfit).toBe(5);
  });
});

describe("3.1 words messages", () => {
  it("separates too short from too long", () => {
    expect(wordsProblem("ab")).toMatch(/at least 3/);
    expect(wordsProblem("x".repeat(121))).toMatch(/121 characters.*120 or fewer/);
    expect(wordsProblem("Sony WH-1000XM4")).toBeNull();
  });
});

describe("2.11 evidence", () => {
  it("only https links open", () => {
    expect(safeLink("https://www.ebay.com/itm/1")).toBe("https://www.ebay.com/itm/1");
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("http://x")).toBeNull();
    expect(safeLink(undefined)).toBeNull();
  });
  it("fetched time is plain", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    expect(fetchedText("2026-12-11T11:00:00Z", now)).toBe("Sold prices fetched 60 minutes ago.");
    expect(fetchedText("2026-12-09T12:00:00Z", now)).toBe("Sold prices fetched 2 days ago.");
    expect(fetchedText(null, now)).toBeNull();
  });
});

describe("1.8 renewals without a Restore tap", () => {
  const ent = (n: number) => ({ plan: "paid", freeRemaining: 0, allowanceRemaining: n, packBalance: 0, totalRemaining: n, renewsOrExpires: "2027-01-01" }) as const;
  it("sends every owned purchase and takes the newest entitlement", async () => {
    const sent: string[] = [];
    const r = await syncOwnedPurchases({
      owned: async () => ["play:a", "play:b"],
      send: async (x) => {
        sent.push(x);
        return { entitlement: ent(sent.length === 1 ? 50 : 100) };
      },
    });
    expect(sent).toEqual(["play:a", "play:b"]);
    expect(r.entitlement?.totalRemaining).toBe(100);
  });
  it("one failing receipt does not stop the others", async () => {
    const r = await syncOwnedPurchases({
      owned: async () => ["bad", "good"],
      send: async (x) => {
        if (x === "bad") throw new Error("no");
        return { entitlement: ent(100) };
      },
    });
    expect(r.failed).toBe(1);
    expect(r.entitlement?.totalRemaining).toBe(100);
  });
  it("a store that cannot be read changes nothing and does not throw", async () => {
    const r = await syncOwnedPurchases({ owned: async () => Promise.reject(new Error("store")), send: async () => ({}) });
    expect(r).toEqual({ entitlement: null, sent: 0, failed: 0, pending: 0 });
  });
  it("a pending payment grants nothing", async () => {
    const r = await syncOwnedPurchases({ owned: async () => ["p"], send: async () => ({ pending: true }) });
    expect(r.pending).toBe(1);
    expect(r.entitlement).toBeNull();
  });
});

import { loadProductsState } from "../src/paywall-model";
describe("2.4 paywall products", () => {
  it("a rejected store call is an error state, not a silent blank", async () => {
    expect((await loadProductsState(() => Promise.reject(new Error("store down")))).status).toBe("error");
  });
  it("an empty list is its own state, and real products are ready", async () => {
    expect((await loadProductsState(async () => [])).status).toBe("empty");
    const r = await loadProductsState(async () => [{ id: "scanner.pack25", title: "t", detail: "d", priceText: "store text" } as never]);
    expect(r.status).toBe("ready");
  });
});

import { interpretHealth } from "../src/server-state";
describe("2.1 one data state everywhere", () => {
  it("unavailable and not ready both read as data unavailable", () => {
    expect(interpretHealth({ providers: { sold: "unavailable" } }).dataUnavailable).toBe(true);
    expect(interpretHealth({ ready: false, providers: {} }).dataUnavailable).toBe(true);
    expect(interpretHealth({ providers: { sold: "live", soldVerified: true } }).dataUnavailable).toBe(false);
  });
});
