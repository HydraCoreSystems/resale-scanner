import { describe, expect, it } from "vitest";
import { EXAMPLE, dataCopy } from "../src/data-copy";
import { GoogleSignInFailure, googleIdToken } from "../src/google-signin";
import { UNKNOWN_STATE, fetchServerState, interpretHealth } from "../src/server-state";

const DASH = /[‒–—―]|--/;
const strings = (o: object): string[] => Object.values(o).flatMap((v) => (typeof v === "string" ? [v] : typeof v === "object" && v ? strings(v) : []));

describe("interpretHealth", () => {
  it("an older server that answers only ok gets the neutral wording and nothing is blocked", () => {
    const s = interpretHealth({ ok: true });
    expect(s.soldVerified).toBe(false);
    expect(s.purchasesOpen).toEqual({ apple: true, google: true });
    expect(s.known).toBe(false);
  });
  it("soldVerified is true only when the server says exactly true", () => {
    expect(interpretHealth({ providers: { soldVerified: true } }).soldVerified).toBe(true);
    expect(interpretHealth({ providers: { soldVerified: "true" } }).soldVerified).toBe(false);
    expect(interpretHealth({ providers: { sold: "live" } }).soldVerified).toBe(false);
  });
  it("purchases close only when the server says false for that store", () => {
    expect(interpretHealth({ purchasesOpen: { apple: true, google: false } }).purchasesOpen).toEqual({ apple: true, google: false });
    expect(interpretHealth({ purchasesOpen: {} }).purchasesOpen).toEqual({ apple: true, google: true });
  });
  it("garbage is unknown", () => {
    expect(interpretHealth(null)).toEqual(UNKNOWN_STATE);
    expect(interpretHealth("x")).toEqual(UNKNOWN_STATE);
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

describe("data copy", () => {
  it("before proof, no string claims real recorded sales", () => {
    const text = strings(dataCopy(false)).join(" ");
    expect(text).not.toMatch(/real sold|recorded sales|actually sold/i);
    expect(text).toMatch(/Sample data/);
  });
  it("after proof, the real sold wording is allowed", () => {
    expect(dataCopy(true).stepTwoLead).toMatch(/real sold prices/i);
  });
  it("no dash characters anywhere in the copy", () => {
    for (const s of [...strings(dataCopy(false)), ...strings(dataCopy(true)), ...strings(EXAMPLE)]) expect(s).not.toMatch(DASH);
  });
  it("the look around screen says its numbers are made up and that it uses no scans", () => {
    expect(EXAMPLE.banner).toMatch(/made up/i);
    expect(EXAMPLE.banner).toMatch(/no scans are used/i);
    expect(EXAMPLE.limits).toMatch(/cannot scan, save history or buy/i);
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
