# Hosted server redeploy package, versionCode 7 line

For the desk. Claude cannot deploy (the Vercel call was refused with 403 earlier), so this is the package and the proof that goes with it.

THE PACKAGE

1. Source branch: claude/audit-fix-2 (PR 4). Files: api/handler.js, api/_p0.js, api/_p1.js, api/_p2.js, api/_p3.js, plus vercel.json at the repo root. These are the files the project deploys today. Nothing else changes.
2. The package is built from packages/server/src by scripts/build-vercel-bundle.mjs. A test (packages/server/test/hosted-package.test.ts) fails if api/ was built from older source: run `node scripts/build-vercel-bundle.mjs --check`.
3. The hosted entry never imports sample data, development identity or mock purchases. A test unpacks the package and searches it for those names.
4. Do not connect Git to the project and do not create a new project.

LOCAL PROOF (run before deploying, needs only Node)

    node scripts/prove-redeploy.mjs

It unpacks api/handler.js the way Vercel does and runs it in three incomplete environments (nothing set; vendor keys and session secret but no durable store; durable store but no session secret). For each, every /v1 route must answer 503, /health must say hosted, not ready, no sample provider, purchases paused, and no response may contain sample item names. It also requires the three public pages (/privacy, /terms, /delete-account) to answer 200 with no dash characters, the deletion page to name the in app deletion path, and the request form to be off while the server is not ready. It prints the combined SHA 256 of the five files so the desk can confirm the deployed files are these files.

ENVIRONMENT CHECKLIST, NAMES ONLY (values are never written here)

Required or the server refuses every request except /health:
1. UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (KV_REST_API_URL and KV_REST_API_TOKEN are accepted as the same pair)
2. SESSION_SECRET (16 characters or more)

Sign in:
3. APPLE_BUNDLE_ID (Apple sign in and Apple purchases)
4. GOOGLE_WEB_CLIENT_ID (Google sign in; must be the same ID built into the Android app)

Data vendors. A missing one answers unavailable and the scan is refunded. Nothing is invented:
5. SERPAPI_KEY (item naming from photos)
6. COMPSNIPER_KEY (sold prices)
7. UPCITEMDB_USER_KEY (optional, barcode lookups work without it at the vendor's free limits)

Purchases. Missing ones leave the matching store unconfigured and purchases paused:
8. Google Play: GOOGLE_PLAY_PACKAGE_NAME, GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY
9. Apple: APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_KEY_P8, APPLE_ROOT_CERTS_B64 (APPLE_APP_ID is read when present)

Desk switches. Leave unset until the hand checks are recorded. Both must be exactly 1:
10. SOLD_DATA_VERIFIED: set only after real sold data is proved by hand (procedure in docs/build-reports/retention-1.md).
11. PURCHASES_VERIFIED: set only after the purchase chain is proved on a real device (buy, grant, restore, renewal, pack consumption).

Not for production: USE_MOCK_BARCODE, DATA_FILE, PORT. The hosted entry ignores sample modes.

WHEN PURCHASES OPEN

/health reports purchasesOpen true for a store only when ALL of these hold: that store's verifier values are all present, the store is durable, the server is ready, COMPSNIPER_KEY is set, SOLD_DATA_VERIFIED is 1 and PURCHASES_VERIFIED is 1. The phone app reads this. If /health is unreachable, old, or silent, the phone treats scans and purchases as closed. Existing buyers keep their balances, and Restore purchases stays available whenever the server is ready.

REMOTE PROOF (run by the desk right after it deploys)

    node scripts/prove-redeploy.mjs --remote https://resale-scanner-server.vercel.app

Only safe requests: reads, and unauthenticated writes that must be refused. It creates no account, spends no scan and stores nothing. It checks:
1. /health says hosted true (older builds do not), the store is durable or the server is refusing to run, and no provider is sample.
2. Every /v1 route refuses an unauthenticated probe, and none answers 200.
3. Sign in with the old development token and the old mock token is refused.
4. No response contains a sample item name.
With vendor keys missing, /health must show sold unavailable, and with SOLD_DATA_VERIFIED unset purchasesOpen must be false for both stores.

What the proof does not show: that a vendor key works, that Redis stores correctly under load, that Play accepts a purchase. Those need the hand checks and a real device.

ROLLBACK

The previous deployment stays in Vercel. Promote it back if the remote proof fails. Do not delete deployments or data.

ACCESS BLOCKER IN THIS SESSION, EXACT

1. mcp Vercel list deployments for project prj_eA6WwXLj0G93CcWbhohqlYI7326e in team team_x7AQ3B3o0PIapsNGMOmHr8Ar: 403 forbidden, "You don't have permission to list the deployment."
2. Reading the project environment list: 404 not_found, "Project not found."
3. Fetching the live /health through the Vercel tool: 404, the deployment could not be found or the connection cannot access it. The shell cannot reach the host either (agent proxy: connect_rejected, HTTP 403).
4. The one step needed: the person who owns the Vercel connection extends its authorization to team_x7AQ3B3o0PIapsNGMOmHr8Ar and the project resale-scanner-server, or the desk deploys the five api files itself. No Git connection and no new project.
Read back of /health from this session is therefore not possible. The desk's reading (only ok true) is the last known state.

UPDATE, LATER THE SAME DAY

1. vercel.json (root and packages/server) now also rewrites /privacy, /terms and /delete-account to the function. Without it those pages 404 after a deploy. The five api files are unchanged (bundle id 29fd6dce0529). vercel.json is part of the deploy.
2. The Vercel connection in this session reaches team gathering-moss with four projects, and resale-scanner-server is not one of them. See docs/deploy/hosting-route-log.md for every route tried and docs/deploy/data-safety-and-listing-package.md for the console package.

UPDATE, DECEMBER 12, 2026 (versionCode 7 line)

1. The package changed: api/handler.js id 8555e88f4c40 with api/_p0.js to api/_p3.js, plus root vercel.json. Deploy branch deploy/2ndglance-server must be refreshed from the commit named in docs/build-reports/audit-fix-4.md before the desk deploys.
2. /health now reports storeAnswered. ready is true only while a real write and read of one named key (rs:health, expires in 120 seconds) answers, checked at most once every 30 seconds when it answers and every 5 when it does not, with a 2.5 second bound. Remote proof checks that ready true comes with storeAnswered true.
3. /v1 purchase routes answer 503 while purchasesOpen is false for that store, so no receipt grants while health says closed.
4. Feedback is limited to 5 notes an hour per hashed network address and 120 an hour in all, counters in the store under rs:rl, no raw address kept.

UPDATE, DECEMBER 12, 2026 (versionCode 8, audit only)

1. Package id is now 5e5f03af43bb (api/handler.js, api/_p0.js to api/_p3.js, vercel.json). Deploy branch deploy/2ndglance-server carries it.
2. Server change: /v1/export pages by scan id, reports scanLimit 5000, scansIncluded and truncated. The terms page leaves out the hand check sentence once scanning is open.
3. The phone from this build opens nothing against a server that does not report storeAnswered true. Deploy before any phone test.
