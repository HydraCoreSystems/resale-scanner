# Android build 1: build report

Branch claude/android-build-1, pull request to v1-build. Written December 6, 2026.

This report is filled in as far as the build could be verified from the build sandbox. Two things were not possible there: building the AAB (the Android SDK and Google's maven are blocked) and reading a GitHub Actions run. The AAB facts and the verify output therefore come from the Android Build (AAB) workflow, which commits its own output to `docs/build-reports/android-build-1-verify.md` when it runs on this branch. Until that file exists, no AAB has been built or verified.

## Step 0: drift

* Origin v1-build was at d190f55 (November 7 design pass) and lacked the iOS build 3 work: placeholder bundle id, no expo-iap, no purchases-client.ts, localhost API URL, no Apple purchase verification.
* The local checkout sat on d190f55 with that work uncommitted. The desk committed it as dbe0df1 and sent it as a git bundle. The bundle verified, dbe0df1 is a fast forward of d190f55, a tree screen found no private keys, and it was pushed to origin v1-build without force.
* This branch is based on dbe0df1. The brief's files all match what the brief describes at that tip.

## Tests and typecheck (at the end of this build)

* core 16 passing, server 73 passing (42 before, 31 new), mobile 43 passing (20 before, 23 new). Total 132.
* Typecheck clean across core, server and mobile.
* scripts/test-verify-aab.sh: 23 checks passing.

## Sign in with Google

* Android uses Sign in with Google, chosen by platform at the sign in screen (`signInRoute`). iOS keeps Sign in with Apple, code path unchanged.
* The app asks Google for an ID token for the web client. The server (`POST /v1/auth/google`) verifies signature, issuer, audience and expiry against Google's published keys, and reads only the subject.
* A Google account is keyed on `googleSub` under its own store key (`rs:google:<sub>`). Apple accounts stay on `appleSub` and `rs:apple:<sub>`. There is no linking: a Google sign in creates and loads its own account with its own scan history and balances.
* The library is `@react-native-google-signin/google-signin` 17.0.0, loaded only on Android, and excluded from iOS autolinking in `apps/mobile/react-native.config.js` (checked with expo-modules-autolinking: listed for android, absent for ios).
* Fingerprint gate: LIFTED. Upload key SHA-1 5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94, alias 2ndglance-upload. No console route exists in the repo tooling (Google offers no API for Android OAuth clients), so the named list below is the deliverable.

### What the desk must create in Google Cloud Console

1. An Android OAuth client: package from `apps/mobile/app.json` (com.gatheringmoss.resalescanner), SHA-1 5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94.
2. A SECOND Android OAuth client for the same package carrying the Play app signing key SHA-1, once Play App Signing is set up. Google Play re-signs the app, so a build installed from Play carries the app signing key, not the upload key. With only the first client, sign in works on a sideloaded upload signed build and fails (DEVELOPER_ERROR) for real buyers.
3. A Web application OAuth client. Its client id is the value the server verifies tokens against and the value the app asks Google for a token for.
4. Set the web client id in three places: the server environment as GOOGLE_WEB_CLIENT_ID, the GitHub repo variable GOOGLE_WEB_CLIENT_ID (not a secret), and re-run the workflow so the app build carries it as EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.
5. The OAuth consent screen must be configured and published, or sign in is limited to test users.

## Google Play billing

* App: `purchases-client.ts` sends the Apple shape on iOS and the Google shape on Android, chosen by platform. Subscriptions carry the offer token Play requires (the plain base plan offer, never a trial offer). The scan pack is an in app product. Prices come from the store.
* The pack is consumed after the server accepts it, so it can be bought again. The balance credits from the server's verified answer. A restore that finds an owned, never consumed pack or an unacknowledged plan closes it out after the server accepts it. A pending Play purchase grants nothing and is not finished.
* Server: `POST /v1/purchases/google` verifies with the Google Play Developer API (purchases.productsv2 for the pack, purchases.subscriptionsv2 for plans, signed in as a service account). The grant uses the same once per order id logic as the Apple route. Active, grace period, and canceled but not yet expired subscriptions count as paid.
* Until the three Google Play values are set the route answers 503 and grants nothing. Google trouble (our credentials refused, 5xx, network) answers 502 and grants nothing.
* The Apple route and what iOS grants are unchanged.

### Environment values the desk must set on the Vercel project

* GOOGLE_WEB_CLIENT_ID
* GOOGLE_PLAY_PACKAGE_NAME (com.gatheringmoss.resalescanner)
* GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL
* GOOGLE_PLAY_SERVICE_ACCOUNT_KEY (the private_key from the service account JSON; literal backslash n is accepted)

Play Console side: the service account needs access to the app (View financial data, Manage orders and subscriptions), and the Google Play Android Developer API must be enabled in its Cloud project. The new server code must also be deployed to Vercel; the live server runs the iOS build 3 code until it is.

## Version and permissions

* app.json: version 1.0.0, android.versionCode 1. iOS build number untouched. The expo config version also becomes the iOS marketing version on the next iOS build, which is what the brief rules.
* RECORD_AUDIO removed. Nothing in the app records audio (no recordAsync, no microphone use; the camera takes photos and reads barcodes). Set through expo-camera `recordAudioAndroid: false` and `blockedPermissions`.
* SYSTEM_ALERT_WINDOW, READ_EXTERNAL_STORAGE and WRITE_EXTERNAL_STORAGE also blocked: Expo's template adds them, nothing in the app needs them, and Play asks about permissions it cannot see used.
* Read from a real `expo prebuild --platform android` of this tree: the app declares CAMERA, INTERNET, VIBRATE. Libraries add more at merge (for example com.android.vending.BILLING from expo-iap); the verify step lists the final set from the AAB itself.
* expo-iap is pinned to the Play store (`android.store: play`) so a release bundle cannot pick another store.
* Signing: a local config plugin (`apps/mobile/plugins/withAndroidReleaseSigning.js`) points the release build at the upload keystore when CI provides it. No secret is in the repo.

## Workflow

`.github/workflows/android-build.yml`, named Android Build (AAB). It checks the four secrets, runs typecheck and tests and the verify script's own tests, prebuilds, builds the signed AAB, runs `scripts/verify-aab.sh`, uploads the AAB and verify output as an artifact, and commits the verify output to `docs/build-reports/android-build-1-verify.md`. The verify script never pipes into grep -q (here strings everywhere) and has a test that fails if anyone adds one.

## Not verified from this sandbox

* No AAB has been built. No versionCode or versionName read back from an AAB. No signature check on a real bundle.
* No emulator or device run: no Sign in with Google, camera permission, photo, barcode, typed scan, answer screen, history or reopen on Android. The scan flow code is shared with iOS and unchanged, but it has not run on Android.
* The Google sign in library uses the legacy Google Sign-In SDK on Android, which Google has deprecated in favor of Credential Manager. It is the free option, and works today as far as known; its Credential Manager version is a paid license. No device has tested it.
* Play products do not exist yet, so no store call has been made and prices have not been seen.
* The live Vercel state (durable store, Apple purchase key values) could not be seen. See the first server check in the chat report.
