#!/usr/bin/env bash
# Tests for scripts/verify-aab.sh. No Android tools needed: the checks are fed text fixtures, including very long ones.
# Stress case from the CramJam fix: the answer sits at the START of a huge output, so grep -q would exit early.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=verify-aab.sh
source "$here/verify-aab.sh"

pass=0; failn=0
t() { # t <name> <command...>   expects the command to succeed
  local name="$1"; shift
  if "$@"; then pass=$((pass+1)); echo "ok    $name"; else failn=$((failn+1)); echo "FAIL  $name"; fi
}
tn() { # expects the command to fail
  local name="$1"; shift
  if "$@"; then failn=$((failn+1)); echo "FAIL  $name"; else pass=$((pass+1)); echo "ok    $name"; fi
}

MANIFEST='<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools" android:versionCode="1" android:versionName="1.0.0" package="com.example.app" platformBuildVersionCode="36">
  <uses-permission android:name="android.permission.CAMERA"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="com.android.vending.BILLING"/>
  <uses-permission android:name="android.permission.RECORD_AUDIO" tools:node="remove"/>
  <application android:debuggable="false" android:label="x"/>
</manifest>'

# --- the plain cases
t "package read"        test "$(manifest_package "$MANIFEST")" = "com.example.app"
t "versionCode read"    test "$(manifest_attr versionCode "$MANIFEST")" = "1"
t "versionName read"    test "$(manifest_attr versionName "$MANIFEST")" = "1.0.0"
tn "plain manifest is not flagged debuggable" is_debuggable "$MANIFEST"
t "debuggable caught"  is_debuggable '<application android:debuggable="true"/>'
perms="$(permissions_of "$MANIFEST")"
t "permissions listed"  test "$(printf '%s\n' "$perms" | wc -l)" -eq 3
tn "removed permission left out" has 'RECORD_AUDIO' "$perms"
VIB='<uses-permission android:name="android.permission.VIBRATE"/>'
t "vibrate permission is seen" has 'android\.permission\.VIBRATE' "$(permissions_of "$MANIFEST"$'\n'"$VIB")"
t "billing permission listed" has 'com\.android\.vending\.BILLING' "$perms"

t "jar verified accepted"  signature_verified $'  s = signature was verified\njar verified.\n\nWarning: x'
tn "unsigned refused"      signature_verified $'jar is unsigned.'
tn "not verified refused"  signature_verified $'jarsigner: java.lang.SecurityException'
t "debug key caught"       signed_with_debug_key 'Owner: C=US, O=Android, CN=Android Debug'
tn "upload key not debug"  signed_with_debug_key 'Owner: CN=Gathering Moss, O=Gathering Moss LLC'
t "sha1 read"              test "$(sha1_of $'Certificate fingerprints:\n\t SHA1: 5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94\n\t SHA256: AA')" = "5A:51:9D:39:9C:E7:99:40:D0:50:07:E4:37:D5:04:1F:1D:88:3C:94"

# --- stress: long signer output. "jar verified." is the FIRST line so a here string writer is still going when grep -q exits.
big="jar verified."$'\n'"$(head -c 3000000 /dev/zero | tr '\0' 'x' | fold -w 100)"
t "long signer output, answer first"  signature_verified "$big"
big2="$(head -c 3000000 /dev/zero | tr '\0' 'x' | fold -w 100)"$'\n'"jar verified."
t "long signer output, answer last"   signature_verified "$big2"
tn "long signer output, no answer"    signature_verified "$(head -c 3000000 /dev/zero | tr '\0' 'x' | fold -w 100)"

# --- stress: a manifest with thousands of permission lines and the version info on the first line
manybody="$(for i in $(seq 1 5000); do echo "  <uses-permission android:name=\"com.example.PERM_$i\"/>"; done)"
BIGM="$(sed '/<uses-permission android:name="android.permission.CAMERA"/q' <<< "$MANIFEST" | head -n 2)"$'\n'"$manybody"$'\n''<application android:debuggable="false"/></manifest>'
t "huge manifest, version found"   test "$(manifest_attr versionCode "$BIGM")" = "1"
t "huge manifest, package found"   test "$(manifest_package "$BIGM")" = "com.example.app"
t "huge manifest, all permissions listed" test "$(permissions_of "$BIGM" | wc -l)" -eq 5000
tn "huge manifest, not flagged debuggable" is_debuggable "$BIGM"

# --- repeat the long checks under a tight pipefail loop to catch intermittent SIGPIPE failures
n=0; for i in $(seq 1 10); do if signature_verified "$big"; then n=$((n+1)); fi; done
t "10 repeats of the long check all pass" test "$n" -eq 10

# --- app code checks (client ID domain present, expected ID present, truth labels present). Fixtures are plain files.
tmpd="$(mktemp -d)"
printf 'xx 123456789-abcdef.apps.googleusercontent.com qq' > "$tmpd/good.js"
printf 'xx nothing useful here' > "$tmpd/noid.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com See real sold prices' > "$tmpd/nolabels.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com MockPurchaseClient' > "$tmpd/mock.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com http://localhost:8787' > "$tmpd/local.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com Sample data Not real sales' > "$tmpd/sample.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com Based on sold listings' > "$tmpd/based.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com Test build, no price' > "$tmpd/testbuild.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com Our pack is only $4.99 today' > "$tmpd/price4.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com 19.99 dollars, or $19.99 for a pack' > "$tmpd/price19.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com prefix="$" and Between $0 and $500. Between $0 and $10,000.' > "$tmpd/glyph.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com https://example.invalid/api' > "$tmpd/example.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com best value pick' > "$tmpd/bestlow.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com BEST VALUE pick' > "$tmpd/bestup.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com Get a free scan today' > "$tmpd/freescan.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com You get 5 free scans in total. Free scans: 3.' > "$tmpd/honestfree.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com see real sold prices' > "$tmpd/realsold.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com mock sold data' > "$tmpd/mocksold.js"
printf 'xx 123456789-abcdef.apps.googleusercontent.com from recorded sales' > "$tmpd/recorded.js"
: > "$tmpd/empty.js"
t  "app code with the client ID passes"              app_code_checks "$tmpd/good.js" ""
t  "app code with the exact expected ID passes"      app_code_checks "$tmpd/good.js" "123456789-abcdef.apps.googleusercontent.com"
tn "app code without a client ID domain fails"      app_code_checks "$tmpd/noid.js" ""
tn "a different expected ID fails"                  app_code_checks "$tmpd/good.js" "999999999-zzzzzz.apps.googleusercontent.com"
tn "an unproved sold price claim fails"             app_code_checks "$tmpd/nolabels.js" ""
tn "the mock purchase client fails"                 app_code_checks "$tmpd/mock.js" ""
tn "a localhost address fails"                      app_code_checks "$tmpd/local.js" ""
tn "sample data labels fail"                        app_code_checks "$tmpd/sample.js" ""
tn "the sold listings basis claim fails"            app_code_checks "$tmpd/based.js" ""
tn "the test build price text fails"                app_code_checks "$tmpd/testbuild.js" ""
tn "a four dollar price fails, not only the three old ones" app_code_checks "$tmpd/price4.js" ""
tn "a nineteen dollar price fails"                  app_code_checks "$tmpd/price19.js" ""
t  "a dollar glyph and cent-less range copy pass"    app_code_checks "$tmpd/glyph.js" ""
tn "an example.invalid address fails"               app_code_checks "$tmpd/example.js" ""
tn "a lower case best value badge fails"            app_code_checks "$tmpd/bestlow.js" ""
tn "an upper case best value badge fails"            app_code_checks "$tmpd/bestup.js" ""
tn "a free scan promise fails"                      app_code_checks "$tmpd/freescan.js" ""
t  "the counted free scans copy the app ships passes" app_code_checks "$tmpd/honestfree.js" ""
tn "a real sold prices claim fails"                 app_code_checks "$tmpd/realsold.js" ""
tn "a mock sold claim fails"                        app_code_checks "$tmpd/mocksold.js" ""
tn "a recorded sales claim fails"                   app_code_checks "$tmpd/recorded.js" ""
tn "empty app code fails"                           app_code_checks "$tmpd/empty.js" ""
out="$(app_code_checks "$tmpd/good.js" "123456789-abcdef.apps.googleusercontent.com")"
tn "the full client ID is never printed"            has '123456789-abcdef' "$out"
t  "only the masked ID is printed"                  has '123456\.\.\.\.apps\.googleusercontent\.com' "$out"
# stress: a 20 MB bundle with the ID at the very start, read by a grep that stops at the first match
{ printf '123456789-abcdef.apps.googleusercontent.com '; head -c 20000000 /dev/zero | tr '\0' 'x'; } > "$tmpd/big.js"
t  "20 MB bundle, ID first"                         app_code_checks "$tmpd/big.js" "123456789-abcdef.apps.googleusercontent.com"
for bad_copy in 'Get free scans today' 'RECORDED SALES' 'Best-value' 'only 9.99 dollars'   'real  sold  prices' '$9.999' 'MockSold' 'MockNaming' '9 dollars and 99 cents'; do
  printf '%s %s\n' '123456789-abcdef.apps.googleusercontent.com' "$bad_copy" > "$tmpd/evasion.js"
  tn "rejects $bad_copy" app_code_checks "$tmpd/evasion.js" ""
done
# Hermes stores adjacent strings contiguously. These fixtures exercise the compiled string boundaries.
hermes="$here/../node_modules/hermes-compiler/hermesc/linux64-bin/hermesc"
printf '%s\n' 'print("fixture.apps.googleusercontent.com", "$", "9.999");' > "$tmpd/adjacent.js"
printf '%s\n' 'print("fixture.apps.googleusercontent.com", "$9.999");' > "$tmpd/hermes-price.js"
"$hermes" -emit-binary -out "$tmpd/adjacent.hbc" "$tmpd/adjacent.js"
"$hermes" -emit-binary -out "$tmpd/hermes-price.hbc" "$tmpd/hermes-price.js"
t  "separate Hermes strings do not form a fixed price" app_code_checks "$tmpd/adjacent.hbc" ""
tn "a fixed price in one Hermes string fails" app_code_checks "$tmpd/hermes-price.hbc" ""
rm -rf "$tmpd"

# --- the rule itself: no grep -q on the receiving end of a pipe anywhere in the verify script
tn "no pipe into grep -q in verify-aab.sh" bash -c "grep -En '\\|[[:space:]]*grep[[:space:]]+-[A-Za-z]*q' '$here/verify-aab.sh' | grep -v '^[0-9]*:[[:space:]]*#' | grep -q ."

echo
echo "passed: $pass  failed: $failn"
[ "$failn" -eq 0 ]
