import { VENDOR_TIMEOUT_MS, VendorError, type BarcodeProduct, type BarcodeProvider } from "./types";

/**
 * UPCitemdb lookup.
 * From UPCitemdb's API page: free path /prod/trial, paid path /prod/v1, paid key sent as header user_key,
 * and key_type header. UNVERIFIED because the docs pages fetched did not show them:
 * the host (api.upcitemdb.com), the query parameter name (upc), and the response fields
 * (items[].title, brand, model). Confirm on the first free tier call.
 */
export class UpcItemDb implements BarcodeProvider {
  readonly id = "upcitemdb";
  readonly dataSource = "real" as const;
  constructor(
    private userKey: string | undefined,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async lookup(code: string): Promise<BarcodeProduct | null> {
    const clean = code.replace(/\D/g, "");
    if (clean.length < 8) return null;
    const path = this.userKey ? "/prod/v1/lookup" : "/prod/trial/lookup";
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.userKey) {
      headers["user_key"] = this.userKey;
      headers["key_type"] = "3scale";
    }
    const res = await this.fetchImpl(`https://api.upcitemdb.com${path}?upc=${clean}`, { headers, signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS) }).catch((e) => {
      throw new VendorError("upcitemdb", e instanceof Error && e.name === "TimeoutError" ? "timed out" : "unreachable", 504);
    });
    if (res.status === 404) return null;
    if (res.status === 429) throw new VendorError("upcitemdb", "daily limit reached", 429);
    if (!res.ok) throw new VendorError("upcitemdb", `lookup failed (${res.status})`, res.status);
    return parseUpc(await res.json().catch(() => null));
  }
}

/** Pure parser so tests can feed it saved vendor shaped answers. */
export function parseUpc(json: unknown): BarcodeProduct | null {
  const o = json as { items?: unknown } | null;
  if (!o || typeof o !== "object") throw new VendorError("upcitemdb", "the answer was not readable", 502);
  if (o.items === undefined) return null;
  if (!Array.isArray(o.items)) throw new VendorError("upcitemdb", "items was not a list", 502);
  const item = o.items[0] as { title?: unknown; brand?: unknown; model?: unknown } | undefined;
  if (!item || typeof item.title !== "string" || !item.title.trim()) return null;
  return {
    title: item.title.trim(),
    brand: typeof item.brand === "string" && item.brand.trim() ? item.brand.trim() : undefined,
    model: typeof item.model === "string" && item.model.trim() ? item.model.trim() : undefined,
  };
}
