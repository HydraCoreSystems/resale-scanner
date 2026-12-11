import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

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
});
