import type { SoldRow } from "@rs/core";
import { VENDOR_TIMEOUT_MS, VendorError, type SoldProvider, type SoldQuery } from "./types";

/**
 * CompSniper sold listings.
 * From CompSniper docs read 2026-11-06:
 *  - GET https://api.compsniper.com/v1/scrape, about 90 days. GET /v1/research/sold reaches up to 3 years.
 *  - Auth: Authorization: Bearer <key>.
 *  - Params: keyword (required), page, count (1..240), sold, soldAfter, soldBefore, itemCondition,
 *    exactMatch, relevance, bestOfferPrice.
 *  - Items: title, url, condition, soldPrice, shippingPrice, endedAt, bestOfferAccepted, acceptedOfferPrice
 *    (acceptedOfferPrice present when bestOfferPrice=true).
 * One page of up to 240 rows is requested and no more. When 240 come back the app says more sales may exist.
 * UNVERIFIED (no vendor access has been authorized, so none of this has met a live answer): that /v1/research/sold takes the same parameters, and the exact types of the price fields
 * (this code accepts numbers or strings like "$12.50"). Our server computes its own median and range,
 * so the vendor summary is not used. relevance=false asks for raw rows so our cleaning is the only filter.
 */
export class CompSniper implements SoldProvider {
  readonly id = "compsniper";
  readonly dataSource = "real" as const;
  /** Rejected row counts from the latest call. For logs and tests. */
  lastRejected: Record<string, number> = {};
  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async fetchSold(q: SoldQuery): Promise<SoldRow[]> {
    const path = q.lookbackDays > 90 ? "/v1/research/sold" : "/v1/scrape";
    const after = new Date(Date.now() - q.lookbackDays * 86400000).toISOString().slice(0, 10);
    const params = new URLSearchParams({
      keyword: q.keyword,
      sold: "true",
      count: "240",
      soldAfter: after,
      bestOfferPrice: "true",
      relevance: "false",
    });
    const res = await this.fetchImpl(`https://api.compsniper.com${path}?${params}`, {
      headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS),
    }).catch((e) => {
      throw new VendorError("compsniper", e instanceof Error && e.name === "TimeoutError" ? "timed out" : "unreachable", 504);
    });
    if (res.status === 401 || res.status === 403) throw new VendorError("compsniper", "key rejected", res.status);
    if (res.status === 429) throw new VendorError("compsniper", "monthly requests used up", 429);
    if (!res.ok) throw new VendorError("compsniper", `request failed (${res.status})`, res.status);
    const json = await res.json().catch(() => null);
    const parsed = parseCompSniper(json, new Date());
    this.lastRejected = parsed.rejected;
    if (parsed.shapeError) throw new VendorError("compsniper", parsed.shapeError, 502);
    return parsed.rows;
  }
}

export interface ParsedSold {
  rows: SoldRow[];
  /** How many vendor rows were turned away, by reason. Nothing is silently dropped. */
  rejected: Record<string, number>;
  /** Set when the whole answer does not look like a sold list at all. */
  shapeError?: string;
}

const NOT_DOLLARS = /(€|£|¥|₹|\b(eur|gbp|cad|aud|jpy|cny|inr|mxn|chf)\b)/i;
const MAX_PRICE = 1_000_000;
const MAX_AGE_DAYS = 3 * 366;

/** Money must be a plain US dollar amount. A currency code or symbol other than USD or $ rejects the row. */
function dollars(v: unknown, currency: unknown): { ok: true; n: number } | { ok: false; why: string } {
  if (typeof currency === "string" && currency.trim() !== "" && !/^(usd|us\$|\$)$/i.test(currency.trim())) return { ok: false, why: "currency not USD" };
  if (typeof v === "number") return Number.isFinite(v) ? { ok: true, n: v } : { ok: false, why: "price not a number" };
  if (typeof v !== "string" || v.trim() === "") return { ok: false, why: "price missing" };
  if (NOT_DOLLARS.test(v)) return { ok: false, why: "currency not USD" };
  if (/-/.test(v.trim().replace(/^\$/, "").slice(0, 1)) || /^\(.*\)$/.test(v.trim())) return { ok: false, why: "negative price" };
  const n = Number(v.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? { ok: true, n } : { ok: false, why: "price not a number" };
}

/** Pure parser so tests can feed it saved vendor shaped answers. */
export function parseCompSniper(json: unknown, now: Date): ParsedSold {
  const rejected: Record<string, number> = {};
  const reject = (why: string) => {
    rejected[why] = (rejected[why] ?? 0) + 1;
  };
  const root = json as { items?: unknown } | null;
  if (!root || typeof root !== "object" || !Array.isArray(root.items)) {
    return { rows: [], rejected, shapeError: "the answer was not a list of sold items" };
  }
  const rows: SoldRow[] = [];
  for (const raw of root.items) {
    if (!raw || typeof raw !== "object") {
      reject("not an object");
      continue;
    }
    const it = raw as Record<string, unknown>;
    const title = typeof it["title"] === "string" ? it["title"].trim() : "";
    if (!title) {
      reject("no title");
      continue;
    }
    const currency = it["currency"] ?? it["soldCurrency"];

    // A Best Offer sale sold for the accepted offer, not the listed price. If it says so and gives no accepted price, the real price is unknown.
    const accepted = it["bestOfferAccepted"] === true || it["bestOfferAccepted"] === "true";
    const offerRaw = it["acceptedOfferPrice"];
    let priceRes;
    if (offerRaw !== undefined && offerRaw !== null && offerRaw !== "") priceRes = dollars(offerRaw, currency);
    else if (accepted) {
      reject("best offer with no accepted price");
      continue;
    } else priceRes = dollars(it["soldPrice"], currency);
    if (!priceRes.ok) {
      reject(priceRes.why);
      continue;
    }
    if (priceRes.n <= 0) {
      reject(priceRes.n < 0 ? "negative price" : "zero price");
      continue;
    }
    if (priceRes.n > MAX_PRICE) {
      reject("price out of range");
      continue;
    }

    const endedRaw = typeof it["endedAt"] === "string" ? it["endedAt"] : "";
    const t = Date.parse(endedRaw);
    if (!endedRaw || Number.isNaN(t)) {
      reject("no valid sold date");
      continue;
    }
    if (t > now.getTime() + 86400000) {
      reject("sold date in the future");
      continue;
    }
    if (now.getTime() - t > MAX_AGE_DAYS * 86400000) {
      reject("sold date too old");
      continue;
    }

    const ship = it["shippingPrice"] === undefined ? null : dollars(it["shippingPrice"], currency);
    rows.push({
      title,
      price: Math.round(priceRes.n * 100) / 100,
      shipping: ship && ship.ok && ship.n >= 0 && ship.n < MAX_PRICE ? ship.n : undefined,
      soldDate: new Date(t).toISOString().slice(0, 10),
      condition: typeof it["condition"] === "string" && it["condition"].trim() ? it["condition"].trim() : undefined,
      url: typeof it["url"] === "string" && /^https?:\/\//.test(it["url"]) ? it["url"] : undefined,
    });
  }
  return { rows, rejected };
}
