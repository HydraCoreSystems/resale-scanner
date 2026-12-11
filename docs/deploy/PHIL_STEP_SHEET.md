# One step for Phil's hand: get the fixed server onto resale-scanner-server

Written December 11, 2026 after every route in the repo and in Claude's access was checked (the checks are listed at the bottom). Everything else is ready. No new vendor, no spend, no new project, no Git connection.

WHY ONLY A HAND CAN DO IT

The Vercel connection Claude holds belongs to the account gatheringmossphil (team Gathering Moss, id team_x7AQ3B3o0PIapsNGMOmHr8Ar). That team holds four projects: gm-commerce, skrybix-webapp, gathering-moss-finance and gathering-moss-marketplace. The project resale-scanner-server is not among them, by name or by id, and the live address answers from somewhere this connection cannot see. So the project that serves the live address sits in a different Vercel account or team than the one the connection reaches. Claude may not create a project, so it stops here.

THE STEP (about ten minutes, one sitting)

Whoever owns the Vercel account that shows resale-scanner-server in its project list does this. If that is a different login than gatheringmossphil, use that login.

1. Sign in at vercel.com with the account that lists the project resale-scanner-server. Pick that team in the top left corner.
2. Tap the project resale-scanner-server, then the Deployments tab. The top row is the current production deployment. Leave it alone. It is the rollback.
3. Check what the project is built from: tap Settings, then Git. If it shows a connected repository, tell the desk which one and which branch (Production Branch). Do not change it. If it says nothing is connected, that matches what the desk expects.
4. Check Settings, then Environment Variables. Confirm these names exist (values stay hidden, never paste them anywhere): UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN), SESSION_SECRET, GOOGLE_WEB_CLIENT_ID, APPLE_BUNDLE_ID. Do NOT add SOLD_DATA_VERIFIED or PURCHASES_VERIFIED. Leave both unset.
5. Deploy the fixed files. Pick whichever the account already uses:
   a. If the project is Git connected: merge PR 4 (branch claude/audit-fix-2, head commit named in the release notes) into the Production Branch. Vercel builds it by itself. Do not connect Git if it is not connected.
   b. If it is not Git connected: from a computer with the Vercel command line signed in to that account, open a copy of branch claude/audit-fix-2 and run vercel deploy with the production flag from the repository root. It uploads api/handler.js, api/_p0.js to api/_p3.js and vercel.json. That is the same way the project is deployed today.
6. When the deployment shows Ready, copy its address and send it to the desk. Do nothing else.

WHAT THE DESK RUNS RIGHT AFTER (no secrets, nothing created)

1. node scripts/prove-redeploy.mjs with the remote option and the base address https://resale-scanner-server.vercel.app. It must print REDEPLOY PROOF: PASS.
2. Read /health. It must show hosted true, a durable store, no sample provider, scanning closed and purchases closed while the two switches are unset.
3. Open /privacy, /terms and /delete-account. Each must answer 200 and say Scanning is paused and Purchases are paused.

IF PROOF FAILS

In the Vercel project open Deployments, tap the three dots on the previous production row, and choose Promote to Production. Nothing is deleted.

WHAT THE FIX ALSO CHANGED

vercel.json now sends /privacy, /terms and /delete-account to the function. Before this commit only /health and /v1 reached it, so the three pages would have answered 404 even after a deploy. That was found in this round. A test now fails if any of those paths is missing from either vercel.json.

ROUTES CHECKED, ALL CLOSED TO CLAUDE

1. Vercel connection: lists one team and four projects, none is resale-scanner-server. Fetching the project by name and by id both answer 404. Fetching the live address through the connection answers 404 (not found for this connection). Creating a deployment needs a project the connection can see.
2. Git integration: the repository HydraCoreSystems/resale-scanner shows no deployment records, no deployment statuses and no Vercel check runs on the latest commits (read through the permitted GitHub paths; the hooks and deployments paths are blocked by the sandbox proxy, so a Git link on the Vercel side could not be read directly). The project has no Git connection on record, so no branch or merge triggers it. Connecting one is off limits.
3. Workflows in the repo: android-build.yml and android-release.yml only. Neither deploys to Vercel and the repo holds no Vercel token as a secret that Claude may read. Adding a deploy workflow would need a new secret, which means a new credential, so it was not done.
4. Shell: the live host is refused by the sandbox proxy, and the vercel command line is not installed here.
