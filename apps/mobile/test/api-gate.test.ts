import { afterEach, describe, expect, it, vi } from "vitest";
import { api, serverCheck } from "../src/api";
import { buyAndVerify } from "../src/server-gate";

vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { apiUrl: "https://fixture.test" } } } }));

const live = {
  ready: true, storeAnswered: true,
  providers: { sold: "live", soldVerified: true },
  purchasesOpen: { apple: true },
};

afterEach(() => vi.unstubAllGlobals());

describe("API gate", () => {
  it("refuses all four scan writes when a newer check closes the server", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(live))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    const open = await serverCheck.recheck();
    await serverCheck.recheck();
    expect(() => api.scanPhoto(open, "photo", "image/jpeg")).toThrow(/being checked/);
    expect(() => api.scanBarcode(open, "012345678905")).toThrow(/being checked/);
    expect(() => api.scanText(open, "Sony headphones")).toThrow(/being checked/);
    expect(() => api.price(open, "scan-id", "Sony headphones")).toThrow(/being checked/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("submits a receipt after closure and omits misleading charge copy from a refusal", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(live))
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(Response.json({ error: "Nothing was charged." }, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const purchase = buyAndVerify(serverCheck.recheck, "apple", async () => {
      await serverCheck.recheck();
      return "signed-receipt";
    }, api.purchase);
    await expect(purchase).rejects.toThrow("We could not verify the store receipt.");
    expect(fetch).toHaveBeenCalledTimes(3);
    const [url, options] = fetch.mock.calls[2];
    expect(url).toMatch(/\/v1\/purchases$/);
    expect(JSON.parse(options.body)).toEqual({ signedTransaction: "signed-receipt" });
  });
});
