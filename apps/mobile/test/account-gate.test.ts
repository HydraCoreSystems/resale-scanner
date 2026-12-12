import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";
import { accountActions } from "../src/account-actions";
import { accountClosedCopy, ifAccountOpen } from "../src/server-gate";
import { UNKNOWN_STATE, interpretHealth } from "../src/server-state";

vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { apiUrl: "https://fixture.test" } } } }));

const readyUnverified = { ready: true, storeAnswered: true, providers: { sold: "unavailable", soldVerified: false }, purchasesOpen: { apple: false, google: false } };
const DASH = new RegExp(String.fromCharCode(91, 0x2013, 0x2014, 93) + "|" + "-".repeat(2));

afterEach(() => vi.unstubAllGlobals());

describe("account door state", () => {
  it("is closed for silence, an old server, and a server still being set up", () => {
    expect(UNKNOWN_STATE.accountOpen).toBe(false);
    expect(interpretHealth({ ok: true }).accountOpen).toBe(false);
    expect(interpretHealth({ ready: false, providers: { sold: "unavailable" } }).accountOpen).toBe(false);
    expect(interpretHealth({ ready: "true", providers: {} }).accountOpen).toBe(false);
  });
  it("opens on ready exactly true, even while sold data and purchases are still paused", () => {
    const s = interpretHealth(readyUnverified);
    expect(s.accountOpen).toBe(true);
    expect(s.scansOpen).toBe(false);
    expect(s.purchasesOpen).toEqual({ apple: false, google: false });
  });
  it("ifAccountOpen sends nothing unless the door is open", async () => {
    const request = vi.fn(async () => "sent");
    for (const body of [null, { ok: true }, { ready: false, providers: {} }]) {
      const g = await ifAccountOpen(async () => (body ? interpretHealth(body) : UNKNOWN_STATE), request);
      expect(g.sent).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
    const g = await ifAccountOpen(async () => interpretHealth(readyUnverified), request);
    expect(g.sent).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("closed copy says unreachable only for silence", () => {
    expect(accountClosedCopy(UNKNOWN_STATE)).toMatch(/could not reach/);
    expect(accountClosedCopy(interpretHealth({ ok: true }))).toMatch(/being updated/);
    expect(accountClosedCopy(UNKNOWN_STATE)).not.toMatch(DASH);
  });
});

describe("every account call rechecks and sends nothing to an old server", () => {
  const calls: [string, () => Promise<unknown>][] = [
    ["signIn", () => api.signIn("token", "google")],
    ["signIn apple", () => api.signIn("token", "apple")],
    ["me", () => api.me()],
    ["history", () => api.history()],
    ["scan detail", () => api.scan("id")],
    ["save call", () => api.saveCall("id", 5, "buy")],
    ["remove scan", () => api.remove("id")],
    ["export", () => api.exportAll()],
    ["delete account", () => api.deleteAccount()],
    ["sign out everywhere", () => api.signOutEverywhere()],
    ["feedback", () => api.feedback("it broke", "test")],
  ];
  for (const [name, call] of calls) {
    it(`${name}: an old server that answers only ok true gets only the health check`, async () => {
      const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));
      vi.stubGlobal("fetch", fetch);
      await expect(call()).rejects.toThrow(/being updated/);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[0][0]).toMatch(/\/health$/);
    });
    it(`${name}: no signal gets only the health check`, async () => {
      const fetch = vi.fn().mockRejectedValue(new Error("offline"));
      vi.stubGlobal("fetch", fetch);
      await expect(call()).rejects.toThrow(/could not reach/);
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  }

  it("a ready server gets the health check and then the real deletion request, with the confirm flag", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(readyUnverified))
      .mockResolvedValueOnce(Response.json({ ok: true, message: "deleted" }));
    vi.stubGlobal("fetch", fetch);
    await expect(api.deleteAccount()).resolves.toMatchObject({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, options] = fetch.mock.calls[1];
    expect(url).toMatch(/\/v1\/me$/);
    expect(options.method).toBe("DELETE");
    expect(JSON.parse(options.body)).toEqual({ confirm: true });
  });
  it("a ready server gets the export request", async () => {
    const result = { scans: [], scansIncluded: 0, missingScans: 0, missingScansComplete: true, truncated: false, note: "Empty" };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(readyUnverified)).mockResolvedValueOnce(Response.json(result));
    vi.stubGlobal("fetch", fetch);
    await expect(api.exportAll()).resolves.toEqual(result);
    expect(fetch.mock.calls[1][0]).toMatch(/\/v1\/export$/);
  });
  it("a ready server gets the sign in request", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(readyUnverified))
      .mockResolvedValueOnce(Response.json({ token: "t", entitlement: {}, dataSources: {} }));
    vi.stubGlobal("fetch", fetch);
    await api.signIn("google-id-token", "google");
    expect(fetch.mock.calls[1][0]).toMatch(/\/v1\/auth\/google$/);
  });
});

describe("Settings account buttons", () => {
  it("are on every time and work only against a ready server", () => {
    expect(accountActions(UNKNOWN_STATE).enabled).toBe(false);
    expect(accountActions(UNKNOWN_STATE).note).toMatch(/paused/);
    expect(accountActions(interpretHealth(readyUnverified))).toMatchObject({ enabled: true, note: null });
  });
  it("the deletion path is visible in the Settings source, behind the gate", () => {
    const text = readFileSync(join(__dirname, "..", "app", "settings.tsx"), "utf8");
    expect(text).toContain('label="Delete my account"');
    expect(text).toContain('label="Export my data"');
    expect(text).toContain("disabled={!actions.enabled}");
    expect(text).toMatch(/\.deleteAccount\(\)/);
  });
  it("sign in buttons render only behind the account door", () => {
    const text = readFileSync(join(__dirname, "..", "src", "SignIn.tsx"), "utf8");
    expect(text).toContain("account.accountOpen && provider ===");
    expect(text).toMatch(/if \(!door\.accountOpen\) throw/);
  });
});

describe("history and export compatibility", () => {
  it.each([
    ["legacy history", () => api.history(), { scans: [], nextBefore: "old" }],
    ["stalled cursor", () => api.history("same"), { scans: [], missingScans: 0, nextCursor: "same" }],
    ["legacy export", () => api.exportAll(), { scans: [], truncated: false }],
    ["incomplete export", () => api.exportAll(), { scans: [], scansIncluded: 1, missingScans: 0, missingScansComplete: true, truncated: false, note: "All" }],
  ] as const)("rejects %s", async (_, call, result) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(readyUnverified)).mockResolvedValueOnce(Response.json(result)));
    await expect(call()).rejects.toThrow(/newer service|confirm the export/);
  });
});
