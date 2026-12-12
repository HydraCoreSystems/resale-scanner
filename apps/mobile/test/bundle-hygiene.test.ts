import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Bundle hygiene proved by the import graph, not by a folder name.
 *
 * The phone bundle is whatever the app/ and src/ files import, transitively. This walk starts at every route file in
 * app/ (expo-router adds those by file convention, so each one is an entry) and follows every relative import, every
 * dynamic import and the workspace package, then checks the reached files themselves. If test or tool code ever
 * reaches the phone, the walk reaches it and these tests fail.
 */

const MOBILE = join(__dirname, "..");
const APP = join(MOBILE, "app");
const REPO = join(MOBILE, "..", "..");

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const f = join(dir, n);
    return statSync(f).isDirectory() ? walk(f) : [f];
  });

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

/** Every import form the app uses: static, re-export, dynamic and require. */
const IMPORT_RE = /(?:^|[^.\w])(?:import|export)\s+(?:type\s+)?(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

function specifiersOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(IMPORT_RE)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** A relative or workspace import resolved to a real file on disk, or null for a package in node_modules. */
function resolveSpec(from: string, spec: string): string | null {
  if (spec.startsWith(".")) {
    const base = resolve(dirname(from), spec);
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}.mjs`, join(base, "index.ts"), join(base, "index.tsx"), join(base, "index.js")]) {
      if (existsSync(c) && statSync(c).isFile()) return c;
    }
    return null;
  }
  if (spec === "@rs/core" || spec.startsWith("@rs/core/")) {
    const tail = spec.slice("@rs/core".length).replace(/^\//, "");
    const base = tail ? join(REPO, "packages", "core", "src", tail) : join(REPO, "packages", "core", "src", "index.ts");
    for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
      if (existsSync(c) && statSync(c).isFile()) return c;
    }
  }
  return null;
}

/** The transitive import closure of the production entries. */
function reachable(): { files: string[]; packages: string[]; unresolved: string[] } {
  const roots = walk(APP).filter((f) => CODE.test(f));
  const files = new Set<string>();
  const packages = new Set<string>();
  const unresolved: string[] = [];
  const queue = [...roots];
  while (queue.length) {
    const f = queue.shift() as string;
    if (files.has(f)) continue;
    files.add(f);
    for (const spec of specifiersOf(readFileSync(f, "utf8"))) {
      const to = resolveSpec(f, spec);
      if (to) queue.push(to);
      else if (!spec.startsWith(".")) packages.add(spec);
      else unresolved.push(`${relative(MOBILE, f)} -> ${spec}`);
    }
  }
  return { files: [...files].sort(), packages: [...packages].sort(), unresolved };
}

const REACH = reachable();

describe("the phone bundle is the import graph of app/", () => {
  it("reaches a real set of files, and every relative import resolves", () => {
    expect(REACH.files.length).toBeGreaterThan(15);
    expect(REACH.files.some((f) => f.endsWith(join("app", "_layout.tsx")))).toBe(true);
    expect(REACH.unresolved).toEqual([]);
  });

  it("reaches no test file and no tool file", () => {
    const bad = REACH.files.filter((f) => {
      const rel = relative(MOBILE, f).split("\\").join("/");
      return rel.startsWith("test/") || rel.startsWith("tools/") || /\/(test|tools)\//.test(rel);
    });
    expect(bad).toEqual([]);
  });

  it("has exactly one purchase client: the store client, never the mock", () => {
    const reached = REACH.files.map((f) => relative(MOBILE, f).split("\\").join("/"));
    expect(reached).toContain("src/purchases.ts");
    expect(reached).toContain("src/purchases-client.ts");
    expect(reached).not.toContain("test/helpers/mock-purchase-client.ts");
    expect(reached.some((f) => f.includes("mock"))).toBe(false);
  });
});

describe("no unproved claim, price or dev code in any reached file", () => {
  // These must never exist anywhere in the app code, in any build. Claims that are only forbidden while the server
  // state is closed are checked against PAUSED_COPY in scan-gate.test.ts, not here: the same words are honest when
  // the doors are open.
  const BANNED = [
    "MockPurchaseClient",
    "localhost:8787",
    "example.invalid",
    "Test build",
    "Not real sales",
    "Dev sign in",
    "recorded sales", "recorded sale",
    "real sold prices",
  ];
  const lower = (s: string) => s.toLowerCase();
  // Comments do not ship in a Hermes bundle, so a note about a fee of $0.30 is not a price in the app.
  const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("has none of the banned text", () => {
    const hits: string[] = [];
    for (const f of REACH.files) {
      const text = readFileSync(f, "utf8");
      for (const bad of BANNED) if (text.includes(bad)) hits.push(`${relative(MOBILE, f)}: ${bad}`);
      if (lower(text).includes("best value")) hits.push(`${relative(MOBILE, f)}: best value`);
    }
    expect(hits).toEqual([]);
  });

  it("writes no fixed retail price in code: prices come from the store only", () => {
    const hits: string[] = [];
    for (const f of REACH.files) {
      // A price with cents, like $9.99 or $19.99. Cost fields and range text such as "$0 and $500" are not prices.
      if (/\$\d[\d,]*\.\d{2}/.test(withoutComments(readFileSync(f, "utf8")))) hits.push(relative(MOBILE, f));
    }
    expect(hits).toEqual([]);
  });

});

describe("Android permissions are blocked, not merely unused", () => {
  const cfg = JSON.parse(readFileSync(join(MOBILE, "app.json"), "utf8"));
  const android = cfg.expo.android;

  it("blocks every permission the app has no feature for", () => {
    for (const p of ["android.permission.ACCESS_NETWORK_STATE", "android.permission.VIBRATE", "android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT", "android.permission.RECORD_AUDIO"]) {
      expect(android.blockedPermissions).toContain(p);
    }
  });

  it("asks for no vibration, biometric or audio permission and records no audio", () => {
    expect(android.permissions).toContain("android.permission.CAMERA");
    for (const p of ["android.permission.ACCESS_NETWORK_STATE", "android.permission.VIBRATE", "android.permission.USE_BIOMETRIC", "android.permission.USE_FINGERPRINT", "android.permission.RECORD_AUDIO"]) {
      expect(android.permissions).not.toContain(p);
    }
    const camera = cfg.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-camera");
    expect(camera?.[1]?.recordAudioAndroid).toBe(false);
  });

  it("keeps versionCode 9 and ships no haptics package", () => {
    expect(android.versionCode).toBe(9);
    const pkg = JSON.parse(readFileSync(join(MOBILE, "package.json"), "utf8"));
    expect(Object.keys(pkg.dependencies)).not.toContain("expo-haptics");
    expect(Object.keys(pkg.devDependencies ?? {})).not.toContain("expo-haptics");
  });
});

describe("every screen that can spend or sell reads the server state first", () => {
  const screen = (rel: string) => readFileSync(join(MOBILE, rel), "utf8");
  const consults = (text: string) => /serverCheck\.recheck/.test(text);

  it("the scan screen (photo, barcode, typed) consults it", () => {
    expect(consults(screen("app/index.tsx"))).toBe(true);
  });
  it("the answer screen (which spends a scan on price) consults it", () => {
    expect(consults(screen("app/answer.tsx"))).toBe(true);
  });
  it("the paywall consults it", () => {
    expect(consults(screen("app/paywall.tsx"))).toBe(true);
  });
  it("the sign in screen consults it", () => {
    expect(consults(screen("src/SignIn.tsx"))).toBe(true);
  });
});
