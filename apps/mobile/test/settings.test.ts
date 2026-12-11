import { DEFAULT_SETTINGS } from "@rs/core";
import { describe, expect, it, vi } from "vitest";
import { parseSettings } from "../src/settings";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));

describe("settings repair", () => {
  it("falls back for missing, torn or wrongly shaped settings", () => {
    for (const raw of [null, undefined, "", "not json", "{", "[]", "null", "42", '"text"', "[1,2]"]) {
      expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("repairs invalid fields and keeps valid saved values", () => {
    expect(parseSettings(JSON.stringify({
      feePercent: "13", shipping: -1, buyerShipping: 99999, otherCosts: 2, minProfit: 5, minReturnPercent: 1e9,
    }))).toEqual({ ...DEFAULT_SETTINGS, otherCosts: 2, minProfit: 5 });
    expect(parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, feePercent: 13.6, shipping: 8 })))
      .toEqual({ ...DEFAULT_SETTINGS, feePercent: 13.6, shipping: 8 });
  });
});
