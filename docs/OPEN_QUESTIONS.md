# Open questions for Lotus

Nothing here blocks the build. Each item says what the code does now.

## Needed before real data flows

1. **Where will the server run?** The app needs a hosted address in `EXPO_PUBLIC_API_URL`. A phone cannot reach localhost. Until then the app points at localhost and only works in the simulator.
2. **Free vendor accounts.** Per the rules I opened none. Keys needed: `SERPAPI_KEY`, `COMPSNIPER_KEY`. UPCitemdb works with no key on its free tier. Until keys exist, naming and sold data run on mock data and every screen shows a "Sample data" banner.
3. **Apple setup.** The app now carries the working identity `com.gatheringmoss.resalescanner` (iOS and Android; it may be renamed once before the store record is created). Still needed: the app record, Sign in with Apple, and three in app products created with these ids: `scanner.monthly`, `scanner.annual`, `scanner.pack25`. Set `APPLE_BUNDLE_ID` on the server to switch from dev sign in to real Apple token checks.
4. **Real purchase verification.** Built and tested against a private test certificate chain, not against real Apple data. The server verifies the signed transaction with Apple's App Store Server Library and confirms it with the App Store Server API. It answers 503 not configured until `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_P8`, `APPLE_BUNDLE_ID` and `APPLE_ROOT_CERTS_B64` are set (see `packages/server/ENV_VARIABLES.md`). The phone side uses expo-iap and has only been exercised with a test double. The first TestFlight purchase is the first real check of both. After the server accepts a purchase the app should call `purchases.finish?.(signedTransaction)` so the store closes it out.
5. **Terms and privacy links.** Apple expects both on the subscription screen. Add the addresses when they exist.
6. **App icon and splash.** Done: `apps/mobile/assets/icon.png` and `splash-icon.png`, with SVG sources in `assets/source`. Both will want a second look on a real phone, and a redo if the final name wants a wordmark.

## Vendor details I could not confirm from public docs

These are marked UNVERIFIED in the code comments. The first free tier call settles each one.

* SerpApi: the Lens parameter that accepts an uploaded `image_id`. The upload call itself (POST https://serpapi.com/image, field `image`, returns `image_id`, 500 KB, 10 minutes) is confirmed from their Image API page.
* UPCitemdb: API host, the `upc` query parameter name, and the response field names.
* CompSniper: that `/v1/research/sold` takes the same parameters as `/v1/scrape`, and the exact types of the price fields. The server calculates its own median and range, so the vendor summary is not used.
* SoldComps, the named second vendor: no request format found. Not written. Spec says to exercise both in the test basket, so one more provider file is needed once its docs are in hand.

## Defaults I chose

* **Selling fee 13.6%** and per order fee **$0.30 up to $10, else $0.40.** Read from eBay's selling fees page on Nov 6, 2026. The spec asked for this to be confirmed at build time. Both are shopper editable.
* **Shipping estimate $7.00 flat.** The spec says "a shipping estimate" with no figure. This is a placeholder, editable by the shopper. Better would be a per category guess. Needs a decision.
* eBay charges its fee on the total including shipping and sales tax. The code applies it to the median sold price only. That slightly understates fees on items where buyers pay shipping. Flagged, not changed.
* Verdict thresholds (10 dollars, 40 percent, 5 sales) and pricing (5 free, 9.99 with 100 scans, packs of 25 for 2.99, 79.99 yearly) are straight from the spec.

## Behavior decisions worth a look

* **One scan is charged when naming succeeds.** A vendor failure or a barcode not in the database refunds it. Typed words with no photo cost one scan too. Re pricing the same scan costs nothing, capped at 4 tries per scan.
* **Condition question.** The spec says to ask condition when the spread of sold prices is wide. The spread is only known after pricing, so the question appears on the answer screen as New or sealed / Used chips that narrow the sales and recompute. It is not on the confirm screen.
* **Look back.** 90 days first. If fewer than 5 clean sales, it retries at 365 days.
* **History opens saved results** without re pricing, so reopening a scan at the register costs nothing and needs no signal to the vendors.
* **No rate limiting beyond scan counts** and no abuse controls yet. Fine for TestFlight on one phone. Needed before launch.
* **Storage** is behind a `Store` interface. With the Upstash variables set it is durable; without them it is in memory and the server says so at startup. Read then write on one account is not atomic, so two phones on one account at the same instant could overwrite each other. Fine for TestFlight, to be revisited before launch.

## Design pass, Nov 7 2026

* **No Android preview build exists.** This workspace has no Android SDK and cannot download one (the SDK and Gradle hosts refuse the connection), and a cloud build service needs an account that nobody has opened. What I can show: the Android JavaScript bundle compiles with no errors, and `app.json` now has an Android package id, so the later build is a packaging step. The screenshots in `docs/design-pass` are the same screens rendered in a browser at iPhone size, not an Android device.
* **An Android review build would stop at sign in.** Sign in is Apple only by the spec, and Apple sign in does not exist on Android. Test builds show a dev sign in button, but a release style preview build would not. Someone has to decide what a reviewer on Android signs in with. I did not invent one.
* **Larger system text was not tested.** The verdict figures wrap to stacked columns by design, but I could not turn on a bigger text setting in the browser render.
* **Best value pill** is driven by the annual product id that the paywall already holds, so no data flow changed.
* **Display fix beyond the brief:** a negative profit now prints as -$5.39 instead of $-5.39. The Pass card shows it at 28 point, so the old format looked wrong. Math is untouched.
* **Header** is a small custom component instead of the native header so it can carry the one point bottom border. Back and Close are in the same place as before.
* **Check marks** on the paywall are drawn shapes, not a font glyph, so they look the same on every phone.
* **Text field on the Type sheet** uses the body text size inside the field box, since the 22 point bold treatment in the brief is meant for the money and percent fields.
* **Fonts** (Fraunces and Inter) load from packages bundled in the app, so nothing is fetched at run time. If a font file ever fails to load the app still opens in the system font.
