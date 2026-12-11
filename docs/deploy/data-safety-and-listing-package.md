# Data safety, deletion and listing package, ready to apply (not applied, not submitted)

For the desk. Claude cannot see or change the Play console. Each item below is a line to type or a state to check. It matches the app text and the three pages the fixed server serves, and it is true while scanning and purchases are paused.

DATA SAFETY FORM

1. Does the app collect or share user data: yes.
2. Data collected: Personal info, User IDs: an account number tied to the Google or Apple sign in. Collected, not shared. Purpose: account management, app functionality. Required for the account.
3. Data collected: App activity: each scan result (item words, price results, tag price, the call). Collected, not shared. Purpose: app functionality. Kept while the account exists.
4. Data collected: Purchase history: store purchase records so a scan grant is given once. Purpose: app functionality, fraud prevention.
5. Data collected: Photos: only while scanning is open. Sent for item naming, not stored in the account. Mark as collected and shared with a service provider for app functionality. Mark it honestly: SerpApi and Google Lens retention is not confirmed (SerpApi says its uploaded image link expires after 10 minutes; its request retention was not found).
6. Data collected: Other user generated content: feedback notes, kept up to 180 days.
7. Not collected: name, email address, phone number, location, contacts, financial info other than the store purchase record, health data.
8. Encrypted in transit: yes. Users can request deletion: yes (see below). Not sold, no ads.
9. Third parties receiving data, only while scanning is open: SerpApi and Google Lens (photo), CompSniper (item words for sold prices), UPCitemdb (barcode number). CompSniper and UPCitemdb retention of queries: not found. State "not confirmed" in the console notes, never a number.

ACCOUNT DELETION DECLARATION

1. In app route: Settings, Delete my account. Present in this build. Enabled only when the server reports ready exactly true. Until then the app says why it is paused.
2. Web route: https://gatheringmoss.shop/pages/2ndglance-delete-account (published in the Shopify admin; the server copy at /delete-account exists only after a deploy). It states the in app route, says what stays (a purchase record with no personal details, feedback up to 180 days), and offers a message form that reaches the desk through the feedback route when the server is ready. It does not claim a web request can find an account. Accounts carry only a Google or Apple id, with no name or email, so the page says the deletion is finished in the app.
3. In the console, give that address in the Data deletion URL box only after the page answers 200. Until then leave the box empty and do not declare web deletion.
4. Deletion of partial data without deleting the account: not offered. Say no.

PRIVACY POLICY URL

https://gatheringmoss.shop/pages/2ndglance-privacy-policy (published in the Shopify admin, public reachability not yet read). Terms: https://gatheringmoss.shop/pages/2ndglance-terms. The server copies at /privacy and /terms exist only after a deploy.

LISTING CORRECTIONS

The full corrected listing text, the lines to remove and the screenshot rules are in docs/drafts/2ndglance-listing-copy-draft.md. Summary of what must be true before anyone presses submit:
1. No price in any line. The store prices only.
2. No sold price, recorded sales or profit promise while SOLD_DATA_VERIFIED is unset.
3. Screenshots only from a build that shows the paused states honestly, taken on a real phone after the redeploy. Any older screenshot with a sample item, a dollar plan price or a Best value badge is removed.
4. Catalog: scanner.monthly, scanner.annual and scanner.pack25 stay as they are. Purchases stay paused until PURCHASES_VERIFIED is set.

MINIMUM FUNCTIONALITY RISK (a fresh user today)

With the service paused a fresh user sees the app, the paused cards that say what is closed and why, the call settings and the legal text, and can do nothing core. Play can reject that as minimum functionality. The honest answers are: redeploy so the service can be ready, then record the hand checks for sold data, then set SOLD_DATA_VERIFIED. The app does not fake scans to avoid this. Do not submit for review while the service is paused.
