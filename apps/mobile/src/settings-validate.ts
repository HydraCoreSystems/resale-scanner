import type { VerdictSettings } from "@rs/core";

export interface SettingRule {
  key: keyof VerdictSettings;
  min: number;
  max: number;
  /** Shown under the field so the accepted range is never a surprise. */
  range: string;
}

export const RULES: SettingRule[] = [
  { key: "feePercent", min: 0, max: 40, range: "Between 0 and 40 percent." },
  { key: "shipping", min: 0, max: 500, range: "Between $0 and $500." },
  { key: "buyerShipping", min: 0, max: 500, range: "Between $0 and $500. Use 0 if you offer free shipping." },
  { key: "otherCosts", min: 0, max: 500, range: "Between $0 and $500 per sale." },
  { key: "minProfit", min: 0, max: 10000, range: "Between $0 and $10,000." },
  { key: "minReturnPercent", min: 0, max: 1000, range: "Between 0 and 1000 percent." },
];

export type ParseResult = { ok: true; value: number } | { ok: false; message: string };

/**
 * An empty or unreadable field is never read as zero. The caller keeps the old value and shows the message.
 */
export function parseSetting(text: string, rule: SettingRule): ParseResult {
  const t = text.trim().replace(/[$%,\s]/g, "");
  if (t === "") return { ok: false, message: `Enter a number. ${rule.range}` };
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return { ok: false, message: `That is not a number. ${rule.range}` };
  const n = Number(t);
  if (!Number.isFinite(n) || n < rule.min || n > rule.max) return { ok: false, message: `Out of range. ${rule.range}` };
  return { ok: true, value: n };
}

/** Settings read back from storage are checked too, so a bad saved value falls back to the starting one. */
export function sanitizeSettings(saved: Partial<VerdictSettings>, defaults: VerdictSettings): VerdictSettings {
  const out = { ...defaults, ...saved };
  for (const r of RULES) {
    const v = out[r.key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < r.min || v > r.max) (out as Record<string, unknown>)[r.key] = defaults[r.key];
  }
  return out;
}
