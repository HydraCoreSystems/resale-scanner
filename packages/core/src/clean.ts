import type { SoldRow } from "./types";

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "for", "with", "in", "on", "by", "to", "new", "used", "vintage", "rare", "lot",
]);

/** Words in a sold title that mean the sale was a part, an add on, broken, or unproven. */
const PARTS_PATTERNS: RegExp[] = [
  /\bfor parts\b/i,
  /\bparts only\b/i,
  /\bnot working\b/i,
  /\buntested\b/i,
  /\bsalvage\b/i,
  /\bfor repair\b/i,
  /\b(broken|cracked|damaged|dead)\b/i,
  /\bas[- ]is\b.*\b(broken|dead)\b/i,
  /\b(case|box|manual|cable|charger|cord|remote|lid|cover|stand|strap|battery|bag|sleeve|insert|disc|disk|cartridge) only\b/i,
  /\bempty (box|case)\b/i,
  /\breplacement\b/i,
  /\b(sticker|decal|label)s? only\b/i,
];

/** A sale of several things at once, or a bundle. Dropped unless the shopper's own words asked for it. */
const LOT_PATTERNS: RegExp[] = [
  /\b(job lot|wholesale|bulk|bundle|assorted|mixed lot)\b/i,
  /\blot\b/i,
  /\b(set|pack|pair|lot|bundle|case) of \d+\b/i,
  /\b\d+\s?(pcs|pc|pieces|piece|pack|ct|count)\b/i,
  /\b[2-9]\s?x\b/i,
  /\bqty\.?\s?[2-9]\b/i,
  /\b(two|three|four|five|six|twin)\s+(pack|set|pair)\b/i,
];

/** Things that are sold for an item rather than the item. Dropped when worded as "for", "fits", "compatible" and so on. */
const ACCESSORY_TERMS = new Set([
  "case", "cover", "charger", "cable", "cord", "strap", "band", "stand", "mount", "holder", "skin", "protector", "adapter",
  "dock", "sleeve", "pouch", "remote", "manual", "filter", "cartridge", "battery", "earpads", "eartips", "cushion", "stylus",
  "tempered", "glass", "pad", "pads", "earpad", "tip", "tips", "lens",
]);
const ACCESSORY_CUE = /\b(for|fits|fit|compatible|compatibility|replacement|only|without|w\/o)\b/i;

/** Words that name a different version of the same product line. A title carrying one the query lacks is another product. */
const VARIANT_WORDS = new Set(["pro", "max", "plus", "mini", "lite", "ultra", "xl", "air", "slim", "oled", "ii", "iii"]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

/** Letters and digits only, so "WH-1000XM4", "WH1000XM4" and "WH 1000 XM4" all read the same. */
export function compact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function keyTokens(query: string): string[] {
  return tokenize(query).filter((t) => !STOPWORDS.has(t));
}

function hasDigit(t: string): boolean {
  return /\d/.test(t);
}

/**
 * True when a model token appears in a title, whether the title joins or splits it. A token that starts with a digit
 * must not sit inside a longer digit run ("1000" is not in "11000"), and one that ends with a digit must not be
 * followed by more digits ("xm4" is not in "xm45").
 */
export function modelAppears(compactTitle: string, token: string, titleTokens?: Set<string>): boolean {
  const tok = compact(token);
  if (!tok) return true;
  if (titleTokens?.has(token)) return true;
  // A bare number must stand alone as its own word. Joined and split forms only count for letter and digit model codes.
  if (!/[a-z]/.test(tok)) return false;
  let from = 0;
  for (;;) {
    const at = compactTitle.indexOf(tok, from);
    if (at === -1) return false;
    const before = compactTitle[at - 1];
    const after = compactTitle[at + tok.length];
    const startsDigit = /\d/.test(tok[0] as string);
    const endsDigit = /\d/.test(tok[tok.length - 1] as string);
    const badBefore = startsDigit && before !== undefined && /\d/.test(before);
    const badAfter = endsDigit && after !== undefined && /\d/.test(after);
    if (!badBefore && !badAfter) return true;
    from = at + 1;
  }
}

export interface QueryCheck {
  ok: boolean;
  /** Model like tokens found in the words. */
  model: string[];
  /** Plain words that can carry the brand or product name. */
  plain: string[];
}

/** The comp cleaner needs a brand or product word and a model number. Without both, a sale cannot be matched to the item. */
export function assessQuery(words: string): QueryCheck {
  const toks = keyTokens(words);
  const model = toks.filter((t) => hasDigit(t) && t.length >= 2);
  const plain = toks.filter((t) => !hasDigit(t) && t.length >= 3);
  return { ok: model.length > 0 && plain.length > 0, model, plain };
}

export interface CleanOptions {
  /** The confirmed words the shopper approved. */
  query: string;
  /** True when the scan was a whole item. Parts and accessory rows are dropped. */
  wholeItem?: boolean;
  /** Share of plain words that must appear in a sold title. Default 0.6. */
  minWordMatch?: number;
}

export interface CleanResult {
  rows: SoldRow[];
  dropped: { row: SoldRow; reason: string }[];
}

/**
 * Drops rows that plainly name another product. Rules:
 * 1. Bad price or missing date field is dropped.
 * 2. Every model like token (any token with a digit) in the query must appear in the title.
 * 3. At least minWordMatch of the plain words must appear in the title.
 * 4. When wholeItem, parts and accessory phrasing is dropped unless the query asked for it.
 * 5. Exact duplicate url or title+price+date is dropped.
 */
export function cleanRows(rows: SoldRow[], opts: CleanOptions): CleanResult {
  const minMatch = opts.minWordMatch ?? 0.6;
  const wholeItem = opts.wholeItem ?? true;
  const qTokens = keyTokens(opts.query);
  const qSet = new Set(qTokens);
  const modelTokens = qTokens.filter(hasDigit);
  const plainTokens = qTokens.filter((t) => !hasDigit(t));
  const queryText = opts.query.toLowerCase();

  const kept: SoldRow[] = [];
  const dropped: { row: SoldRow; reason: string }[] = [];
  const seen = new Set<string>();
  const queryAsked = (m: RegExpMatchArray | null) => !!m && queryText.includes(m[0].toLowerCase());

  for (const row of rows) {
    if (!Number.isFinite(row.price) || row.price <= 0) {
      dropped.push({ row, reason: "bad price" });
      continue;
    }
    const titleTokens = new Set(tokenize(row.title));
    const compactTitle = compact(row.title);

    const missingModel = modelTokens.find((t) => !modelAppears(compactTitle, t, titleTokens));
    if (missingModel) {
      dropped.push({ row, reason: `missing model ${missingModel}` });
      continue;
    }

    if (plainTokens.length > 0) {
      const hits = plainTokens.filter((t) => titleTokens.has(t) || compactTitle.includes(t)).length;
      if (hits / plainTokens.length < minMatch) {
        dropped.push({ row, reason: "title does not match the item words" });
        continue;
      }
    }

    const variant = [...titleTokens].find((t) => VARIANT_WORDS.has(t) && !qSet.has(t));
    if (variant) {
      dropped.push({ row, reason: `another version (${variant})` });
      continue;
    }

    if (wholeItem) {
      const lot = LOT_PATTERNS.find((p) => p.test(row.title) && !queryAsked(row.title.match(p)));
      if (lot) {
        dropped.push({ row, reason: "lot, bundle or more than one item" });
        continue;
      }
      const pattern = PARTS_PATTERNS.find((p) => p.test(row.title) && !queryAsked(row.title.match(p)));
      if (pattern) {
        dropped.push({ row, reason: "parts, broken or untested" });
        continue;
      }
      const acc = [...titleTokens].find((t) => ACCESSORY_TERMS.has(t) && !qSet.has(t));
      const forAt = row.title.toLowerCase().search(/\b(for(?! sale)|fits|compatible with)\b/);
      const firstQuery = plainTokens.map((t) => row.title.toLowerCase().indexOf(t)).filter((i) => i >= 0);
      const forBeforeItem = forAt >= 0 && firstQuery.length > 0 && forAt < Math.min(...firstQuery);
      if (forBeforeItem || (acc && ACCESSORY_CUE.test(row.title))) {
        dropped.push({ row, reason: `accessory (${acc ?? "made for the item"})` });
        continue;
      }
    }

    const key = row.url ?? `${row.title.toLowerCase()}|${row.price}|${row.soldDate}`;
    if (seen.has(key)) {
      dropped.push({ row, reason: "duplicate" });
      continue;
    }
    seen.add(key);
    kept.push(row);
  }
  return { rows: kept, dropped };
}
