import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { computeStats, type SoldRow, type SoldStats } from "@rs/core";

export interface Account {
  id: string;
  /** Apple subject for an account created through Sign in with Apple. Absent on Google accounts. */
  appleSub?: string;
  /** Google subject for an account created through Sign in with Google. Absent on Apple accounts. The two are never merged. */
  googleSub?: string;
  createdAt: string;
  /** Lifetime free scans used. */
  freeUsed: number;
  /** Active subscription, or null. */
  subscription: { productId: string; expiresAt: string } | null;
  /** Scans used inside the current monthly allowance window. */
  monthUsed: number;
  /** Start of the current allowance window, ISO. */
  monthStart: string | null;
  /** Bought scans left. */
  packBalance: number;
  /** Store transaction ids already applied (Apple transaction ids, Google Play order ids). */
  seenTransactions: string[];
  /** Bumped on every save. Lets two requests at the same moment be told apart so neither overwrites the other. */
  rev?: number;
  /** Sessions issued before this time (ms since epoch) no longer work. Set by sign out everywhere and account deletion. */
  sessionsValidAfter?: number;
}

export interface ScanRecord {
  id: string;
  accountId: string;
  createdAt: string;
  kind: "photo" | "barcode" | "text";
  code?: string;
  candidates: string[];
  confirmedWords?: string;
  stats?: SoldStats;
  listings?: SoldRow[];
  lookbackDays?: number;
  tagPrice?: number;
  call?: string;
  dataSource: "real" | "mock";
  priceCalls: number;
  /** Where the scan was charged from. Null once refunded. */
  spentFrom: "free" | "allowance" | "pack" | null;
  /** Why the scan was refunded, when it was. Shown nowhere but kept for support. */
  refundReason?: string;
  /** Plain note about the numbers, for example that the look back was kept short. */
  note?: string;
  /** True when the vendor returned as many sales as it ever returns, so more may exist. */
  possiblyMore?: boolean;
  /** When the sold rows were fetched from the vendor. */
  fetchedAt?: string;
}

// Validate persisted data before using it for rendering, charging or exporting.
const money = z.number().finite().nonnegative();
const storedScan = z.object({
  id: z.string().min(1).max(200), accountId: z.string().min(1),
  createdAt: z.string().refine(v => Date.parse(v) >= 0),
  kind: z.enum(["photo", "barcode", "text"]), candidates: z.array(z.string()),
  confirmedWords: z.string().optional(), dataSource: z.enum(["mock", "real"]),
  priceCalls: z.number().int().nonnegative(), spentFrom: z.enum(["free", "allowance", "pack"]).nullable(),
  tagPrice: money.max(100000).optional(), call: z.enum(["buy", "close_call", "pass", "not_enough_sales"]).optional(),
  listings: z.array(z.object({
    title: z.string(), price: money.positive(), soldDate: z.string(), shipping: money.optional(),
    condition: z.string().optional(), url: z.string().optional(),
  })).optional(),
  stats: z.object({
    count: z.number().int().nonnegative(), median: money.nullable(), low: money.nullable(),
    high: money.nullable(), mostRecentSale: z.string().nullable(), wideSpread: z.boolean(),
  }).optional(),
  lookbackDays: z.number().int().positive().optional(), note: z.string().optional(),
  possiblyMore: z.boolean().optional(), fetchedAt: z.string().optional(),
});

export function readableScan(value: unknown, id: string): value is ScanRecord {
  const parsed = storedScan.safeParse(value);
  if (!parsed.success || parsed.data.id !== id) return false;
  const { stats, listings } = parsed.data;
  if (!stats || !listings) return !stats && !listings;
  const expected = computeStats(listings);
  return (Object.keys(expected) as (keyof SoldStats)[]).every(k => expected[k] === stats[k]);
}

export function compareIds(a: string, b: string) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/**
 * Where a scan page stopped, as values rather than a position: the created time in milliseconds and the scan id of
 * the last index entry examined. Newest first means time descending, then id descending, which is the order Redis
 * gives a sorted set in reverse. Because the cursor carries values, deleting the cursor scan, or inserting or
 * deleting any other scan, cannot shift the next page into a duplicate or a skip the way a rank or offset can.
 */
export interface ScanCursor {
  createdAtMs: number;
  id: string;
}

/** One page of index entries. missing counts index entries whose scan record could not be read, so callers never claim completeness they did not get. */
export interface ScanPage {
  scans: ScanRecord[];
  /** Cursor of the last index entry examined, or null when no entry was examined. */
  nextCursor: ScanCursor | null;
  missing: number;
  /** True when at least one more index entry exists after the entries examined here. */
  hasMore: boolean;
}

// Legacy array callers cannot distinguish a short page from the end of history.
export function completeScans(page: ScanPage): ScanRecord[] {
  if (page.missing) throw new Error("Incomplete scan page");
  return page.scans;
}

export function encodeScanCursor(c: ScanCursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

/** Decode canonical values. The route verifies account ownership separately. */
export function decodeScanCursor(raw: string): ScanCursor | undefined {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(raw)) return undefined;
    const o = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { createdAtMs?: unknown; id?: unknown };
    if (!o || typeof o !== "object") return undefined;
    if (typeof o.createdAtMs !== "number" || !Number.isSafeInteger(o.createdAtMs) || o.createdAtMs < 0) return undefined;
    if (typeof o.id !== "string" || !o.id || o.id.length > 200) return undefined;
    const cursor = { createdAtMs: o.createdAtMs, id: o.id };
    return encodeScanCursor(cursor) === raw ? cursor : undefined;
  } catch {
    return undefined;
  }
}

/** True when an entry sorts strictly after the cursor in newest first order. No cursor means every entry. */
export function afterScanCursor(createdAtMs: number, id: string, cursor?: ScanCursor): boolean {
  return !cursor || createdAtMs < cursor.createdAtMs || (createdAtMs === cursor.createdAtMs && compareIds(id, cursor.id) < 0);
}

export interface CacheEntry {
  rows: SoldRow[];
  fetchedAt: number;
  vendor: string;
}

/** A store may answer at once (in memory) or later (hosted). Callers always await. */
export type MaybePromise<T> = T | Promise<T>;

export interface Store {
  getAccount(id: string): MaybePromise<Account | undefined>;
  getAccountByApple(sub: string): MaybePromise<Account | undefined>;
  getAccountByGoogle(sub: string): MaybePromise<Account | undefined>;
  putAccount(a: Account): MaybePromise<void>;
  /** Saves only if the stored revision still equals a.rev (or both are new). Returns false when another request got there first. */
  putAccountIfRev(a: Account): MaybePromise<boolean>;
  /** Removes the account, its sign in keys and every scan. Purchase ledger entries stay, with no personal data. */
  deleteAccount(id: string): MaybePromise<void>;
  /** Keeps one feedback note. No account is attached unless the shopper was signed in. */
  putFeedback(f: { id: string; at: string; text: string; contact?: string; context?: string; accountId?: string }): MaybePromise<void>;
  /** Records that a store transaction belongs to an account. Returns the owner, which is the caller only when it was free or already theirs. */
  claimTransaction(transactionId: string, accountId: string): MaybePromise<string>;
  getScan(id: string): MaybePromise<ScanRecord | undefined>;
  putScan(s: ScanRecord): MaybePromise<void>;
  deleteScan(id: string): MaybePromise<void>;
  listScans(accountId: string, limit: number, before?: string): MaybePromise<ScanRecord[]>;
  /** Newest first, ordered by created time then id, resuming strictly after the scan with id afterId. Ties on the same millisecond lose nothing. Throws when afterId names no readable scan, rather than pretending the list ended. */
  listScansAfter(accountId: string, afterId: string | undefined, limit: number): MaybePromise<ScanRecord[]>;
  /** Up to limit index entries strictly after a value cursor, with unreadable records counted instead of silently dropped. */
  scanPage(accountId: string, cursor: ScanCursor | undefined, limit: number): MaybePromise<ScanPage>;
  getCache(key: string): MaybePromise<CacheEntry | undefined>;
  putCache(key: string, e: CacheEntry): MaybePromise<void>;
  /** Counts one hit on a named counter that forgets itself after windowSeconds. Returns the count so far in the window. Holds no user data. */
  hit(key: string, windowSeconds: number, nowMs: number): MaybePromise<number>;
  /** A bounded round trip that proves the store answers reads and writes. Writes one named key that expires. Never throws. */
  ping?(): Promise<boolean>;
}

interface Snapshot {
  accounts: Account[];
  scans: ScanRecord[];
  cache: Record<string, CacheEntry>;
}

/** In memory store with optional JSON file persistence. A real database can replace it behind the same interface. */
export class FileStore implements Store {
  private accounts = new Map<string, Account>();
  private scans = new Map<string, ScanRecord>();
  private cache = new Map<string, CacheEntry>();
  private tx = new Map<string, string>();
  feedback: { id: string; at: string; text: string; contact?: string; context?: string; accountId?: string }[] = [];

  constructor(private path?: string) {
    if (path && existsSync(path)) {
      const snap = JSON.parse(readFileSync(path, "utf8")) as Snapshot;
      snap.accounts.forEach((a) => this.accounts.set(a.id, a));
      snap.scans.forEach((s) => {
        // Refuse ambiguous snapshots before a later save can overwrite records.
        if (!s || typeof s.id !== "string" || !s.id || s.id.length > 200 || this.scans.has(s.id)
          || typeof s.accountId !== "string" || !s.accountId) throw new Error("Invalid scan index in snapshot");
        this.scans.set(s.id, s);
      });
      Object.entries(snap.cache ?? {}).forEach(([k, v]) => this.cache.set(k, v));
    }
  }

  private save(): void {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const snap: Snapshot = {
      accounts: [...this.accounts.values()],
      scans: [...this.scans.values()],
      cache: Object.fromEntries(this.cache),
    };
    writeFileSync(this.path, JSON.stringify(snap));
  }

  getAccount(id: string) {
    const a = this.accounts.get(id);
    return a ? structuredClone(a) : undefined;
  }
  getAccountByApple(sub: string) {
    const a = [...this.accounts.values()].find((x) => x.appleSub === sub);
    return a ? structuredClone(a) : undefined;
  }
  getAccountByGoogle(sub: string) {
    const a = [...this.accounts.values()].find((x) => x.googleSub === sub);
    return a ? structuredClone(a) : undefined;
  }
  putAccount(a: Account) {
    this.accounts.set(a.id, structuredClone(a));
    this.save();
  }
  putAccountIfRev(a: Account) {
    const cur = this.accounts.get(a.id);
    if ((cur?.rev ?? 0) !== (a.rev ?? 0)) return false;
    this.accounts.set(a.id, { ...a, rev: (a.rev ?? 0) + 1 });
    a.rev = (a.rev ?? 0) + 1;
    this.save();
    return true;
  }
  deleteAccount(id: string) {
    this.accounts.delete(id);
    for (const [k, s] of this.scans) if (s.accountId === id) this.scans.delete(k);
    this.save();
  }
  putFeedback(f: { id: string; at: string; text: string; contact?: string; context?: string; accountId?: string }) {
    this.feedback.push(f);
  }
  private counters = new Map<string, { n: number; until: number }>();
  hit(key: string, windowSeconds: number, nowMs: number) {
    const c = this.counters.get(key);
    if (!c || c.until <= nowMs) {
      this.counters.set(key, { n: 1, until: nowMs + windowSeconds * 1000 });
      return 1;
    }
    c.n += 1;
    return c.n;
  }
  claimTransaction(transactionId: string, accountId: string) {
    const owner = this.tx.get(transactionId);
    if (owner) return owner;
    this.tx.set(transactionId, accountId);
    return accountId;
  }
  getScan(id: string) {
    const scan = this.scans.get(id);
    return readableScan(scan, id) ? scan : undefined;
  }
  putScan(s: ScanRecord) {
    this.scans.set(s.id, s);
    this.save();
  }
  deleteScan(id: string) {
    this.scans.delete(id);
    this.save();
  }
  scanPage(accountId: string, cursor: ScanCursor | undefined, limit: number): ScanPage {
    const all = [...this.scans.values()]
      .filter((s) => s.accountId === accountId && afterScanCursor(Date.parse(s.createdAt) || 0, s.id, cursor))
      .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || compareIds(b.id, a.id));
    const page = all.slice(0, Math.max(1, limit));
    const last = page[page.length - 1];
    const scans = page.filter(s => readableScan(s, s.id));
    return { scans, nextCursor: last ? { createdAtMs: Date.parse(last.createdAt) || 0, id: last.id } : null, missing: page.length - scans.length, hasMore: all.length > page.length };
  }
  listScans(accountId: string, limit: number, before?: string) {
    // A legacy before time is a cursor at the very end of that millisecond, so it stays strictly earlier.
    return completeScans(this.scanPage(accountId, before ? { createdAtMs: Date.parse(before) || 0, id: "" } : undefined, limit));
  }
  listScansAfter(accountId: string, afterId: string | undefined, limit: number) {
    if (afterId === undefined) return completeScans(this.scanPage(accountId, undefined, limit));
    const at = this.getScan(afterId);
    if (!at || at.accountId !== accountId) throw new Error("Scan cursor not found.");
    return completeScans(this.scanPage(accountId, { createdAtMs: Date.parse(at.createdAt) || 0, id: at.id }, limit));
  }
  getCache(key: string) {
    return this.cache.get(key);
  }
  putCache(key: string, e: CacheEntry) {
    this.cache.set(key, e);
    this.save();
  }
}
