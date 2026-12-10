# Retention wave one: AAB verify output

GitHub Actions run 48533123212 (Android Build (AAB), pull request 2, head commit 6676fffe6c601424e66650c9b6a2af79fe611397). A pull request run builds the merge of the head into v1-build, so this is the bundle the merge would produce. The run artifact is named 2ndglance-aab. The Google client ID is shown only as its first six characters and the domain.

```
== AAB file ==
file:    2ndglance-1.0.0-2.aab
bytes:   80306220
sha256:  ee5b380e7cafe29c7f3daadc45cd4b946c67753e798c075998c71f747474d7da
== Manifest ==
package:     com.gatheringmoss.resalescanner
versionCode: 2
versionName: 1.0.0
PASS  package is com.gatheringmoss.resalescanner (from app.json)
PASS  versionCode is 2 (from app.json)
PASS  versionName is 1.0.0 (from app.json)
PASS  not debuggable
== Permissions declared in the AAB ==
android.permission.ACCESS_NETWORK_STATE
android.permission.CAMERA
android.permission.INTERNET
android.permission.USE_BIOMETRIC
android.permission.USE_FINGERPRINT
android.permission.VIBRATE
com.android.vending.BILLING
com.gatheringmoss.resalescanner.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
PASS  RECORD_AUDIO is not declared
== Signature ==
PASS  jarsigner: jar verified
PASS  not signed with the debug key
signing certificate SHA-1: 5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94
PASS  signing certificate read
PASS  certificate matches the upload key SHA-1
== App code ==
PASS  Google client ID domain is present in the app code
PASS  the expected Google web client ID (479473....apps.googleusercontent.com) is in the app code
PASS  the Sample data and Not real sales labels are in the app code
== Result ==
AAB CHECK: PASS
```
