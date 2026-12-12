import { describe, expect, it } from "vitest";
import { PRIVACY, TERMS } from "@rs/core";
import { createApp } from "../src/app";
import { DevIdentityVerifier, Sessions } from "../src/auth";
import { buildStatus } from "../src/health";
import { UnavailableBarcode, UnavailableNaming, UnavailableSold } from "../src/providers/unavailable";
import { FileStore } from "../src/store";
import { MockPurchaseVerifier } from "../src/subscriptions";

const DASH = /[\u2013\u2014]|--/;

async function buildApp(env: Record<string, string | undefined>, opts: { ready?: boolean } = {}) {
  const secrets = { SESSION_SECRET: "x".repeat(32), COMPSNIPER_KEY: "k", SERPAPI_KEY: "k", APPLE_BUNDLE_ID: "com.example.app", ...env };
  const ready = opts.ready !== false;
  const status = buildStatus(secrets as Parameters<typeof buildStatus>[0], ready, { hosted: true, sessionSecret: ready });
  const app = createApp({
    store: new FileStore(),
    naming: new UnavailableNaming(),
    barcode: new UnavailableBarcode(),
    sold: new UnavailableSold(),
    identity: new DevIdentityVerifier(),
    sessions: new Sessions("test-secret-test-secret-test-secret"),
    purchases: new MockPurchaseVerifier(),
    status,
  });
  return { app };
}

describe("public privacy, terms and deletion pages", () => {
  it("are served without sign in, use the app's words, and keep no dash characters", async () => {
    const { app } = await buildApp({});
    for (const path of ["/privacy", "/terms", "/delete-account"]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(200);
      const html = await res.text();
      expect(html).toContain("<html");
      expect(html).not.toMatch(DASH);
    }
    const priv = await (await app.request("/privacy")).text();
    for (const x of PRIVACY) expect(priv).toContain(x.head);
    const terms = await (await app.request("/terms")).text();
    for (const x of TERMS) expect(terms).toContain(x.head);
  });
  it("say scanning and purchases are paused when the desk has not verified them, and show the deletion path", async () => {
    const { app } = await buildApp({});
    const del = await (await app.request("/delete-account")).text();
    expect(del).toContain("Scanning is paused");
    expect(del).toContain("Purchases are paused");
    expect(del).toContain("Delete my account");
    expect(del).toContain("<form");
  });
  it("switch the request form off and say so while the server is not ready", async () => {
    const { app } = await buildApp({}, { ready: false });
    const del = await (await app.request("/delete-account")).text();
    expect(del).not.toContain("<form");
    expect(del).toContain("being set up");
  });
  it("say open only when the status says open", async () => {
    const { app } = await buildApp({ SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1", GOOGLE_PLAY_PACKAGE_NAME: "com.example.app", GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: "a@b.test", GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: "k" });
    const t = await (await app.request("/terms")).text();
    expect(t).toContain("Scanning is open.");
    expect(t).toContain("Purchases are open.");
  });
  it("name what deletion leaves and what export leaves out, and carry no buyer continuity promise", async () => {
    const { app } = await buildApp({});
    const del = await (await app.request("/delete-account")).text();
    expect(del).toMatch(/180 days/);
    expect(del).toMatch(/internal account identifier/);
    expect(del).toMatch(/up to 3 days/);
    expect(del).toMatch(/does not include feedback notes/);
    for (const path of ["/privacy", "/terms", "/delete-account"]) {
      const html = await (await app.request(path)).text();
      expect(html).not.toMatch(/already bought|keeps what they bought|no personal details|paused while the service is checked/i);
    }
    const priv = await (await app.request("/privacy")).text();
    expect(priv).toMatch(/Vercel/);
    expect(priv).toMatch(/Upstash/);
  });
});

describe("terms hand check wording", () => {
  it("says the data is not hand checked while scanning is paused, and drops that claim once scanning is open", async () => {
    const paused = await buildApp({});
    expect(await (await paused.app.request("/terms")).text()).toMatch(/not been checked by hand/);
    const open = await buildApp({ SOLD_DATA_VERIFIED: "1", PURCHASES_VERIFIED: "1", GOOGLE_PLAY_PACKAGE_NAME: "com.example.app", GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: "a@b.test", GOOGLE_PLAY_SERVICE_ACCOUNT_KEY: "k" });
    const t = await (await open.app.request("/terms")).text();
    expect(t).toContain("Scanning is open.");
    expect(t).not.toMatch(/not been checked by hand/);
  });
});
