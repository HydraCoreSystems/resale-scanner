# 2ndGlance store listing corrections, DRAFT for the desk. Not published.

Rewritten December 11, 2026 after the independent audit of versionCode 3. This draft makes no claim about sold data and names no price. The store shows prices. Claude cannot see or edit the live listing, so the corrections below are what the desk should check the live listing against.

SHORT DESCRIPTION (80 characters)

Photograph or scan an item and see whether the tag price leaves a profit.

FULL DESCRIPTION, TRUE TODAY

2ndGlance helps you decide at the shelf. Photograph an item, scan its barcode, or type a few words. The app works out the profit at the tag price after selling fees and shipping, and gives you a plain call: Buy, Close call, or Pass.

Prices come from a data service that lists past sales of similar items. They are estimates, not an appraisal or a promise.

Scans are offered while the service is running. The app tells you when scans or purchases are paused, and nothing is charged then.

LINES THAT STAY OUT UNTIL THE DESK RECORDS THE HAND CHECKS AND SETS SOLD_DATA_VERIFIED

1. Any line that says the app shows real sold prices, what an item actually sold for, or recorded sales.
2. Any line about the 5 free scans, scan packs or plans. Those are shown in the app only while the server says scanning and purchases are open.

LINES TO REMOVE FROM ANY LIVE LISTING NOW

1. Every dollar amount for the pack, monthly and yearly plans. The earlier draft carried fixed prices. The store sets the price and the app never states one.
2. "Sample data" notices. This build has no sample data on the phone at all, so there is nothing to disclose and no such line is needed.
3. Any claim that the app shows real sold prices.

SCREENSHOTS

1. The images in docs/design-pass are browser renders of invented items with invented numbers. They must not be used as store screenshots.
2. Store screenshots should be taken from the finished app on a phone with real data once real sold data is proved, and the sold data caption should stay off until then.
3. Until then, screenshots of the sign in screen (which shows "Scanning is paused" when the server is not verified), the camera screen, History and Settings are honest. A screenshot of an answer screen is not, unless every number in it is from a real scan.

PRIVACY POLICY, TERMS AND DELETION URLS

No live URL for any of these exists in any record in this repository, the build reports or the drafts, and none was proved live. The hosted server now serves three public pages from the same package as the API, using the same words as the app. They say plainly when scanning or purchases are paused:

1. https://resale-scanner-server.vercel.app/privacy
2. https://resale-scanner-server.vercel.app/terms
3. https://resale-scanner-server.vercel.app/delete-account

They are live only after the desk deploys the package. Until /privacy answers 200 on the live address, no listing may point at it. The remote proof script checks all three. The exact blocker for proving them myself: this session cannot reach that host (the network allowlist refuses it) and the Vercel connection returns 403 for this project.

A web address for account deletion is a Play requirement for apps that create accounts. The deletion page gives the in app path and a request form. The form cannot identify an account by itself, because accounts are keyed on a Google or Apple sign in and no name or email is kept, so a form message can ask for help but cannot complete a deletion. The desk should decide whether that meets Play's rule or whether a web sign in is needed. That is a policy question, not something the code settles.

DATA SAFETY AND ACCOUNT DELETION DECLARATION, TO MATCH WHAT THE CODE DOES, WITH THE SERVICE PAUSED

While scanning is paused the app sends no photo, barcode or typed words anywhere. Sign in, history, export, deletion and feedback work only against a server that reports ready. Declarations describe the app when open. Re check them if the Console asks about data collected in the current state.

1. Collected: an account number tied to Google sign in (no name or email is read); scan history (words, price results, tag price, call); purchase records; feedback notes kept up to 180 days when sent.
2. Photos: sent to SerpApi, then Google Lens, for one scan. Not stored in the account. Barcode numbers go to UPCitemdb. Item words go to the sold price data service.
3. Shared with the vendors above to provide the feature. Not sold, no ads.
4. Deletion: Delete my account in Settings removes the account and every saved scan. A purchase record with no personal details stays so one purchase cannot be claimed twice. Export my data returns everything kept. This works in code and in tests. It has not been proved on real Redis.
5. In transit: all traffic is HTTPS. At rest: stored in Upstash Redis once the desk sets it; unproved until then.
6. These answers should be re checked in the Play Console after the durable store and real deletion are proved. Do not submit on the strength of this draft alone.

VENDOR RETENTION, WHAT IS CONFIRMED AND WHAT IS NOT

1. SerpApi: its Image API page says an uploaded image expires after 10 minutes. It also describes a reduced retention mode for enterprise plans, which this project does not have. How long SerpApi keeps the search request and result is not stated on pages checked. Not confirmed.
2. Google Lens: receives the image from SerpApi. Its handling is set by Google. Not confirmed, and Google's own search privacy settings changed in 2026 to allow more media storage.
3. CompSniper: no privacy policy or retention terms were found. Not confirmed.
4. UPCitemdb: has a privacy policy (last updated January 2024) about its own site and account data. It does not state how long lookups are kept. Not confirmed.
The in app privacy text now says exactly this and no more. Vendor contracts are unverified and no vendor was contacted or paid.

STORE FACTS

Package: com.gatheringmoss.resalescanner. Product identifiers: scanner.monthly, scanner.annual, scanner.pack25.

PLAY CATALOG AND CONSOLE STATE, FOR THE DESK TO CHECK

1. The three products (scanner.monthly, scanner.annual, scanner.pack25) can stay as they are. The app shows no product and no price while purchases are paused, and never states a price of its own.
2. Existing subscribers and pack owners are not touched by anything in this build. Do not deactivate a plan an existing subscriber is on.
3. The listing text above makes no sold price promise and names no price. Screenshots must be new, from the finished app, and only of screens that show no scan numbers until real data is proved.
