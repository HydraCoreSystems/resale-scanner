import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DATA_COPY } from "../src/data-copy";
import { GoogleSignInFailure, googleIdToken } from "../src/google-signin";
import { UNKNOWN_STATE, fetchServerState, interpretHealth } from "../src/server-state";

const DASH = /[‒–—―]|--/;
const strings = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : typeof v === "object" && v ? strings(v) : []));

describe("interpretHealth", () => {
  const live = { ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "live" } };
  it("an older server that answers only ok is unknown, and scans and purchases are closed", () => {
    const s = interpretHealth({ ok: true });
    expect(s.known).toBe(false);
    expect(s.scansOpen).toBe(false);
    expect(s.purchasesOpen).toEqual({ apple: false, google: false });
    expect(s.restoreOpen).toEqual({ apple: false, google: false });
  });
  it("no answer at all is closed", () => {
    expect(UNKNOWN_STATE.scansOpen).toBe(false);
    expect(UNKNOWN_STATE.purchasesOpen).toEqual({ apple: false, google: false });
  });
  it("soldVerified is true only when the server says exactly true", () => {
    expect(interpretHealth({ providers: { soldVerified: true } }).soldVerified).toBe(true);
    expect(interpretHealth({ providers: { soldVerified: "true" } }).soldVerified).toBe(false);
    expect(interpretHealth({ providers: { sold: "live" } }).soldVerified).toBe(false);
  });
  it("purchases open only when the server says true for that store AND sold data is verified AND the server is ready", () => {
    expect(interpretHealth({ ...live, purchasesOpen: { apple: true, google: false } }).purchasesOpen).toEqual({ apple: true, google: false });
    expect(interpretHealth({ ...live, purchasesOpen: {} }).purchasesOpen).toEqual({ apple: false, google: false });
    expect(interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: false, sold: "live" }, purchasesOpen: { apple: true, google: true } }).purchasesOpen).toEqual({ apple: false, google: false });
    expect(interpretHealth({ ready: false, providers: { soldVerified: true, sold: "live" }, purchasesOpen: { apple: true, google: true } }).purchasesOpen).toEqual({ apple: false, google: false });
    expect(interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "unavailable" }, purchasesOpen: { apple: true, google: true } }).purchasesOpen).toEqual({ apple: false, google: false });
  });
  it("scans open only when ready, live and verified", () => {
    expect(interpretHealth(live).scansOpen).toBe(true);
    expect(interpretHealth({ ...live, ready: false }).scansOpen).toBe(false);
    expect(interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: false, sold: "live" } }).scansOpen).toBe(false);
  });
  it("restore stays closed on a ready server until that store is configured and verified open", () => {
    const s = interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: false, sold: "unavailable" }, purchases: { apple: "configured", google: "not_configured" }, purchasesOpen: { apple: false, google: false } });
    expect(s.restoreOpen).toEqual({ apple: false, google: false });
    expect(s.purchasesOpen).toEqual({ apple: false, google: false });
    expect(interpretHealth({ ready: false, providers: {} }).restoreOpen).toEqual({ apple: false, google: false });
  });
  it("garbage is unknown", () => {
    expect(interpretHealth(null)).toEqual({ ...UNKNOWN_STATE, answered: true });
    expect(interpretHealth("x")).toEqual({ ...UNKNOWN_STATE, answered: true });
  });
});

describe("fetchServerState", () => {
  const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body }) as unknown as Response) as unknown as typeof fetch;
  it("reads /health from the API address", async () => {
    let url = "";
    const f = (async (u: string) => {
      url = u;
      return { ok: true, json: async () => ({ providers: { soldVerified: true } }) } as unknown as Response;
    }) as unknown as typeof fetch;
    expect((await fetchServerState("https://example.test/", f)).soldVerified).toBe(true);
    expect(url).toBe("https://example.test/health");
  });
  it("a failed or unreachable server is unknown, never verified", async () => {
    expect((await fetchServerState("https://x", reply({}, false))).soldVerified).toBe(false);
    const boom = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchServerState("https://x", boom)).toEqual(UNKNOWN_STATE);
  });
});

describe("data copy and the app code", () => {
  it("no dash characters anywhere in the copy", () => {
    for (const s of strings(DATA_COPY)) expect(s).not.toMatch(DASH);
  });
  // The same list the verify script checks in the finished bundle. These claims and test helpers stay out of the app
  // until real sold data, the purchase chain and durable storage are proved.
  const FORBIDDEN = [
    "MockPurchaseClient", "localhost:8787", "Test build, no price", "Sample data", "Not real sales", "Dev sign in", "dev:phil", "Example only",
    "See real sold prices", "actually sold for", "from recorded sales", "Based on sold listings", "Buying is not open yet",
  ];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const f = join(dir, n);
      return statSync(f).isDirectory() ? walk(f) : /\.(ts|tsx|js|json)$/.test(n) ? [f] : [];
    });
  it("none of the forbidden text is in app or src", () => {
    const files = [...walk(join(__dirname, "..", "app")), ...walk(join(__dirname, "..", "src"))];
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const bad of FORBIDDEN) expect(text.includes(bad), `${f} has: ${bad}`).toBe(false);
    }
  });
  it("app code never imports the test helper folder", () => {
    for (const f of [...walk(join(__dirname, "..", "app")), ...walk(join(__dirname, "..", "src"))]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/test\/helpers|mock-purchase-client/);
    }
  });
  it("the app no longer asks for vibration, and the manifest blocks it", () => {
    const cfg = JSON.parse(readFileSync(join(__dirname, "..", "app.json"), "utf8"));
    expect(cfg.expo.android.blockedPermissions).toContain("android.permission.VIBRATE");
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));
    expect(Object.keys(pkg.dependencies)).not.toContain("expo-haptics");
  });
});

describe("Google sign in with no client ID in the build", () => {
  it("says so in plain words with a next step, and never opens the sheet", async () => {
    let touched = false;
    const api = {
      configure() { touched = true; },
      async hasPlayServices() { touched = true; return true; },
      async signIn() { touched = true; return { type: "success" }; },
    };
    const err = await googleIdToken(api, "").catch((e) => e);
    expect(err).toBeInstanceOf(GoogleSignInFailure);
    expect((err as Error).message).toMatch(/Check Google Play for an update/);
    expect((err as Error).message).toMatch(/look around/i);
    expect((err as Error).message).not.toMatch(DASH);
    expect(touched).toBe(false);
  });
});

describe("strict health shape", () => {
  it.each([undefined, "sample", "unavailable", "LIVE", 42, null])("closes scans and sales when sold is %s", (sold) => {
    const state = interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: true, sold }, purchasesOpen: { apple: true, google: true } });
    expect(state.scansOpen).toBe(false);
    expect(state.purchasesOpen).toEqual({ apple: false, google: false });
    expect(state.restoreOpen).toEqual({ apple: false, google: false });
  });

  it("requires an actual boolean true for each store", () => {
    const state = interpretHealth({ ready: true, storeAnswered: true, providers: { soldVerified: true, sold: "live" }, purchasesOpen: { apple: "true", google: 1 } });
    expect(state.scansOpen).toBe(true);
    expect(state.purchasesOpen).toEqual({ apple: false, google: false });
  });

  it("distinguishes a malformed answer from silence", async () => {
    const broken = async () => new Response("{", { status: 200 });
    expect(await fetchServerState("https://x", broken)).toEqual({ ...UNKNOWN_STATE, answered: true });
    const silent = ((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    expect(await fetchServerState("https://x", silent, 10)).toEqual(UNKNOWN_STATE);
  });
});
