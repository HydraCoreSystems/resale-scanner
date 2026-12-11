2ndGlance audit fix build report, December 11, 2026

This report is written by the builder. The builder does not grade this fix. The exact bundle below is for the independent audit, by hash.

IDENTITY OF THE BUNDLE

1. Commit built: 81ec5a6129978a689556aa7ae11ed2eb9cebfb15 on branch claude/audit-fix-1 (draft PR 3 into v1-build, not merged).
2. Workflow: Android Build (AAB), run 48799579988, job 150033692429, succeeded.
3. File: 2ndglance-1.0.0-3.aab
4. Size: 80,321,111 bytes
5. SHA 256: e1edeb8d600b6af85c554857ff4ce52f70d4d16daf33fb298fc196f928cb5212
6. Package com.gatheringmoss.resalescanner, versionCode 3, versionName 1.0.0, not debuggable.
7. Signature: jar verified, not the debug key, certificate SHA 1 matches the upload key 5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94.
8. Permissions in the AAB: ACCESS_NETWORK_STATE, CAMERA, INTERNET, VIBRATE, com.android.vending.BILLING and the app's own dynamic receiver permission. No RECORD_AUDIO, no biometric or fingerprint permission.
9. Verify output ended AAB CHECK: PASS. The Google web client ID domain and the expected ID (printed masked, first six characters) are in the app code. No fixed store price and no Best value badge in the app code. The Sample data and Not real sales labels are in the app code.
10. The workflow step that commits the verify output was skipped on this run, so the verify output lives in the job log and the run artifact, not in this folder.
11. Published as release tag 2ndglance-android-1.0.0-vc3 through android-release.yml (request file .github/release-requests/2ndglance-android-1.0.0-3.env). The release job rechecks name, size and SHA 256 against the request file before it publishes. The earlier release 2ndglance-android-1.0.0 (versionCode 1) is untouched.

TEST COUNTS (reconciled from actual output)

The server count in the last progress message was stated two ways. The actual count is 123. It was 122 before one more test was added that unpacks the built hosted bundle and checks it for sample data. CI and a local rerun agree.

1. Core: 28 passed (2 files). Run in CI and locally.
2. Server: 123 passed (8 files). Run in CI and locally.
3. Mobile: 73 passed (3 files). Run in CI and locally.
4. Verify script tests (scripts/test-verify-aab.sh): 32 passed. Run locally only. CI runs verify-aab.sh itself on the real bundle, not its test file.
5. Typecheck clean in core, server and mobile. Run in CI and locally.
6. Total unit tests in the three packages: 224.
7. Comp cleaner labeled set: 34 titles, 11 should keep, 23 should drop, precision 1.000, recall 1.000. This set is hand written by the builder and the fixtures are synthetic. It proves the cleaner logic against the author's own examples. It is not a measure against real sold data.

RUN VERSUS ONLY READ

Run:
1. All unit tests and typechecks listed above.
2. The finished AAB check in CI (manifest, permissions, signature, strings in the app code).
3. Unpacking the built hosted server files api/_p0.js to _p3.js and searching them. No Fiesta Ware, Butterprint, example.invalid, dev:phil, mock:scanner, MockSold, MockNaming, MockPurchaseVerifier or DevIdentityVerifier. A test now holds this.

Only read or reasoned from source and docs:
1. Vendor behavior. CompSniper, SerpApi and UPCitemdb parsers are tested against fixtures hand written from field names in vendor docs. No live call was made. No vendor spend.
2. The Redis compare and set script for account revisions. It is tested against a JavaScript test double that re implements it. It has never run on a real Redis or Upstash.
3. Google Play purchase verification paths, including pending payments. Tested with a fake Google client only.
4. The built Hermes bundle inside the AAB was checked by string search in the verify script, not by running it.

NOT RUN, NOT PROVED

1. Real phone proof. The core job (scan, price from real sold data, verdict, save) has not been run on a phone with this bundle. A green build is not phone proof.
2. Real sold data in production. No live vendor key was exercised, so real sold data cannot be proved here. Under the stop rule, growth work stays stopped until it is proved. A key being set is not data proof.
3. The hosted server at https://resale-scanner-server.vercel.app has NOT been redeployed with these changes. Claude's session is refused (403). The desk handles the redeploy from api/ on this branch. Until then production still runs the older code.
4. Production durable storage. Required values: the durable store address and token, SESSION_SECRET of 16 or more characters, the vendor keys, the Google client ID and Google Play service account, all by name only. Missing values make the server answer 503 and refuse to run, by design. Whether they are set in Vercel was not checked by value.
5. Play license tester flow for monthly, annual, pack, pending payment, restore, consumption, acknowledgement and a second pack. Not run.
6. Play real time developer notifications (refunds, revocations, renewals pushed by Google). Not built. Renewals are rechecked when the app launches and when the paywall opens, and refunds appear only through that recheck.
7. Binding a purchase to an account with an obfuscated account id. Not done. A global transaction ledger stops one purchase token being claimed by two accounts, which is weaker.
8. Vendor retention terms for SerpApi, CompSniper and UPCitemdb are not confirmed. The in app privacy text says so.
9. Web URLs for privacy policy, terms and support do not exist anywhere in the repo, so none were invented. These are in app screens. The Play Console data safety and account deletion declarations need review against the real deployment before submission.
10. The independent audit of this exact bundle has not happened. It gates submission. iOS build 4 (branch claude/ios-1-0-build-4, 186b605) was not touched.

FIX LIST TRACE

Grade 1

1.1 Sign in door. The workflow now fails if the Google web client ID is not set. The verify script checks the ID is in the app code (masked). Real phone sign in is NOT proved.
1.2 Mock fallback in production. The hosted entry never imports mocks. Missing vendor keys use Unavailable providers that answer 503 and refund the scan. Missing durable store or session secret makes /v1 answer 503. Tested at the route seam and by unpacking the bundle.
1.3 Play purchase chain. Pending payments return 202 with a message. Cancelled stays 400. Purchases are finished client side after the server accepts them. Not proved against real Google.
1.4 Durability. Account writes are revision checked with retry. A global transaction ledger. Real account deletion, export, paged history. Logic tested. Not proved on real Redis.
1.5 One median. The phone now uses the server statistics for the any condition view. A 240 row case shows the same number on server and phone. Tested.
1.6 Comp cleaner. Rewritten. Requires brand and model, handles lots, quantities, bundles, accessories, variants, parts and duplicates. Labeled set above.
1.7 Vendor row parsing. Non USD, negative, zero, out of range, future and old dates rejected; best offer without an accepted price rejected. Tested on synthetic fixtures.
1.8 Renewals. Owned purchases are synced on launch, sign in and paywall entry. Session revocation through sign out of every device.
1.9 Charge only for value. Spend first, refund on vendor failure, no solid photo match, thin or zero sales. A refunded scan that later prices solid is charged then. Tested.
1.10 Money math. Buyer shipping and other costs added to settings. Fee computed on median plus buyer shipping. Result is labeled an estimate. Tested.
1.11 Vendor contracts and the 240 row first page. Row limit is explicit, the app says when more may exist, timeouts of 12 seconds on vendors and 30 seconds in the app. Contracts themselves are unverified.

Grade 2

2.1 Listing claims reworded. Based on sold listings from a data service, not an appraisal.
2.2 Sample scans are excluded from history and from real totals.
2.3 Thin and zero sales states designed, with "No scan was used".
2.4 Paywall has loading, error and retry states, and a pending payment card. No hard coded prices; store prices only. Test builds show "Test build, no price".
2.5 Free and monthly promises corrected: 5 free scans in total, they do not renew. 100 scans per 30 day window on subscription. Packs do not expire.
2.6 Privacy, terms, feedback, export and delete my account are inside the app.
2.7 Biometric permissions blocked in app.json and checked in the bundle.
2.8 Export, atomic writes, paged history.
2.9 Camera denied screen has Continue, a link to phone settings, and History, Settings and Scans buttons. Request timeouts added.
2.10 Settings validation with ranges and messages; empty never becomes zero; saved settings sanitized on load.
2.11 Evidence rows are tappable (https links only). Unknown condition stays unknown.
2.12 Ledger rows labeled. Revocation through sign out everywhere. Binding by obfuscated account id NOT done (see above).

Grade 3

3.1 Words messages bounded (3 to 120).
3.2 Save and delete failures are shown with retry instead of swallowed.
3.3 Camera button copy changed from "Allow camera".
3.4 Best value badge removed and checked in the bundle.
3.5 Feedback route works signed out.
3.6 Typed scans have kind text. Image bytes are validated by magic number (415 otherwise). Mock prices removed from the app bundle; sample names removed from the hosted bundle.

INVENTION

No invented names or sold prices remain in the hosted bundle. In the phone app, sample data exists only for a test build, is labeled Sample data and Not real sales, is kept out of history and out of totals, and is never shown as recorded sales.

NEXT, FOR THE DESK

1. Audit the bundle by SHA 256 above.
2. Redeploy the hosted server from api/ on branch claude/audit-fix-1 once the production values exist.
3. Run the phone proof and the Play license tester flow with real vendor keys. Until real sold data is proved in production, growth work stays stopped.
