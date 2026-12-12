# Permission gate for any 2ndGlance submission

Desk decision, December 12, 2026. No permission is removed in the versionCode 9 desk patch, and no paused build is submitted.

CAMERA comes from the expo-camera plugin and the Android permissions list in apps/mobile/app.json. BILLING comes with the expo-iap plugin. While scans and purchases are closed both are dormant, which the App Building Bible gate 11 stops in a submitted bundle. Blocking them in a paused candidate would only make a bundle that cannot do the core job either way, and the app stays unpublished until real vendor data is hand checked and Phil rules the spend, so there is no paused submission to dress up.

The gate is therefore tied to proved live paths, checked in the exact finished bundle before any submission:

1. CAMERA ships only in a bundle whose server state can open scans, with real phone proof of camera denial, photo and barcode on that bundle.
2. BILLING ships only with Google purchase verification configured and license tester proof of purchase, restore and renewal on that bundle.
3. If a future ruling ever asks for a paused submission, CAMERA and BILLING come out first, the expo-camera and expo-iap plugins are dealt with so they cannot put them back, and the finished manifest is dumped and read before anyone calls it clean. That change is reversible in app.json and the plugin list, and it is not made speculatively here.
4. allowBackup stays false, storeAnswered stays exactly true, and no hard coded plan price ships.
