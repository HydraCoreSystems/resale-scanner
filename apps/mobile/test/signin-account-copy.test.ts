import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNKNOWN_STATE, interpretHealth } from "../src/server-state";
import { signInView, signInAvailable } from "../src/signin-view";
import { PAUSED_COPY } from "../src/data-copy";

const health = (over: Record<string, unknown> = {}) => ({
  ready: true, storeAnswered: true,
  providers: { soldVerified: false, sold: "unavailable", naming: "unavailable" },
  purchases: { apple: "not_configured", google: "not_configured" },
  purchasesOpen: { apple: false, google: false },
  ...over,
});
const CAN_SIGN_IN = /you can sign in/i;

describe("sign in copy matches the account door in every state", () => {
  it("old server shape, ready true with no storeAnswered: no line says a person can sign in", () => {
    const old = health(); delete (old as Record<string, unknown>).storeAnswered;
    const s = interpretHealth(old);
    expect(s.accountOpen).toBe(false);
    const v = signInView(s, s);
    expect(v.intro).toBe(PAUSED_COPY.signInIntroAccountClosed);
    expect(`${v.intro} ${v.footnote}`).not.toMatch(CAN_SIGN_IN);
    expect(v.steps).toEqual([]);
    expect(v.showFreePill).toBe(false);
  });
  it("storeAnswered false, text, one or null, and an unreachable server, all read closed", () => {
    for (const bad of [false, "true", 1, null]) {
      const s = interpretHealth(health({ storeAnswered: bad }));
      expect(signInView(s, s).intro).toBe(PAUSED_COPY.signInIntroAccountClosed);
    }
    expect(signInView(UNKNOWN_STATE, UNKNOWN_STATE).intro).toBe(PAUSED_COPY.signInIntroAccountClosed);
  });
  it("account open and scans closed is the one paused state that may offer sign in", () => {
    const s = interpretHealth(health());
    expect(s.accountOpen).toBe(true);
    expect(s.scansOpen).toBe(false);
    expect(signInView(s, s).intro).toBe(PAUSED_COPY.signInIntroPaused);
  });
  it("a closed account check wins over a scans state read a moment earlier", () => {
    const open = interpretHealth(health({ providers: { soldVerified: true, sold: "live" } }));
    expect(open.scansOpen).toBe(true);
    const v = signInView(open, UNKNOWN_STATE);
    expect(v.intro).toBe(PAUSED_COPY.signInIntroAccountClosed);
    expect(v.steps).toEqual([]);
    expect(v.showFreePill).toBe(false);
  });
  it("both doors open keeps the working screen", () => {
    const open = interpretHealth(health({ providers: { soldVerified: true, sold: "live" } }));
    const v = signInView(open, open);
    expect(v.steps.length).toBeGreaterThan(0);
    expect(v.showFreePill).toBe(true);
  });
  it("the screen passes the same account state that shows the button", () => {
    const text = readFileSync(join(__dirname, "..", "src/SignIn.tsx"), "utf8");
    expect(text).toContain("signInView(server, account)");
    expect(text).toContain("account.accountOpen && provider");
  });
});

it.each(["google", "apple"] as const)("requires server and device readiness for %s", provider => {
  for (const status of [undefined, "sample", "not_configured", true, "configured"]) {
    const state = interpretHealth(health({ signIn: { [provider]: status } }));
    expect(signInAvailable(state, provider, false)).toBe(false);
    expect(signInAvailable(state, provider, true)).toBe(status === "configured");
    expect(signInAvailable({ ...state, accountOpen: false }, provider, true)).toBe(false);
  }
});
