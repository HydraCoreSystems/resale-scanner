import {} from "vitest";
/**
 * TEST DOUBLE. A tiny in process stand in for Upstash's REST endpoint, covering only the commands the store uses:
 * GET SET (with EX and NX) DEL INCR EXPIRE MGET ZADD ZREM ZRANGE ZREVRANGE ZREVRANK ZREVRANGEBYSCORE, plus EVAL for the one compare and set script
 * the store sends. EVAL is NOT run as Lua: this double re implements what that script is meant to do, so it checks the
 * store's logic and not the script text. It is not Redis and proves nothing about Upstash itself. See the build report.
 */
export function fakeUpstash() {
  const kv = new Map<string, string>();
  const z = new Map<string, Map<string, number>>();
  const log: string[][] = [];
  const run = (c: (string | number)[]): unknown => {
    const [op, ...a] = c.map(String);
    if (op === undefined) throw new Error("fake redis: empty command");
    // Every command the store sends carries its arguments; a missing one is a bug in the test, so fail loudly.
    const arg = (i: number): string => {
      const v = a[i];
      if (v === undefined) throw new Error(`fake redis: ${op} is missing argument ${i}`);
      return v;
    };
    log.push([op, ...a]);
    switch (op) {
      case "GET": return kv.get(arg(0)) ?? null;
      case "SET": {
        if (a.includes("NX") && kv.has(arg(0))) return null;
        kv.set(arg(0), arg(1));
        return "OK";
      }
      case "DEL": return a.reduce((n, k) => n + (kv.delete(k) ? 1 : 0), 0);
      case "EVAL": {
        // KEYS: acct, apple, google. ARGV: expected rev, json, apple sub, account id, google sub.
        const [, , k1, k2, k3, rev, json, appleSub, id, googleSub] = a;
        const cur = kv.get(String(k1));
        const have = cur ? Number((JSON.parse(cur) as { rev?: number }).rev ?? 0) : 0;
        if (have !== Number(rev)) return 0;
        kv.set(String(k1), String(json));
        if (appleSub) kv.set(String(k2), String(id));
        if (googleSub) kv.set(String(k3), String(id));
        return 1;
      }
      case "ZRANGE": return [...(z.get(arg(0)) ?? new Map<string, number>()).entries()].sort((x, y) => x[1] - y[1]).map((e) => e[0]);
      case "ZREVRANGEBYSCORE": {
        const below = Number(arg(1).replace("(", ""));
        const lim = Number(a[a.indexOf("LIMIT") + 2] ?? 1000);
        return [...(z.get(arg(0)) ?? new Map<string, number>()).entries()].filter((e) => e[1] < below).sort((x, y) => y[1] - x[1]).map((e) => e[0]).slice(0, lim);
      }
      case "INCR": { const n = Number(kv.get(arg(0)) ?? 0) + 1; kv.set(arg(0), String(n)); return n; }
      case "EXPIRE": return kv.has(arg(0)) ? 1 : 0;
      case "MGET": return a.map((k) => kv.get(k) ?? null);
      case "ZADD": { const s = z.get(arg(0)) ?? new Map(); s.set(arg(2), Number(arg(1))); z.set(arg(0), s); return 1; }
      case "ZREM": z.get(arg(0))?.delete(arg(1)); return 1;
      case "ZREVRANK": { const m = [...(z.get(arg(0)) ?? new Map<string, number>()).entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? 1 : -1)).map((e) => e[0]); const i = m.indexOf(arg(1)); return i < 0 ? null : i; }
      case "ZREVRANGE": return [...(z.get(arg(0)) ?? new Map<string, number>()).entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? 1 : -1)).map((e) => e[0]).slice(Number(arg(1)), Number(arg(2)) + 1);
      default: return { __err: `unknown command ${op}` };
    }
  };
  const doFetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    if (init.headers.authorization !== "Bearer tok") return new Response("no", { status: 401 });
    const body = JSON.parse(init.body);
    const wrap = (r: unknown) => (r && typeof r === "object" && "__err" in r ? { error: (r as { __err: string }).__err } : { result: r });
    const out = String(url).endsWith("/pipeline") ? (body as (string | number)[][]).map((c) => wrap(run(c))) : wrap(run(body));
    return new Response(JSON.stringify(out), { status: 200 });
  }) as unknown as typeof fetch;
  return { doFetch, log, kv };
}

