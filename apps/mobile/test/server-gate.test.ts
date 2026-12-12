import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNKNOWN_STATE, createServerCheck, fetchServerState, interpretHealth, type ServerState } from "../src/server-state";
import { buyAndVerify, ifRestoreOpen, ifScansOpen, scansClosedCopy } from "../src/server-gate";

const live = { ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "live" } };

/** Every server the scan screen must refuse to talk to, named the way the audit named them. */
const CLOSED: [string, ServerState][] = [
  ["an older server that answers only ok true", interpretHealth({ ok: true })],
  ["an unknown answer", interpretHealth({ something: "else" })],
  ["no answer at all", UNKNOWN_STATE],
  ["sold data unavailable", interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "unavailable" } })],
  ["not ready", interpretHealth({ ...live, ready: false })],
  ["ready missing entirely", interpretHealth({ providers: { soldVerified: true, sold: "live" } })],
  ["ready as the word true", interpretHealth({ ...live, ready: "true" })],
  ["sold data not verified by hand", interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: false, sold: "live" } })],
];

describe("the scan screen seam: nothing is sent to a closed server", () => {
  for (const [name, server] of CLOSED) {
    it(`no photo, barcode, typed or price request is sent on ${name}`, async () => {
      const sent: string[] = [];
      for (const kind of ["photo", "barcode", "text", "price"]) {
        const r = await ifScansOpen(async () => server, async () => {
          sent.push(kind);
          return kind;
        });
        expect(r.sent).toBe(false);
      }
      expect(sent).toEqual([]);
    });
  }
  it("an unreachable server, read through fetchServerState, sends nothing", async () => {
    const boom = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    let calls = 0;
    const r = await ifScansOpen(() => fetchServerState("https://x", boom), async () => ++calls);
    expect(r.sent).toBe(false);
    expect(calls).toBe(0);
  });
  it("a ready, live, hand verified server sends the request once and returns its answer", async () => {
    let calls = 0;
    const r = await ifScansOpen(async () => interpretHealth(live), async () => {
      calls++;
      return "answer";
    });
    expect(calls).toBe(1);
    expect(r).toMatchObject({ sent: true, value: "answer" });
  });
  it("the state is asked fresh for every request, never carried over", async () => {
    const answers = [interpretHealth(live), interpretHealth({ ok: true })];
    let asked = 0;
    const getState = async () => answers[asked++];
    expect((await ifScansOpen(getState, async () => 1)).sent).toBe(true);
    // The same screen, still open, after the server went back to an older answer.
    expect((await ifScansOpen(getState, async () => 1)).sent).toBe(false);
    expect(asked).toBe(2);
  });
});

describe("ready must be exactly true", () => {
  it("missing, false, the word true and 1 are all closed for scans and restore", () => {
    for (const ready of [undefined, false, "true", 1, null]) {
      const s = interpretHealth({ ready, providers: { soldVerified: true, sold: "live" }, purchasesOpen: { apple: true, google: true } });
      expect(s.scansOpen).toBe(false);
      expect(s.restoreOpen).toEqual({ apple: false, google: false });
      expect(s.purchasesOpen).toEqual({ apple: false, google: false });
    }
    expect(interpretHealth(live).scansOpen).toBe(true);
  });
});

describe("purchase sync is gated", () => {
  // Not the whole closed list: a ready server with no sold data still owes existing buyers their sync.
  for (const [name, server] of CLOSED.filter(([, s]) => !s.restoreOpen.apple)) {
    it(`no receipt is sent on ${name}`, async () => {
      let calls = 0;
      const r = await ifRestoreOpen(async () => server, "apple", async () => ++calls);
      expect(r.sent).toBe(false);
      expect(calls).toBe(0);
    });
  }
  it("no earlier purchase is sent to a ready server while that store is closed, because the server grants nothing then", async () => {
    const ready = interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: false, sold: "unavailable" }, purchases: { apple: "configured", google: "not_configured" }, purchasesOpen: { apple: false, google: false } });
    expect(ready.purchasesOpen).toEqual({ apple: false, google: false });
    for (const store of ["apple", "google"] as const) {
      expect(await ifRestoreOpen(async () => ready, store, async () => "synced")).toMatchObject({ sent: false });
    }
  });
  it("a store that is configured, verified and open syncs", async () => {
    const open = interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "live" }, purchases: { apple: "configured", google: "configured" }, purchasesOpen: { apple: true, google: true } });
    expect(await ifRestoreOpen(async () => open, "google", async () => "synced")).toMatchObject({ sent: true, value: "synced" });
  });
});

describe("paused copy matches what happened", () => {
  it("an older server that answered is never called unreachable", () => {
    const copy = scansClosedCopy(interpretHealth({ ok: true }));
    expect(copy).toMatch(/being checked/);
    expect(copy).not.toMatch(/could not reach/);
    expect(copy).not.toMatch(/history|sign in and see/);
  });
  it("silence is unreachable, and an error answer was reached", async () => {
    expect(scansClosedCopy(UNKNOWN_STATE)).toMatch(/could not reach/);
    const err = (async () => ({ ok: false, json: async () => ({}) }) as unknown as Response) as unknown as typeof fetch;
    const s = await fetchServerState("https://x", err);
    expect(s.answered).toBe(true);
    expect(s.scansOpen).toBe(false);
    expect(scansClosedCopy(s)).not.toMatch(/could not reach/);
  });
});

describe("the screens really use the gate", () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, "..", ...p), "utf8");
  it("the scan screen rechecks on entry and gates every handler", () => {
    const s = read("app", "index.tsx");
    expect(s).toMatch(/useFocusEffect/);
    expect(s).toMatch(/serverCheck\.recheck\(\)/);
    // Photo, barcode and typed: three handlers and a gate for each plus one for permission, with one call site for each scan kind.
    expect(s.match(/ifScansOpen\(recheck/g)).toHaveLength(4);
    expect(s.match(/api\.scanPhoto\(/g)).toHaveLength(1);
    expect(s.match(/api\.scanBarcode\(/g)).toHaveLength(1);
    expect(s.match(/api\.scanText\(/g)).toHaveLength(1);
    expect(s).toMatch(/!server\?\.scansOpen/);
  });
  it("the price request and the purchase sync go through the same door", () => {
    expect(read("app", "answer.tsx")).toMatch(/ifScansOpen\(serverCheck\.recheck, \(state\) => api\.price/);
    expect(read("src", "session.tsx")).toMatch(/ifRestoreOpen\(\(\) => serverCheck\.recheck\(\)/);
  });
  it("restore copy never promises a disabled button works", () => {
    const s = read("app", "paywall.tsx");
    expect(s).toContain("paywallView(");
    expect(s).toMatch(/view\.showRestoreButton \?/);
    expect(s).not.toMatch(/keeps what they bought, and Restore purchases still works/);
  });
  it("no network state permission is asked for, and the version code moved past 4", () => {
    const cfg = JSON.parse(read("app.json"));
    expect(cfg.expo.android.blockedPermissions).toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(cfg.expo.android.permissions).not.toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(cfg.expo.android.versionCode).toBeGreaterThan(4);
  });
});

describe("fresh authorization", () => {
  it("an older open response cannot overwrite a newer closed response or send a scan", async () => {
    let resolveOld!: (state: ServerState) => void;
    const older = new Promise<ServerState>((resolve) => { resolveOld = resolve; });
    const closed = interpretHealth({ ok: true });
    const fetchState = vi.fn().mockReturnValueOnce(older).mockResolvedValueOnce(closed);
    const check = createServerCheck(fetchState);
    const send = vi.fn();
    const first = ifScansOpen(check.recheck, send);
    const second = await ifScansOpen(check.recheck, send);
    resolveOld(interpretHealth(live));
    expect(second).toMatchObject({ sent: false, server: closed });
    expect(await first).toMatchObject({ sent: false, server: closed });
    expect(send).not.toHaveBeenCalled();
  });

  it("closed health blocks both a direct price request and a paywall store sheet", async () => {
    const check = vi.fn().mockResolvedValue(interpretHealth({ ok: true }));
    const price = vi.fn();
    const buy = vi.fn();
    const submit = vi.fn();
    expect((await ifScansOpen(check, price)).sent).toBe(false);
    expect((await buyAndVerify(check, "google", buy, submit)).sent).toBe(false);
    expect(price).not.toHaveBeenCalled();
    expect(buy).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("submits a receipt even if health closes while the store sheet is open", async () => {
    let current = interpretHealth({ ...live, purchasesOpen: { google: true } });
    const fetchState = vi.fn(async () => current);
    const check = createServerCheck(fetchState);
    const submit = vi.fn().mockResolvedValue("verified");
    const purchase = await buyAndVerify(check.recheck, "google", async () => {
      current = interpretHealth({ ok: true });
      await check.recheck();
      return "store receipt";
    }, submit);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith("store receipt");
    expect(purchase).toMatchObject({ sent: true, value: { result: "verified" } });
  });
});
