import { computeStats, computeVerdict, type SoldRow, type SoldStats, type VerdictSettings } from "@rs/core";

export type ConditionFilter = "any" | "new" | "used";

const isNew = (r: SoldRow) => /\bnew\b|sealed|unopened/i.test(r.condition ?? "");

/** Sales whose condition the vendor did not state. They stay unknown: they count as neither new nor used. */
export const unknownCondition = (r: SoldRow) => !r.condition || !r.condition.trim();

export function filterRows(rows: SoldRow[], condition: ConditionFilter): SoldRow[] {
  if (condition === "any") return rows;
  return rows.filter((r) => !unknownCondition(r) && (condition === "new" ? isNew(r) : !isNew(r)));
}

export interface AnswerInput {
  /** Stats the server computed from every row it used. The single source of truth when no filter is on. */
  serverStats: SoldStats;
  rows: SoldRow[];
  condition: ConditionFilter;
  tagPrice: number | null;
  settings: VerdictSettings;
}

export interface AnswerView {
  stats: SoldStats;
  /** Below the threshold: show the rows only, never a median figure. */
  thin: boolean;
  empty: boolean;
  showMedian: boolean;
  verdict: ReturnType<typeof computeVerdict> | null;
  shownRows: SoldRow[];
  unknownCount: number;
}

export function buildAnswer(i: AnswerInput): AnswerView {
  const shownRows = filterRows(i.rows, i.condition);
  // With no filter, the server's numbers are used as they are. Nothing is recomputed on the phone, so the answer,
  // the history and the saved scan can never disagree.
  const stats = i.condition === "any" ? i.serverStats : computeStats(shownRows);
  const thin = stats.count < i.settings.minSales;
  const verdict = i.tagPrice !== null && Number.isFinite(i.tagPrice) ? computeVerdict(stats, i.tagPrice, i.settings) : null;
  return {
    stats,
    thin,
    empty: stats.count === 0,
    showMedian: !thin,
    verdict,
    shownRows,
    unknownCount: i.rows.filter(unknownCondition).length,
  };
}

/** Only web addresses are opened from evidence rows. */
export const safeLink = (u: string | undefined): string | null => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : null);

export function fetchedText(fetchedAt: string | null | undefined, now = new Date()): string | null {
  if (!fetchedAt) return null;
  const t = Date.parse(fetchedAt);
  if (Number.isNaN(t)) return null;
  const mins = Math.max(0, Math.round((now.getTime() - t) / 60000));
  if (mins < 2) return "Sold prices fetched just now.";
  if (mins < 120) return `Sold prices fetched ${mins} minutes ago.`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `Sold prices fetched ${hrs} hours ago.`;
  return `Sold prices fetched ${Math.round(hrs / 24)} days ago.`;
}
