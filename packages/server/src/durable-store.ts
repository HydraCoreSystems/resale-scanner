import { FileStore, type Account, type CacheEntry, type ScanRecord, type Store } from "./store";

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
 * Reads and writes are single commands or one pipeline. There is no transaction around a read then a write,
 * so two requests for the same account at the same instant can overwrite each other. Fine for one phone, to be
 * revisited before launch.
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
  getScan(id: string) {
    return this.getJson<ScanRecord>(`rs:scan:${id}`);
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
  async listScans(accountId: string, limit: number) {
    const ids = await this.r.cmd<string[]>(["ZREVRANGE", `rs:scans:${accountId}`, 0, Math.max(0, limit - 1)]);
    if (!ids.length) return [];
    const raws = await this.r.cmd<(string | null)[]>(["MGET", ...ids.map((i) => `rs:scan:${i}`)]);
    return raws.filter((x): x is string => !!x).map((x) => JSON.parse(x) as ScanRecord);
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

