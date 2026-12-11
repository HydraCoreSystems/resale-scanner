#!/usr/bin/env bash
# Verifies a finished Android App Bundle and prints "AAB CHECK: PASS" only when every check passes.
#
# Usage: scripts/verify-aab.sh path/to/app.aab
#
# Needs on PATH or by env: java, jarsigner, keytool, and a bundletool jar at $BUNDLETOOL_JAR.
# Expected values are read from apps/mobile/app.json, never typed here:
#   package, versionName (expo.version), versionCode (expo.android.versionCode).
# Optional: EXPECTED_UPLOAD_SHA1 (colon separated) pins the signing certificate to the upload key.
# Optional: EXPECTED_GOOGLE_WEB_CLIENT_ID. When set, the app code in the bundle must contain exactly that value.
#           It is never printed in full, only its first six characters and the Google domain.
#           With or without it, the Google client ID domain must be present in the app code.
#
# RULE (CramJam runs 1 and 2 failed on this): never pipe command output into grep -q. grep -q exits on the first
# match, the writer gets SIGPIPE, and under pipefail a good bundle reads as a failed run. Every grep below is fed
# with a here string or a file. scripts/test-verify-aab.sh enforces this and stress tests it with long output.
set -euo pipefail

# ---------- pure checks. Each takes the text to look at as an argument and uses here strings only ----------

has() { # has <regex> <text>   true when the regex matches somewhere in the text
  local re="$1" text="$2"
  grep -Eq -- "$re" <<< "$text"
}

manifest_attr() { # manifest_attr <attr> <manifest text>   first value of android:<attr>="..." on the manifest tag
  local attr="$1" text="$2" line
  line="$(grep -Em1 -- "<manifest" <<< "$text" || true)"
  # The manifest tag can span lines in the dump, so fall back to scanning the whole text.
  local scope="$line"
  if ! has "android:${attr}=" "$scope"; then scope="$text"; fi
  local m
  m="$(grep -Eom1 -- "android:${attr}=\"[^\"]*\"" <<< "$scope" || true)"
  m="${m#*=\"}"
  printf '%s' "${m%\"}"
}

manifest_package() { # package is a plain attribute, not an android: one
  local text="$1" m
  m="$(grep -Eom1 -- 'package="[^"]*"' <<< "$text" || true)"
  m="${m#*=\"}"
  printf '%s' "${m%\"}"
}

permissions_of() { # one permission name per line, sorted, unique. Removed ones (tools:node="remove") are left out.
  local text="$1" out
  out="$({ grep -E -- '<uses-permission' <<< "$text" || true; } | { grep -v -- 'tools:node="remove"' || true; } | { grep -Eo -- 'android:name="[^"]*"' || true; })"
  [ -n "$out" ] || return 0
  sed -e 's/^android:name="//' -e 's/"$//' <<< "$out" | sort -u
}

is_debuggable() {
  has 'android:debuggable="true"' "$1"
}

signature_verified() { # the jarsigner -verify output says the bundle is signed and intact
  has '^jar verified' "$1" && ! has 'jar is unsigned' "$1"
}

signed_with_debug_key() {
  has 'CN=Android Debug' "$1"
}

sha1_of() { # first SHA1 fingerprint in keytool -printcert output
  local m
  m="$(grep -Eom1 -- 'SHA1: *([0-9A-F]{2}:){19}[0-9A-F]{2}' <<< "$1" || true)"
  m="${m#SHA1:}"
  printf '%s' "${m# }"
}

file_has() { # file_has <literal> <file>   true when the literal text is somewhere in the file. Reads the file, no pipe.
  grep -aqF -- "$1" "$2"
}

file_has_re() { # file_has_re <regex> <file>   case insensitive regex match somewhere in the file. Reads the file, no pipe.
  grep -aqEi -- "$1" "$2"
}

GOOGLE_DOMAIN=".apps.googleusercontent.com"

masked_client_id() { # first six characters, then the Google domain. The rest is never printed.
  local id="$1"
  printf '%s...%s' "${id:0:6}" "$GOOGLE_DOMAIN"
}

# Hermes packs adjacent strings without separators. Check each declared string so a range ending in
# "$10,000." followed by a CSS value starting with "00px" cannot masquerade as a retail price.
hermes_strings() {
  local file="$1" compiler
  compiler="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc"
  (
    set -o pipefail
    "$compiler" -b -dump-bytecode "$file" |
      awk '/^Global String Table:$/ { table=1; next } table && /^$/ { table=0 } table { print; count++ } END { if (!count) exit 1 }'
  )
}

# app_code_checks <js bundle file> <expected client id or empty>   prints PASS and FAIL lines, returns 1 on any FAIL
app_code_checks() {
  local f="$1" want="${2:-}" rc=0
  if [ ! -s "$f" ]; then printf 'FAIL  %s\n' "app code bundle is empty or unreadable"; return 1; fi
  if file_has "$GOOGLE_DOMAIN" "$f"; then
    printf 'PASS  %s\n' "Google client ID domain is present in the app code"
  else
    printf 'FAIL  %s\n' "Google client ID domain is NOT in the app code. Sign in with Google cannot work in this build."; rc=1
  fi
  if [ -n "$want" ]; then
    if file_has "$want" "$f"; then
      printf 'PASS  %s\n' "the expected Google web client ID ($(masked_client_id "$want")) is in the app code"
    else
      printf 'FAIL  %s\n' "the expected Google web client ID ($(masked_client_id "$want")) is NOT in the app code"; rc=1
    fi
  fi
  # Fixed store prices must never be in the app code. Prices come only from the store. A store price is dollars and
  # cents ($4.99, $19.99), in any amount, not just the three that were checked before. The settings copy the app ships
  # names ranges without cents ("Between $0 and $500.", "Between $0 and $10,000."), so a plain dollar sign or a round
  # number is not a price and does not fail this check.
  local price_re='(\$[[:space:]]*[0-9][0-9,]*\.[0-9]{2}|[0-9][0-9,]*\.[0-9]{2,}[[:space:]]+dollars?\b|[0-9][0-9,]*[[:space:]]+dollars?[[:space:]]+(and[[:space:]]+)?[0-9]+[[:space:]]+cents?\b)'
  local price_input="$f" decoded=""
  if [ "$(od -An -tx1 -N8 "$f" | tr -d '[:space:]')" = c61fbc03c103191f ]; then
    decoded="$(mktemp)"
    if ! hermes_strings "$f" > "$decoded"; then
      rm -f "$decoded"
      printf 'FAIL  %s\n' "could not read the Hermes string table"
      return 1
    fi
    price_input="$decoded"
  fi
  if file_has_re "$price_re" "$price_input"; then
    printf 'FAIL  %s\n' "a fixed store price is in the app code"; rc=1
  else
    printf 'PASS  %s\n' "no fixed store price is in the app code"
  fi
  if [ -n "$decoded" ]; then rm -f "$decoded"; fi
  if file_has_re 'best[[:space:]-]+value' "$f"; then
    printf 'FAIL  %s\n' "the Best value badge is still in the app code"; rc=1
  else
    printf 'PASS  %s\n' "no Best value badge in the app code"
  fi
  # Claims and test code that must not ship while real sold data, the purchase chain and durable storage are unproved.
  # The literal list stays case sensitive on purpose: the app ships an honest sentence, "The server sent sample data",
  # which a case insensitive "Sample data" check would wrongly fail.
  local bad
  for bad in "MockPurchaseClient" "localhost:8787" "example.invalid" "Test build, no price" "Sample data" "Not real sales" "Dev sign in" "dev:phil" "Example only" \
             "See real sold prices" "real sold prices" "actually sold for" "from recorded sales" "recorded sales" "Based on sold listings" "mock sold" "Buying is not open yet"; do
    if file_has "$bad" "$f"; then
      printf 'FAIL  %s\n' "forbidden text is in the app code: $bad"; rc=1
    fi
  done
  if file_has_re 'real[[:space:]]*sold[[:space:]]*prices|recorded[[:space:]]*sales|mock[[:space:]_-]*(sold|naming|barcode|purchase)' "$f"; then
    printf 'FAIL  %s\n' "forbidden sales claim or mock name is in the app code"; rc=1
  fi
  # A free scan offered as a promise ("Get a free scan") is an unproved claim. The counted copy the app ships is honest
  # and is not banned: "5 free scans in total" and "Free scans: 3" report specific allowances.
  if file_has_re 'free[[:space:]-]+scan\b|\b(get|claim|start[[:space:]]+with|try|unlock|enjoy|receive|includes?|with|offer(s|ed)?)[[:space:]]+free[[:space:]-]+scans\b|\bfree[[:space:]-]+scans[[:space:]]+(today|now|available|included|for[[:space:]]+everyone)\b' "$f"; then
    printf 'FAIL  %s\n' "forbidden text is in the app code: free scan"; rc=1
  fi
  if [ "$rc" -eq 0 ]; then printf 'PASS  %s\n' "no unproved claim, sample data label, mock purchase client or localhost address is in the app code"; fi
  return "$rc"
}

# ---------- main ----------

main() {
  local aab="${1:?usage: verify-aab.sh path/to/app.aab}"
  local here root cfg
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  root="$(cd "$here/.." && pwd)"
  cfg="$root/apps/mobile/app.json"
  local bundletool="${BUNDLETOOL_JAR:?set BUNDLETOOL_JAR to the bundletool jar}"

  local want_pkg want_name want_code
  want_pkg="$(node -p "require('$cfg').expo.android.package")"
  want_name="$(node -p "require('$cfg').expo.version")"
  want_code="$(node -p "require('$cfg').expo.android.versionCode")"

  local fail=0
  ok() { printf 'PASS  %s\n' "$1"; }
  bad() { printf 'FAIL  %s\n' "$1"; fail=1; }

  echo "== AAB file =="
  [ -f "$aab" ] || { echo "FAIL  file not found: $aab"; echo "AAB CHECK: FAIL"; return 1; }
  local size sha
  size="$(stat -c%s "$aab")"
  sha="$(sha256sum "$aab")"; sha="${sha%% *}"
  echo "file:    $(basename "$aab")"
  echo "bytes:   $size"
  echo "sha256:  $sha"

  echo "== Manifest =="
  local manifest
  manifest="$(java -jar "$bundletool" dump manifest --bundle="$aab")"
  local got_pkg got_code got_name
  got_pkg="$(manifest_package "$manifest")"
  got_code="$(manifest_attr versionCode "$manifest")"
  got_name="$(manifest_attr versionName "$manifest")"
  echo "package:     $got_pkg"
  echo "versionCode: $got_code"
  echo "versionName: $got_name"
  if [ "$got_pkg" = "$want_pkg" ]; then ok "package is $want_pkg (from app.json)"; else bad "package is '$got_pkg', app.json says '$want_pkg'"; fi
  if [ "$got_code" = "$want_code" ]; then ok "versionCode is $want_code (from app.json)"; else bad "versionCode is '$got_code', app.json says '$want_code'"; fi
  if [ "$got_name" = "$want_name" ]; then ok "versionName is $want_name (from app.json)"; else bad "versionName is '$got_name', app.json says '$want_name'"; fi
  if is_debuggable "$manifest"; then bad "bundle is debuggable"; else ok "not debuggable"; fi

  echo "== Permissions declared in the AAB =="
  local perms
  perms="$(permissions_of "$manifest")"
  if [ -n "$perms" ]; then printf '%s\n' "$perms"; else echo "(none)"; fi
  if has 'android\.permission\.RECORD_AUDIO' "$perms"; then bad "RECORD_AUDIO is declared and the app does not record audio"; else ok "RECORD_AUDIO is not declared"; fi
  if has 'android\.permission\.USE_BIOMETRIC|android\.permission\.USE_FINGERPRINT' "$perms"; then bad "a biometric permission is declared and the app has no biometric feature"; else ok "no biometric or fingerprint permission is declared"; fi
  if has 'android\.permission\.VIBRATE' "$perms"; then bad "VIBRATE is declared and the app has no vibration feature"; else ok "VIBRATE is not declared"; fi

  if has 'android\.permission\.ACCESS_NETWORK_STATE' "$perms"; then bad "ACCESS_NETWORK_STATE is declared"; else ok "ACCESS_NETWORK_STATE is not declared"; fi

  echo "== Signature =="
  local signer cert
  signer="$(jarsigner -verify -verbose -certs "$aab" 2>&1 || true)"
  cert="$(keytool -printcert -jarfile "$aab" 2>&1 || true)"
  if signature_verified "$signer"; then ok "jarsigner: jar verified"; else bad "jarsigner did not verify the bundle"; fi
  if signed_with_debug_key "$cert"; then bad "signed with the Android debug key"; else ok "not signed with the debug key"; fi
  local fp
  fp="$(sha1_of "$cert")"
  echo "signing certificate SHA-1: ${fp:-unreadable}"
  if [ -z "$fp" ]; then bad "could not read the signing certificate"; else ok "signing certificate read"; fi
  if [ -n "${EXPECTED_UPLOAD_SHA1:-}" ]; then
    if [ "$fp" = "$EXPECTED_UPLOAD_SHA1" ]; then ok "certificate matches the upload key SHA-1"; else bad "certificate SHA-1 '$fp' is not the upload key '$EXPECTED_UPLOAD_SHA1'"; fi
  fi

  echo "== App code =="
  local js
  js="$(mktemp)"
  unzip -p "$aab" base/assets/index.android.bundle > "$js" 2>/dev/null || true
  local lines
  lines="$(app_code_checks "$js" "${EXPECTED_GOOGLE_WEB_CLIENT_ID:-}")" || fail=1
  printf '%s\n' "$lines"
  rm -f "$js"

  echo "== Result =="
  if [ "$fail" -eq 0 ]; then echo "AAB CHECK: PASS"; return 0; fi
  echo "AAB CHECK: FAIL"
  return 1
}

# Run main only when executed, not when sourced by the test script.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
