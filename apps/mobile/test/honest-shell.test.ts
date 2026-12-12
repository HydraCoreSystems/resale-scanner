import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PRIVACY, TERMS } from "@rs/core";
import { UNKNOWN_STATE, interpretHealth } from "../src/server-state";
import { ifRestoreOpen } from "../src/server-gate";
import { paywallView } from "../src/paywall-view";
import { signInView } from "../src/signin-view";
import { balanceView } from "../src/balance";
import { PAUSED_COPY } from "../src/data-copy";

vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { apiUrl: "https://fixture.test" } } } }));

const DASH = new RegExp("[\\u2013\\u2014]|-{2}");
const src = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
const allText = (xs: { head: string; body: string }[]) => xs.map((x) => `${x.head}\n${x.body}`).join("\n");
const health = (over: Record<string, unknown> = {}) => ({
  ready: true, storeAnswered: true,
  providers: { soldVerified: false, sold: "unavailable" },
  purchases: { apple: "configured", google: "not_configured" },
  purchasesOpen: { apple: false, google: false },
  ...over,
});

describe("item 2: restore is open only for a store that is configured and verified open", () => {
  it("is closed on the live shape: ready true, Google not configured, nothing verified", () => {
    const s = interpretHealth(health());
    expect(s.restoreOpen).toEqual({ apple: false, google: false });
  });
  it("stays closed for a configured store until the purchase chain is verified", () => {
    const s = interpretHealth(health({ providers: { soldVerified: true, sold: "live" } }));
    expect(s.restoreOpen.apple).toBe(false);
  });
  it("opens only that store, only when configured, verified open and the server is ready exactly true", () => {
    const open = health({ providers: { soldVerified: true, sold: "live" }, purchasesOpen: { apple: true, google: false } });
    expect(interpretHealth(open).restoreOpen).toEqual({ apple: true, google: false });
    expect(interpretHealth({ ...open, ready: "true" }).restoreOpen).toEqual({ apple: false, google: false });
    expect(interpretHealth({ ...open, purchases: { apple: "not_configured", google: "not_configured" } }).restoreOpen.apple).toBe(false);
  });
  it("no receipt is sent on the live shape, on either store", async () => {
    for (const store of ["apple", "google"] as const) {
      let calls = 0;
      const r = await ifRestoreOpen(async () => interpretHealth(health()), store, async () => ++calls);
      expect(r.sent).toBe(false);
      expect(calls).toBe(0);
    }
  });
  it("the paywall view shows no restore button and no promise that restore works while closed", () => {
    const v = paywallView(interpretHealth(health()), "google");
    expect(v.showRestoreButton).toBe(false);
    expect(v.closedBody).not.toMatch(/available/i);
    expect(v.closedBody).not.toMatch(/keeps? the scans/i);
    expect(v.closedBody).toMatch(/restore/i);
    expect(v.closedBody).toMatch(/paused/i);
    expect(v.closedBody).not.toMatch(DASH);
  });
  it("an unreachable server is worded as unreachable, never as a promise", () => {
    const v = paywallView(UNKNOWN_STATE, "google");
    expect(v.showRestoreButton).toBe(false);
    expect(v.closedBody).toMatch(/could not reach/i);
  });
  it("the paywall screen uses the view and carries no stale restore sentence", () => {
    const text = src("app/paywall.tsx");
    expect(text).toContain("paywallView(");
    expect(text).not.toMatch(/Restore purchases is available/);
    expect(text).not.toMatch(/restoreOpen\b(?!\[)/);
  });
  it("the stale buyer continuity line is gone from the shared copy", () => {
    expect(PAUSED_COPY.purchaseBody).not.toMatch(/already bought|keeps the scans/i);
  });
});

describe("item 5: a paused sign in screen does not sell the paused job", () => {
  it("shows no photograph or price picture steps and no free scan pill while scanning is paused", () => {
    const v = signInView(interpretHealth(health()));
    expect(v.steps).toEqual([]);
    expect(v.showFreePill).toBe(false);
    const words = `${v.intro} ${v.footnote}`;
    expect(v.intro).not.toMatch(/photograph|price picture|profit|barcode|middle price|tag price/i);
    expect(words).not.toMatch(/price picture|profit|middle price/i);
    expect(words).toMatch(/paused/i);
    expect(words).not.toMatch(DASH);
  });
  it("the unknown and unreachable server get the same quiet screen", () => {
    expect(signInView(UNKNOWN_STATE).steps).toEqual([]);
  });
  it("the steps return only when the server really says scans are open", () => {
    const open = interpretHealth(health({ providers: { soldVerified: true, sold: "live" } }));
    const v = signInView(open);
    expect(v.steps.length).toBeGreaterThan(0);
    expect(v.showFreePill).toBe(true);
  });
  it("the screen uses the view", () => {
    const text = src("src/SignIn.tsx");
    expect(text).toContain("signInView(");
    expect(text).not.toMatch(/Name the item\./);
  });
});

describe("item 7: a failed account read is never a zero balance", () => {
  it("says the service is unavailable when there is no balance to show", () => {
    const v = balanceView(null, true, false);
    expect(v.known).toBe(false);
    expect(v.text).toMatch(/unavailable/i);
    expect(v.text).not.toMatch(/\b0\b/);
    expect(balanceView(null, false, true).text).not.toMatch(/\b0\b/);
  });
  it("a real zero is still shown as zero when scans are open", () => {
    expect(balanceView({ totalRemaining: 0 }, false, true).text).toBe("0 scans left");
    expect(balanceView({ totalRemaining: 1 }, false, true).text).toBe("1 scan left");
  });
  it("while scans are paused it does not offer a spendable balance", () => {
    expect(balanceView({ totalRemaining: 5 }, false, false).text).toMatch(/paused/i);
    expect(balanceView({ totalRemaining: 5 }, false, false).text).not.toMatch(/\b5\b/);
  });
  it("the session keeps an unavailable flag after a 5xx or dropped signal, and the screens use the view", () => {
    const session = src("src/session.tsx");
    expect(session).toMatch(/unavailable/);
    expect(session).toMatch(/setUnavailable\(true\)/);
    expect(src("app/paywall.tsx")).toContain("balanceView(");
    expect(src("app/settings.tsx")).toContain("balanceView(");
    expect(src("app/paywall.tsx")).not.toMatch(/totalRemaining \?\? 0/);
    expect(src("app/settings.tsx")).not.toMatch(/totalRemaining \?\? 0/);
  });
});

describe("item 4: one legal text, true in every state", () => {
  const priv = allText(PRIVACY);
  const terms = allText(TERMS);
  it("has no stale paused export or deletion line and no buyer continuity promise", () => {
    expect(priv).not.toMatch(/paused while the service is checked/i);
    expect(priv + terms).not.toMatch(/already bought|keeps? what they bought|stays yours|keeps the scans/i);
    expect(priv).not.toMatch(/purchase record with no personal details/i);
  });
  it("says exactly what export contains and leaves out", () => {
    expect(priv).toMatch(/Export gives your account summary and saved scans/);
    expect(priv).toMatch(/does not include feedback notes, sign in subject identifiers, transaction identifiers or the price lookup cache/);
  });
  it("names what deletion leaves", () => {
    expect(priv).toMatch(/Feedback notes can stay for up to 180 days/);
    expect(priv).toMatch(/transaction record tied to an internal account identifier/);
    expect(priv).toMatch(/price lookup cache can stay for up to 3 days/);
    expect(priv).toMatch(/does not cancel a store subscription/);
  });
  it("names Vercel and Upstash and the shared database", () => {
    expect(priv).toMatch(/hosted on Vercel/);
    expect(priv).toMatch(/AI model training is switched off/);
    expect(priv).toMatch(/Upstash/);
    expect(priv).toMatch(/another Gathering Moss app/);
  });
  it("says plainly that old accounts and balances did not carry over", () => {
    expect(priv).toMatch(/An earlier version of the service had no durable account store/);
    expect(priv).toMatch(/cannot promise that an old account, old saved scans or an old scan balance carried into the current service/);
  });
  it("does not present vendor output as past sales or offer scans, plans or packs as a given", () => {
    expect(terms).toMatch(/no price answer is offered while scanning is paused/i);
    expect(terms).not.toMatch(/5 free scans/);
    expect(terms).not.toMatch(/lists past sales of similar items\. It has not/);
    expect(terms).not.toMatch(/\$\d/);
  });
  it("keeps no dash character", () => {
    expect(priv + terms).not.toMatch(DASH);
  });
  it("the phone's legal screen reads the shared text", () => {
    expect(src("src/legal-text.ts")).toMatch(/@rs\/core/);
  });
});

describe("item 6 seam: the feedback form shows the server's honest 429 words", () => {
  it("api turns a 429 into an error carrying the server message", async () => {
    const { api, ApiError } = await import("../src/api");
    const realFetch = globalThis.fetch;
    let n = 0;
    globalThis.fetch = (async (url: string) => {
      n++;
      if (String(url).endsWith("/health")) return new Response(JSON.stringify(health()), { status: 200 });
      return new Response(JSON.stringify({ error: "Too many notes were sent just now. Please try again in about an hour." }), { status: 429 });
    }) as unknown as typeof fetch;
    try {
      const err = await api.feedback("hello there", "settings").catch((e) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect((err as Error).message).toMatch(/Too many notes/);
      expect((err as InstanceType<typeof ApiError>).status).toBe(429);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe("vc7 audit item 1: ready counts only with storeAnswered exactly true", () => {
  const base = { providers: { soldVerified: true, sold: "live", naming: "live" }, purchases: { apple: "configured", google: "configured" }, purchasesOpen: { apple: true, google: true } };
  it("an old server that says only ready true opens nothing", () => {
    const s = interpretHealth({ ...base, ready: true });
    expect(s.accountOpen).toBe(false);
    expect(s.scansOpen).toBe(false);
    expect(s.restoreOpen).toEqual({ apple: false, google: false });
    expect(s.purchasesOpen).toEqual({ apple: false, google: false });
  });
  it("missing, false, text, one and null storeAnswered all stay closed", () => {
    for (const storeAnswered of [undefined, false, "true", 1, null, {}]) {
      expect(interpretHealth({ ...base, ready: true, storeAnswered }).accountOpen).toBe(false);
    }
  });
  it("ready false with storeAnswered true is closed, and both true opens the account door", () => {
    expect(interpretHealth({ ...base, ready: false, storeAnswered: true }).accountOpen).toBe(false);
    expect(interpretHealth({ ready: true, storeAnswered: true, providers: { sold: "unavailable" }, purchasesOpen: { apple: false, google: false } }).accountOpen).toBe(true);
  });
});

describe("vc7 audit item 3: session tokens cannot ride a backup", () => {
  it("app.json turns Android backup off", async () => {
    const { readFileSync } = await import("node:fs");
    const cfg = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
    expect(cfg.expo.android.allowBackup).toBe(false);
  });
  it("the only place the session token is kept is the secure store", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/session.tsx", import.meta.url), "utf8");
    expect(src).toContain("SecureStore.setItemAsync(TOKEN_KEY");
    expect(src).not.toMatch(/AsyncStorage\.setItem\([^)]*token/i);
  });
});
