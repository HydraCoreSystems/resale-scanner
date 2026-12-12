import { FileStore, completeScans, readableScan, afterScanCursor, type Account, type CacheEntry, type ScanCursor, type ScanPage, type ScanRecord, type Store } from "./store";

/** Variable names are the Upstash ones. The Vercel KV names are accepted too, since the Vercel marketplace sets those. */
export interface DurableEnv {
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  KV_REST_API_URL?: string;
  KV_REST_API_TOKEN?: string;
}

type Command = (string | number)[];
type Fetch = typeof fetch;

/** Minimal Upstash REST client. One command per call, or several in one round trip with pipeline(). */
export class UpstashRest {
  constructor(
    private url: string,
    private token: string,
    private doFetch: Fetch = fetch,
  ) {}

  private async post(path: string, body: unknown): Promise<unknown> {
    const res = await this.doFetch(this.url.replace(/\/+$/, "") + path, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Durable store answered ${res.status}`);
    return res.json();
  }

  async cmd<T = unknown>(command: Command): Promise<T> {
    const out = (await this.post("", command)) as { result?: T; error?: string };
    if (out.error) throw new Error(`Durable store error: ${out.error}`);
    return out.result as T;
  }

  async pipeline(commands: Command[]): Promise<unknown[]> {
    const out = (await this.post("/pipeline", commands)) as { result?: unknown; error?: string }[];
    return out.map((o) => {
      if (o.error) throw new Error(`Durable store error: ${o.error}`);
      return o.result;
    });
  }
}

const CACHE_TTL_SECONDS = 3 * 24 * 3600;

/**
 * Store on a hosted Redis reached over REST, so it survives cold starts and works from serverless functions
 * with no connection pool. Keys:
 *   rs:acct:<id>            account JSON
 *   rs:apple:<sub>          account id for an Apple subject
 *   rs:google:<sub>         account id for a Google subject (its own key prefix, so it can never collide with an Apple key)
 *   rs:scan:<id>            scan JSON
 *   rs:scans:<accountId>    sorted set of scan ids scored by created time
 *   rs:cache:<key>          sold row cache JSON, expires on its own
 *   rs:tx:<transactionId>   account id that owns a store transaction, set once (global ledger)
 * Account changes that move balances go through putAccountIfRev, a compare and set on the account revision done
 * inside Redis, so two requests at the same instant cannot overwrite each other.
 */
export class DurableStore implements Store {
  constructor(private r: UpstashRest) {}

  private async getJson<T>(key: string): Promise<T | undefined> {
    const raw = await this.r.cmd<string | null>(["GET", key]);
    return raw ? (JSON.parse(raw) as T) : undefined;
  }

  getAccount(id: string) {
    return this.getJson<Account>(`rs:acct:${id}`);
  }
  async getAccountByApple(sub: string) {
    const id = await this.r.cmd<string | null>(["GET", `rs:apple:${sub}`]);
    return id ? this.getAccount(id) : undefined;
  }
  async getAccountByGoogle(sub: string) {
    const id = await this.r.cmd<string | null>(["GET", `rs:google:${sub}`]);
    return id ? this.getAccount(id) : undefined;
  }
  async putAccount(a: Account) {
    const cmds: Command[] = [["SET", `rs:acct:${a.id}`, JSON.stringify(a)]];
    if (a.appleSub) cmds.push(["SET", `rs:apple:${a.appleSub}`, a.id]);
    if (a.googleSub) cmds.push(["SET", `rs:google:${a.googleSub}`, a.id]);
    await this.r.pipeline(cmds);
  }
  /** Compare and set on the revision, done inside Redis in one step so parallel requests cannot both win. */
  async putAccountIfRev(a: Account) {
    const expected = a.rev ?? 0;
    const next: Account = { ...a, rev: expected + 1 };
    const script =
      "local cur = redis.call('GET', KEYS[1]); local have = 0; if cur then local o = cjson.decode(cur); have = tonumber(o.rev) or 0 end; if have ~= tonumber(ARGV[1]) then return 0 end; redis.call('SET', KEYS[1], ARGV[2]); if ARGV[3] ~= '' then redis.call('SET', KEYS[2], ARGV[4]) end; if ARGV[5] ~= '' then redis.call('SET', KEYS[3], ARGV[4]) end; return 1";
    const ok = await this.r.cmd<number>([
      "EVAL",
      script,
      3,
      `rs:acct:${a.id}`,
      `rs:apple:${a.appleSub ?? "none"}`,
      `rs:google:${a.googleSub ?? "none"}`,
      expected,
      JSON.stringify(next),
      a.appleSub ?? "",
      a.id,
      a.googleSub ?? "",
    ]);
    if (ok === 1) a.rev = next.rev;
    return ok === 1;
  }
  async deleteAccount(id: string) {
    const a = await this.getAccount(id);
    const ids = await this.r.cmd<string[]>(["ZRANGE", `rs:scans:${id}`, 0, -1]);
    const cmds: Command[] = [["DEL", `rs:acct:${id}`], ["DEL", `rs:scans:${id}`]];
    if (a?.appleSub) cmds.push(["DEL", `rs:apple:${a.appleSub}`]);
    if (a?.googleSub) cmds.push(["DEL", `rs:google:${a.googleSub}`]);
    // A corrupt index must never authorize deleting another account's record.
    for (let start = 0; start < ids.length; start += 100) {
      const keys = ids.slice(start, start + 100).map(i => `rs:scan:${i}`);
      const records = await this.r.cmd<(string | null)[]>(["MGET", ...keys]);
      if (records.length !== keys.length) throw new Error("Incomplete scan lookup");
      records.forEach((raw, i) => {
        if (raw === null) return;
        const record = JSON.parse(raw);
        if (record?.accountId !== id || record.id !== ids[start + i]) throw new Error("Scan ownership mismatch");
        cmds.push(["DEL", keys[i]!]);
      });
    }
    await this.r.pipeline(cmds);
  }
  async putFeedback(f: { id: string; at: string; text: string; contact?: string; context?: string; accountId?: string }) {
    await this.r.cmd(["SET", `rs:fb:${f.id}`, JSON.stringify(f), "EX", 60 * 60 * 24 * 180]);
  }
  async hit(key: string, windowSeconds: number) {
    const k = `rs:rl:${key}`;
    const n = Number(await this.r.cmd<number>(["INCR", k]));
    if (n === 1) await this.r.cmd(["EXPIRE", k, windowSeconds]);
    return n;
  }
  /** One write and one read of a single named key that expires, in one round trip. True only when both succeed. */
  async ping() {
    try {
      const out = await this.r.pipeline([["SET", "rs:health", "1", "EX", 120], ["GET", "rs:health"]]);
      return out[0] === "OK" && String(out[1]) === "1";
    } catch {
      return false;
    }
  }
  async claimTransaction(transactionId: string, accountId: string) {
    const set = await this.r.cmd<string | null>(["SET", `rs:tx:${transactionId}`, accountId, "NX"]);
    if (set === "OK") return accountId;
    const owner = await this.r.cmd<string | null>(["GET", `rs:tx:${transactionId}`]);
    return owner ?? accountId;
  }
  async getScan(id: string) {
    const scan = await this.getJson<unknown>(`rs:scan:${id}`);
    return readableScan(scan, id) ? scan : undefined;
  }
  async putScan(s: ScanRecord) {
    await this.r.pipeline([
      ["SET", `rs:scan:${s.id}`, JSON.stringify(s)],
      ["ZADD", `rs:scans:${s.accountId}`, Date.parse(s.createdAt) || 0, s.id],
    ]);
  }
  async deleteScan(id: string) {
    const s = await this.getScan(id);
    const cmds: Command[] = [["DEL", `rs:scan:${id}`]];
    if (s) cmds.push(["ZREM", `rs:scans:${s.accountId}`, id]);
    await this.r.pipeline(cmds);
  }
  async scanPage(accountId: string, cursor: ScanCursor | undefined, limit: number): Promise<ScanPage> {
    const key = `rs:scans:${accountId}`;
    const want = Math.max(1, limit);
    // Value cursor, never a rank. Entries at the cursor millisecond are read whole and filtered by id, entries
    // before it come from a score range, and one extra entry proves whether more exist. Inserting or deleting
    // other scans between pages therefore cannot duplicate or skip a row, and a deleted cursor scan still works
    // because nothing looks it up. This is not a snapshot: a scan deleted before its page is read is simply gone.
    const pairs = (raw: string[]): { id: string; ms: number }[] => {
      const out: { id: string; ms: number }[] = [];
      if (!Array.isArray(raw) || raw.length % 2) throw new Error("Incomplete scan index");
      for (let i = 0; i < raw.length; i += 2) {
        const id = raw[i];
        const score = raw[i + 1];
        const ms = Number(score);
        if (typeof id !== "string" || !id || id.length > 200 || score == null || score === "" || !Number.isSafeInteger(ms) || ms < 0)
          throw new Error("Invalid scan index");
        out.push({ id, ms });
      }
      return out;
    };
    let entries: { id: string; ms: number }[];
    if (!cursor) {
      entries = pairs(await this.r.cmd<string[]>(["ZREVRANGEBYSCORE", key, "+inf", "-inf", "WITHSCORES", "LIMIT", 0, want + 1]));
    } else {
      const same = pairs(await this.r.cmd<string[]>(["ZREVRANGEBYSCORE", key, cursor.createdAtMs, cursor.createdAtMs, "WITHSCORES"])).filter((e) => afterScanCursor(e.ms, e.id, cursor));
      const older = same.length > want ? [] : pairs(await this.r.cmd<string[]>(["ZREVRANGEBYSCORE", key, `(${cursor.createdAtMs}`, "-inf", "WITHSCORES", "LIMIT", 0, want + 1 - same.length]));
      entries = [...same, ...older];
    }
    const hasMore = entries.length > want;
    const page = entries.slice(0, want);
    const last = page[page.length - 1];
    if (!page.length) return { scans: [], nextCursor: null, missing: 0, hasMore: false };
    const raws = await this.r.cmd<(string | null)[]>(["MGET", ...page.map((e) => `rs:scan:${e.id}`)]);
    const scans: ScanRecord[] = [];
    let missing = 0;
    if (raws.length !== page.length) throw new Error("Incomplete scan lookup");
    raws.forEach((raw, i) => {
      if (!raw) { missing++; return; }
      try {
        const s = JSON.parse(raw) as ScanRecord;
        // Valid JSON is not a readable scan: null, a wrong shape, or a record for another account or id must be
        // counted missing, never crashed on downstream or shown to this account.
        const entry = page[i]!;
        if (!readableScan(s, entry.id) || s.accountId !== accountId || Date.parse(s.createdAt) !== entry.ms) { missing++; return; }
        scans.push(s);
      } catch { missing++; }
    });
    return { scans, nextCursor: last ? { createdAtMs: last.ms, id: last.id } : null, missing, hasMore };
  }
  async listScans(accountId: string, limit: number, before?: string) {
    return completeScans(await this.scanPage(accountId, before ? { createdAtMs: Date.parse(before) || 0, id: "" } : undefined, limit));
  }
  async listScansAfter(accountId: string, afterId: string | undefined, limit: number) {
    if (afterId === undefined) return completeScans(await this.scanPage(accountId, undefined, limit));
    const at = await this.getScan(afterId);
    if (!at || at.accountId !== accountId) throw new Error("Scan cursor not found.");
    return completeScans(await this.scanPage(accountId, { createdAtMs: Date.parse(at.createdAt) || 0, id: at.id }, limit));
  }
  getCache(key: string) {
    return this.getJson<CacheEntry>(`rs:cache:${key}`);
  }
  async putCache(key: string, e: CacheEntry) {
    await this.r.cmd(["SET", `rs:cache:${key}`, JSON.stringify(e), "EX", CACHE_TTL_SECONDS]);
  }
}

export interface CreatedStore {
  store: Store;
  durable: boolean;
}

/**
 * Picks the store at startup. With the REST variables set, the durable store. Without them, the in memory store,
 * and a plain log line saying data will not persist. Never throws on a missing variable.
 */
export function createStore(env: DurableEnv, log: (msg: string) => void = console.warn, opts: { filePath?: string; doFetch?: Fetch } = {}): CreatedStore {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) {
    log("Store: durable (Upstash REST). Accounts, scans and the price cache survive restarts.");
    return { store: new DurableStore(new UpstashRest(url, token, opts.doFetch)), durable: true };
  }
  log("Store: IN MEMORY. No UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set, so accounts, scans and scan balances will NOT persist and vanish on every cold start.");
  return { store: new FileStore(opts.filePath), durable: false };
}

