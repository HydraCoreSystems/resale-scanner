import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CompSniper, parseCompSniper } from "../src/providers/compsniper";
import { SerpApiLens, parseLensMatches } from "../src/providers/serpapi";
import { UpcItemDb, parseUpc } from "../src/providers/upcitemdb";
import { VendorError } from "../src/providers/types";

// Every fixture here is SYNTHETIC: written by hand from the field names in each vendor's docs.
// None is a recorded vendor response. No vendor access has been authorized, so contract proof is still owed.
const busy = JSON.parse(readFileSync(new URL("./fixtures/compsniper-busy.json", import.meta.url), "utf8"));
const NOW = new Date("2026-11-25T12:00:00Z");

describe("1.7 CompSniper rows", () => {
  const out = parseCompSniper(busy, NOW);
  it("keeps dollar rows with real dates and uses the accepted offer for Best Offer sales", () => {
    expect(out.rows.map((r) => r.price)).toEqual([148.5, 189, 140, 100]);
    expect(out.rows[2]?.title).toMatch(/Best Offer/);
  });
  it("turns away euros, other currencies, negatives, future dates, old dates, missing dates, missing titles", () => {
    expect(out.rejected).toEqual({
      "best offer with no accepted price": 1,
      "currency not USD": 2,
      "negative price": 1,
      "sold date in the future": 1,
      "sold date too old": 1,
      "no valid sold date": 1,
      "no title": 1,
    });
  });
  it("EUR is never read as dollars", () => {
    const r = parseCompSniper({ items: [{ title: "x", soldPrice: "120 EUR", endedAt: "2026-11-01T00:00:00Z" }] }, NOW);
    expect(r.rows).toHaveLength(0);
  });
  it("drops a bad shipping value but keeps the sale", () => {
    expect(out.rows[3]?.shipping).toBeUndefined();
    expect(out.rows[1]?.shipping).toBe(8.5);
  });
  it("an answer that is not a list is a vendor fault, not an empty result", () => {
    expect(parseCompSniper({ error: "x" }, NOW).shapeError).toBeTruthy();
    expect(parseCompSniper(null, NOW).shapeError).toBeTruthy();
  });
  it("a bad shape reaches the shopper as a refunded failure", async () => {
    const f = (async () => new Response(JSON.stringify({ nope: 1 }), { status: 200 })) as unknown as typeof fetch;
    await expect(new CompSniper("k", f).fetchSold({ keyword: "x", lookbackDays: 90 })).rejects.toBeInstanceOf(VendorError);
  });
  it("asks for one page of 240 rows and says what it asked", async () => {
    let url = "";
    const f = (async (u: string) => {
      url = String(u);
      return new Response(JSON.stringify(busy), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new CompSniper("k", f);
    await p.fetchSold({ keyword: "Sony WH-1000XM4", lookbackDays: 90 });
    expect(url).toContain("count=240");
    expect(url).toContain("sold=true");
    expect(Object.keys(p.lastRejected).length).toBeGreaterThan(0);
  });
  it("a vendor that hangs becomes a 504 vendor error", async () => {
    const f = (async (_u: string, init: { signal: AbortSignal }) =>
      new Promise((_r, rej) => (init.signal.aborted ? rej(init.signal.reason) : init.signal.addEventListener("abort", () => rej(init.signal.reason))))) as unknown as typeof fetch;
    const realTimeout = AbortSignal.timeout;
    (AbortSignal as unknown as { timeout: (n: number) => AbortSignal }).timeout = () => AbortSignal.abort(Object.assign(new Error("t"), { name: "TimeoutError" }));
    try {
      await expect(new CompSniper("k", f).fetchSold({ keyword: "x", lookbackDays: 90 })).rejects.toMatchObject({ status: 504 });
    } finally {
      (AbortSignal as unknown as { timeout: typeof realTimeout }).timeout = realTimeout;
    }
  });
});

describe("1.11 SerpApi and UPCitemdb shapes", () => {
  it("parses Lens matches and ignores untitled ones", () => {
    const m = parseLensMatches({ visual_matches: [{ title: " Sony WH-1000XM4 ", link: "https://a", source: "eBay", price: { value: "$150" } }, { link: "x" }, { title: 5 }] });
    expect(m).toEqual([{ title: "Sony WH-1000XM4", link: "https://a", source: "eBay", price: "$150" }]);
  });
  it("Lens: an error or a wrong shape is a vendor fault, no matches is an empty list", () => {
    expect(() => parseLensMatches({ error: "Invalid API key" })).toThrow(VendorError);
    expect(() => parseLensMatches({ visual_matches: "x" })).toThrow(VendorError);
    expect(() => parseLensMatches(null)).toThrow(VendorError);
    expect(parseLensMatches({})).toEqual([]);
  });
  it("Lens sends the uploaded image id", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify(String(u).includes("/image") ? { image_id: "abc" } : { visual_matches: [{ title: "t" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await new SerpApiLens("k", f).matchImage(new Uint8Array(10), "image/jpeg");
    expect(out).toHaveLength(1);
    expect(urls[1]).toContain("image_id=abc");
  });
  it("UPC: parses a product, treats a miss as null, and a wrong shape as a vendor fault", () => {
    expect(parseUpc({ items: [{ title: " Sony headphones ", brand: "Sony", model: "WH-1000XM4" }] })).toEqual({ title: "Sony headphones", brand: "Sony", model: "WH-1000XM4" });
    expect(parseUpc({ items: [] })).toBeNull();
    expect(parseUpc({})).toBeNull();
    expect(() => parseUpc({ items: "x" })).toThrow(VendorError);
    expect(() => parseUpc(null)).toThrow(VendorError);
  });
  it("UPC: not found and rate limit are told apart", async () => {
    const nf = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect(await new UpcItemDb(undefined, nf).lookup("012345678905")).toBeNull();
    const rl = (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch;
    await expect(new UpcItemDb(undefined, rl).lookup("012345678905")).rejects.toMatchObject({ status: 429 });
  });
});
