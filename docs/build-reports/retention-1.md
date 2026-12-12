# Retention fixes, wave one: build report

Branch claude/retention-1, cut from origin v1-build at d32cc6f. Written December 10, 2026. Wave two is not started: the data answer below stops growth work.

## Step 0

1. Drift: none on the branch of record. One side branch exists, claude/ios-1-0-build-4, one commit ahead of v1-build (186b605, camera priming button text and an app.json line). It is the iOS build 4 work. It was not touched or merged.
2. Baseline at d32cc6f: typecheck clean across core, server and mobile. core 16, server 73, mobile 43 passing.
3. Data truth, production proof: NONE. The only production read available was GET /health on December 10, 2026 through a web fetch. It answered exactly {"ok":true}. The code before this branch returns that body whatever the configuration is, so it proves the server is up and nothing else. This build sandbox cannot reach the production host, and the Vercel connector in this session has no permission on the project. Every line below is therefore one of: unproved, unknown, or sample.

   1. Photo naming: unproved, treat as SAMPLE. No key value was ever shown set. Code picks SerpApi only when SERPAPI_KEY is set, otherwise a built in module that returns one of five canned items.
   2. Barcode naming: unproved. Code defaults to a real free lookup (UPCitemdb) when USE_MOCK_BARCODE is not 1. Nothing shows it ran in production.
   3. Sold prices: unproved, treat as SAMPLE. Code picks CompSniper only when COMPSNIPER_KEY is set, otherwise invented rows. The provider code has unverified notes on one endpoint and the price field types.
   4. Durable history: unknown. No record shows UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or the KV_REST_API pair) set.
   5. Google Play purchase verification: unknown, not proved. The December 6 server redeploy was never completed from this side. No record shows GOOGLE_PLAY_* values set.
   6. Sign in with Google on the server: unknown. Needs the December 6 server code live and GOOGLE_WEB_CLIENT_ID set. That variable was reported set on Vercel.

4. Growth work is stopped. Nothing in wave two was started.

## What changed, by area

1. Door. The sign in screen explains a build without a client ID in plain words with a next step. A "Look around first" screen shows one made up example answer, clearly labeled Sample data, with no server call, no scan used, no history and no purchase. It cannot affect quota or accounts, so there is nothing to join to an account later.
2. Build guard. The Android workflow stops before compiling when the repo variable GOOGLE_WEB_CLIENT_ID is empty or does not end in .apps.googleusercontent.com. scripts/verify-aab.sh now opens the app code inside the finished bundle and fails unless the Google client ID domain is present, the expected ID is present when given, and the Sample data labels are present. The ID is printed only as its first six characters plus the domain. scripts/test-verify-aab.sh covers these cases (32 checks, including a 20 MB bundle).
3. Versioning. Android versionCode is 2 (Play needs a higher code). versionName and the iOS build number are untouched. The AAB file name is now derived from app.json.
4. Health read. GET /health keeps ok true and adds provider, store, sign in and purchase state, plus purchasesOpen per store. No secret values, no user data. Tested with fake secrets present.
5. Sample data never sold as real. The sign in screen, the paywall benefit line and the loading line on the answer screen no longer claim real recorded sales. The real sold wording shows only when the server reports sold data live AND verified, which needs the desk to set SOLD_DATA_VERIFIED=1 after the hand checks below. Draft listing copy for the desk is in docs/drafts/2ndglance-listing-copy-draft.md. Not published.
6. Durability guard. In production, a configured purchase verifier with history only in memory is refused with 503 and grants nothing. The paywall reads purchasesOpen from the health read and closes the Buy and Restore buttons with a plain message before anyone is charged. Free scans keep working.
7. Purchases. The Google Play verification route and the app billing from the Android build are unchanged. Server grant once per store transaction is covered by tests, including a repeat of the same order. The app already finishes each purchase after the server accepts it (consumes the pack, acknowledges a plan).

## Counts at the end

1. core 16, server 87 (73 plus 14 new), mobile 54 (43 plus 11 new). Typecheck clean on all three.
2. Verify script tests: 32 passing.
3. Hosted bundle rebuilt in the six file shape and loaded from a clean copy of the six files: /health answered 200 with the new body.

## Finished bundle check (run 48533123212, saved in retention-1-verify.md)

1. Package com.gatheringmoss.resalescanner, versionCode 2, versionName 1.0.0, not debuggable, RECORD_AUDIO not declared, signed with the upload key (SHA-1 matches), AAB CHECK: PASS.
2. The Google web client ID IS now in the app code of the finished bundle (checked against the repo variable, printed masked). This is the defect the December 10 audit found in 1.0.0. The repo variable GOOGLE_WEB_CLIENT_ID is set, because the new guard step passed.
3. The bundle is 80,306,220 bytes, sha256 ee5b380e7cafe29c7f3daadc45cd4b946c67753e798c075998c71f747474d7da. It is a pull request build, so it is the merge of this branch into v1-build. Nothing was uploaded to Play.
4. Still open for this bundle: a real phone run, and the server it talks to must have the December 6 code live and the same client ID set.

## Hand check table for sold data (empty until real keys exist)

Record one entry per proof item, in this form: item, route (photo, barcode or typed), date checked, median shown, sale count, hand check result. No entries yet.

Procedure once the desk sets SERPAPI_KEY and COMPSNIPER_KEY: pick real items, scan each route, open the sale rows, confirm that rows open to real sales, compare the median to a hand count of the same sold listings, and correct the request or response shapes in providers/serpapi.ts and providers/compsniper.ts against what the vendors actually return. Record each item above. Only then set SOLD_DATA_VERIFIED=1.

## What the desk must set or check (names only, no values here)

1. GitHub repo variable GOOGLE_WEB_CLIENT_ID (Actions variable). The Android workflow now fails without it.
2. Vercel project resale-scanner-server, Production: GOOGLE_WEB_CLIENT_ID, SESSION_SECRET, UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN), GOOGLE_PLAY_PACKAGE_NAME, GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL, GOOGLE_PLAY_SERVICE_ACCOUNT_KEY, SERPAPI_KEY, COMPSNIPER_KEY. SOLD_DATA_VERIFIED=1 only after the hand checks.
3. Redeploy the server from the six file bundle on v1-build after this branch merges. Then read GET /health and save it dated in this folder.
4. Play Console: the service account has access to the app, license testers are set, the three products are Active.
5. Vendor accounts and any spend are Phil's call. No vendor cost per scan is known, so there is no price or free tier proposal.

## Not proved, and the one step that unblocks each

1. Sign in with Google end to end: the bundle now carries the client ID (proved above). Still needs the server redeployed with the new code and GOOGLE_WEB_CLIENT_ID set there, the two Android OAuth clients in Google Cloud, then a phone run.
2. Real sold data: needs vendor keys set, then the hand checks above.
3. Durable history after cold start and redeploy: needs the Upstash or KV values set, then /health showing store durable and a scan still present after a redeploy.
4. Paid purchase granted once, restore, reinstall: needs the Play service account chain, then a license tester run on a phone.
5. Real phone run (fresh install through reinstall restore): not done. No device or emulator was available here. Blocked on a phone and the steps above.
