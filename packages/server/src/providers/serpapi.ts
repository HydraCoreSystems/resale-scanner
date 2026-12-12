import { VENDOR_TIMEOUT_MS, VendorError, type NameMatch, type NamingProvider } from "./types";

/**
 * Google Lens through SerpApi.
 * Read from SerpApi docs on 2026-11-06:
 *  - POST https://serpapi.com/image, multipart field "image" plus api_key, returns { image_id }.
 *    JPG, PNG or WebP, 500 KB max, image_id expires after 10 minutes.
 *  - GET https://serpapi.com/search?engine=google_lens&type=visual_matches, response has visual_matches[]
 *    with title, link, source, price { value, extracted_value, currency }.
 * UNVERIFIED: the name of the Lens parameter that accepts an uploaded image_id. The docs page fetched
 * only showed the url parameter. This code sends image_id. Confirm with the first free tier call.
 */
export class SerpApiLens implements NamingProvider {
  readonly id = "serpapi-lens";
  readonly dataSource = "real" as const;
  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async matchImage(image: Uint8Array, mime: string): Promise<NameMatch[]> {
    if (image.byteLength > 500 * 1024) throw new VendorError("serpapi", "image over 500 KB", 413);
    const form = new FormData();
    form.append("image", new Blob([image as BlobPart], { type: mime }), "scan");
    form.append("api_key", this.apiKey);
    const up = await this.fetchImpl("https://serpapi.com/image", { method: "POST", body: form, signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS) }).catch(timeoutError);
    if (!up.ok) throw new VendorError("serpapi", `image upload failed (${up.status})`, up.status);
    const upJson = ((await up.json().catch(() => ({}))) ?? {}) as { image_id?: string; error?: string };
    if (!upJson.image_id) throw new VendorError("serpapi", upJson.error ?? "no image_id returned");

    const params = new URLSearchParams({
      engine: "google_lens",
      type: "visual_matches",
      image_id: upJson.image_id,
      api_key: this.apiKey,
    });
    const res = await this.fetchImpl(`https://serpapi.com/search?${params}`, { signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS) }).catch(timeoutError);
    if (!res.ok) throw new VendorError("serpapi", `lens search failed (${res.status})`, res.status);
    return parseLensMatches(await res.json().catch(() => null));
  }
}

function timeoutError(e: unknown): never {
  throw new VendorError("serpapi", e instanceof Error && e.name === "TimeoutError" ? "timed out" : "unreachable", 504);
}

/** Pure parser so tests can feed it saved vendor shaped answers. Asking for visual matches that are not a list is a vendor fault. */
export function parseLensMatches(json: unknown): NameMatch[] {
  const o = json as { visual_matches?: unknown; error?: unknown } | null;
  if (!o || typeof o !== "object") throw new VendorError("serpapi", "the answer was not readable", 502);
  if (typeof o.error === "string") throw new VendorError("serpapi", o.error);
  if (o.visual_matches === undefined) return [];
  if (!Array.isArray(o.visual_matches)) throw new VendorError("serpapi", "visual matches were not a list", 502);
  const out: NameMatch[] = [];
  for (const m of o.visual_matches as Record<string, unknown>[]) {
    if (!m || typeof m["title"] !== "string" || !m["title"].trim()) continue;
    const price = m["price"] as { value?: unknown } | undefined;
    out.push({
      title: m["title"].trim(),
      link: typeof m["link"] === "string" ? m["link"] : undefined,
      source: typeof m["source"] === "string" ? m["source"] : undefined,
      price: typeof price?.value === "string" ? price.value : undefined,
    });
  }
  return out;
}
