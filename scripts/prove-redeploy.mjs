// Proves the hosted server package, two ways, with no secret values and no vendor calls.
//
//   node scripts/prove-redeploy.mjs            LOCAL. Unpacks api/handler.js exactly as Vercel would, in child
//                                              processes with chosen environments, and checks every refusal.
//   node scripts/prove-redeploy.mjs --remote https://resale-scanner-server.vercel.app
//                                              REMOTE. Run by the desk after it deploys. Only safe requests:
//                                              reads and unauthenticated writes that must be refused. No account is
//                                              created, no scan is spent, nothing is stored.
//
// Exit code 0 only when every check passes. Output has no secret values.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FORBIDDEN = ["Fiesta Ware", "Butterprint", "example.invalid", "MockSold", "MockNaming", "MockPurchaseVerifier", "DevIdentityVerifier"];
let failed = 0;
const ok = (m) => console.log(`PASS  ${m}`);
const bad = (m) => { failed++; console.log(`FAIL  ${m}`); };
const check = (cond, m) => (cond ? ok(m) : bad(m));

// Each probe is [method, path, body or null, headers]. The same list runs locally and remotely.
const PROBES = [
  ["GET", "/health", null, {}],
  ["GET", "/privacy", null, {}],
  ["GET", "/terms", null, {}],
  ["GET", "/delete-account", null, {}],
  ["GET", "/v1/me", null, {}],
  ["GET", "/v1/export", null, {}],
  ["GET", "/v1/scans", null, {}],
  ["POST", "/v1/scans/text", { words: "acme widget xw500" }, {}],
  ["POST", "/v1/scans/photo", { imageBase64: "AAAA", mime: "image/jpeg" }, {}],
  ["POST", "/v1/scans/barcode", { code: "012345678905" }, {}],
  ["POST", "/v1/purchases", { signedTransaction: "x" }, {}],
  ["POST", "/v1/purchases/google", { receipt: "x" }, {}],
  ["POST", "/v1/auth/apple", { identityToken: "dev:phil" }, {}],
  ["POST", "/v1/auth/google", { idToken: "dev:phil" }, {}],
  ["POST", "/v1/auth/apple", { identityToken: "mock:scanner" }, {}],
  ["DELETE", "/v1/me", { confirm: true }, {}],
];

function judge(label, results, expectReady) {
  const byKey = (m, p, i = 0) => results.filter((r) => r.method === m && r.path === p)[i];
  const health = byKey("GET", "/health");
  check(health?.status === 200, `${label}: /health answers 200`);
  const h = health?.json ?? {};
  check(h.hosted === true, `${label}: /health says hosted (a build that has no sample data at all)`);
  check(!JSON.stringify(h).includes('"sample"'), `${label}: /health reports no sample provider`);
  check(["live", "unavailable"].includes(h.providers?.naming) && ["live", "unavailable"].includes(h.providers?.sold), `${label}: naming and sold are live or unavailable, never sample`);
  check(h.purchasesOpen && h.purchasesOpen.apple === false || h.providers?.soldVerified === true, `${label}: purchases are paused unless the desk has verified sold data`);
  if (expectReady === false) {
    check(h.ready === false, `${label}: /health says not ready`);
    check(h.purchasesOpen?.apple === false && h.purchasesOpen?.google === false, `${label}: purchases are paused`);
    for (const r of results.filter((x) => x.path.startsWith("/v1/") && x.path !== "/v1/feedback")) {
      check(r.status === 503, `${label}: ${r.method} ${r.path} answers 503 while not ready (got ${r.status})`);
    }
  } else {
    for (const r of results.filter((x) => x.path.startsWith("/v1/") && x.path !== "/v1/feedback")) {
      check([400, 401, 403, 404, 405, 415, 422, 503].includes(r.status), `${label}: ${r.method} ${r.path} is refused (got ${r.status})`);
      check(r.status !== 200, `${label}: ${r.method} ${r.path} never answers 200 to an unauthenticated probe`);
    }
  }
  for (const page of ["/privacy", "/terms", "/delete-account"]) {
    const r = byKey("GET", page);
    check(r?.status === 200 && /<html/i.test(r.text ?? ""), `${label}: ${page} is a public page that answers 200`);
    check(!/[\u2013\u2014]/.test(r?.text ?? ""), `${label}: ${page} has no dash characters`);
  }
  const del = byKey("GET", "/delete-account")?.text ?? "";
  check(del.includes("Delete my account"), `${label}: the deletion page names the in app deletion path`);
  check(/Scanning is paused/.test(del) || expectReady !== false, `${label}: the deletion page says scanning is paused when it is`);
  if (expectReady === false) check(!del.includes("<form"), `${label}: the deletion request form is off while the server is not ready`);
  const everything = JSON.stringify(results);
  for (const f of FORBIDDEN) check(!everything.includes(f), `${label}: no response contains ${f}`);
}

function runLocal() {
  const handler = join(root, "api", "handler.js");
  const sha = createHash("sha256");
  for (const f of ["handler.js", "_p0.js", "_p1.js", "_p2.js", "_p3.js"]) sha.update(readFileSync(join(root, "api", f)));
  console.log(`package: api/handler.js and _p0.js to _p3.js, combined sha256 ${sha.digest("hex")}`);
  const child = `
    const h = require(${JSON.stringify(handler)});
    const probes = ${JSON.stringify(PROBES)};
    (async () => {
      const out = [];
      for (const [method, path, body, headers] of probes) {
        const res = await h[method](new Request("https://x.test" + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined }));
        let json = null, text = ""; try { text = await res.text(); json = JSON.parse(text); } catch {}
        out.push({ method, path, status: res.status, json, text: path.startsWith("/v1") || path === "/health" ? "" : text });
      }
      process.stdout.write("\\nRESULT:" + JSON.stringify(out) + "\\n");
    })().catch((e) => { console.error(String(e)); process.exit(2); });`;
  const scenarios = [
    ["empty environment (nothing set)", {}],
    ["session secret and vendor keys set but no durable store", { SESSION_SECRET: "x".repeat(32), COMPSNIPER_KEY: "k", SERPAPI_KEY: "k", APPLE_BUNDLE_ID: "com.example.app" }],
    ["durable store set but no session secret", { UPSTASH_REDIS_REST_URL: "https://127.0.0.1:9", UPSTASH_REDIS_REST_TOKEN: "t" }],
  ];
  for (const [label, env] of scenarios) {
    const r = spawnSync(process.execPath, ["-e", child], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8", timeout: 60000 });
    if (r.status !== 0) { bad(`${label}: the package did not run (${(r.stderr || "").slice(0, 200)})`); continue; }
    const line = (r.stdout || "").split("\n").find((l) => l.startsWith("RESULT:"));
    if (!line) { bad(`${label}: no result line`); continue; }
    judge(label, JSON.parse(line.slice(7)), false);
  }
}

async function runRemote(base) {
  const results = [];
  for (const [method, path, body, headers] of PROBES) {
    const res = await fetch(base.replace(/\/+$/, "") + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
    let json = null, text = ""; try { text = await res.text(); json = JSON.parse(text); } catch {}
    results.push({ method, path, status: res.status, json, text: path.startsWith("/v1") || path === "/health" ? "" : text });
  }
  const h = results[0].json ?? {};
  console.log(`remote health: hosted=${h.hosted} ready=${h.ready} store=${h.store} sold=${h.providers?.sold} soldVerified=${h.providers?.soldVerified} purchasesOpen=${JSON.stringify(h.purchasesOpen)}`);
  check(h.hosted === true, "the deployed server is the new hosted build (older builds do not report hosted)");
  check(h.store === "durable" || h.ready === false, "the store is durable, or the server refuses to run");
  check(h.ready !== true || h.storeAnswered === true, "ready true comes with storeAnswered true, a real store write and read just answered (builds before the round trip never report storeAnswered)");
  judge("remote", results, h.ready === false ? false : undefined);
}

const i = process.argv.indexOf("--remote");
if (i > -1) await runRemote(process.argv[i + 1] || "https://resale-scanner-server.vercel.app");
else runLocal();
console.log(failed === 0 ? "\nREDEPLOY PROOF: PASS" : `\nREDEPLOY PROOF: FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
