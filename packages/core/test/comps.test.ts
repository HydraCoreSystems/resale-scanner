import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cleanRows } from "../src";

// The titles in this file were written by hand in the style of sold listing titles and labeled by hand.
// They are NOT scraped marketplace data. See docs/build-reports for what this does and does not prove.
const set = JSON.parse(readFileSync(new URL("./fixtures/labeled-comps.json", import.meta.url), "utf8")) as {
  query: string;
  rows: { title: string; keep: boolean }[];
}[];

describe("labeled comp set", () => {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const misses: string[] = [];
  for (const g of set) {
    const rows = g.rows.map((r, i) => ({ title: r.title, price: 50 + i, soldDate: "2026-11-01", url: `u${g.query}${i}` }));
    const out = cleanRows(rows, { query: g.query });
    const kept = new Set(out.rows.map((r) => r.title));
    for (const r of g.rows) {
      const k = kept.has(r.title);
      if (k && r.keep) tp++;
      else if (k && !r.keep) { fp++; misses.push(`wrongly kept: ${r.title}`); }
      else if (!k && r.keep) { fn++; misses.push(`wrongly dropped: ${r.title}`); }
      else tn++;
    }
  }
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  it("reports and holds precision and recall", () => {
    console.log(`COMP SET: ${tp + fp + fn + tn} labeled titles, tp ${tp}, fp ${fp}, fn ${fn}, tn ${tn}, precision ${precision.toFixed(3)}, recall ${recall.toFixed(3)}`, misses);
    expect(precision).toBeGreaterThanOrEqual(0.95);
    expect(recall).toBeGreaterThanOrEqual(0.9);
  });
});
