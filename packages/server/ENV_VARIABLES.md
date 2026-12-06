# Server environment variables added in the finish round

Append the block below to `packages/server/.env.example` (that file was not part of the attached source, so it was not edited here).

```
# Durable store (Upstash Redis free tier, reached over REST). Leave both empty to run on the in memory store.
# When empty, the server logs at startup: "Store: IN MEMORY ... will NOT persist".
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
# Accepted instead of the two above when the Vercel marketplace integration sets them.
KV_REST_API_URL=
KV_REST_API_TOKEN=

# Apple in app purchase verification. Set at store time. Until all of the required ones are set,
# POST /v1/purchases answers 503 "not switched on" and grants nothing.
APPLE_IAP_KEY_ID=          # required. Key ID of the In-App Purchase key from App Store Connect
APPLE_IAP_ISSUER_ID=       # required. Issuer ID from the same Keys page
APPLE_IAP_KEY_P8=          # required. Contents of the .p8 file. Literal \n sequences are accepted for line breaks
APPLE_BUNDLE_ID=           # required. com.gatheringmoss.resalescanner for now (working identity)
APPLE_ROOT_CERTS_B64=      # required. Apple root certificate(s), DER, base64, comma separated. See below
APPLE_APP_ID=              # optional until launch. Numeric Apple ID of the app record. Only Production receipts need it
```

## Notes

* `APPLE_ROOT_CERTS_B64` and `APPLE_APP_ID` are two additions beyond the four variables in the brief. Apple's verification flow needs Apple's root certificate to check the signature chain, and Apple's server library will not verify Production receipts without the app's numeric id. TestFlight and sandbox receipts verify without `APPLE_APP_ID`.
* Get the roots from https://www.apple.com/certificateauthority/ (Apple Root CA G3 is the one that signs StoreKit 2 receipts; adding Apple Root CA G2 as well does no harm). Convert each: `base64 -i AppleRootCA-G3.cer | tr -d '\n'`. Join several with commas. This workspace could not reach apple.com, so no Apple certificate was used or bundled; the tests use a private test root.
* Nothing here is read from a file, so it works on the Vercel free tier with no file bundling.

# Android: Sign in with Google and Google Play (added in the Android build)

```
GOOGLE_WEB_CLIENT_ID=                 # Web application OAuth client id. Server checks Google ID tokens against it
GOOGLE_PLAY_PACKAGE_NAME=             # com.gatheringmoss.resalescanner
GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL=    # service account email
GOOGLE_PLAY_SERVICE_ACCOUNT_KEY=      # service account private key (PEM). Literal \n sequences are accepted
```

* Production (APPLE_BUNDLE_ID set): with `GOOGLE_WEB_CLIENT_ID` missing, `POST /v1/auth/google` answers 503 and signs nobody in. With any of the three Google Play values missing, `POST /v1/purchases/google` answers 503 and grants nothing. Startup logs say which.
* Local development (no APPLE_BUNDLE_ID and no Google values): `dev:<name>` tokens and mock purchases work on the Google routes too.
* A Google account is keyed on the Google subject under its own key (`rs:google:<sub>`). It is never the same account as an Apple one.
* Play Console must grant the service account access to the app (View financial data and Manage orders and subscriptions), and the Google Play Android Developer API must be enabled in the Google Cloud project that owns the service account.
