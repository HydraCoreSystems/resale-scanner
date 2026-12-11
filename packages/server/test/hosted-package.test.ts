import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync } from "node:fs";

const root = join(__dirname, "..", "..", "..");
const run = (...args: string[]) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 120000 });

describe("the hosted redeploy package (api/)", () => {
  it("was built from the current server source", () => {
    const r = run("scripts/build-vercel-bundle.mjs", "--check");
    expect(r.stdout + r.stderr).toMatch(/current source id/);
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
  it("refuses everything, invents nothing, and keeps purchases paused when its environment is incomplete", () => {
    const r = run("scripts/prove-redeploy.mjs");
    expect(r.status, r.stdout.split("\n").filter((l) => l.startsWith("FAIL")).join("\n")).toBe(0);
    expect(r.stdout).toMatch(/REDEPLOY PROOF: PASS/);
    expect(r.stdout).not.toMatch(/^FAIL/m);
  });
  it("routes every public path to the function in both vercel.json files, so the legal pages cannot 404 after a deploy", () => {
    for (const f of ["vercel.json", "packages/server/vercel.json"]) {
      const sources = (JSON.parse(readFileSync(join(root, f), "utf8")).rewrites as { source: string }[]).map((r) => r.source);
      for (const path of ["/health", "/privacy", "/terms", "/delete-account", "/v1/(.*)"]) expect(sources, f).toContain(path);
    }
  });
});
