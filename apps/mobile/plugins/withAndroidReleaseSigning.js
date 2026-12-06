// Local Expo config plugin. Lets the release build sign with the upload keystore when CI provides it.
// Reads four environment variables at build time. With none of them set (a developer's machine) the generated
// project is left signing with the debug key, exactly as Expo generates it. Nothing here holds a secret.
//   ANDROID_KEYSTORE_PATH      path to the decoded upload keystore file
//   ANDROID_KEYSTORE_PASSWORD  keystore password
//   ANDROID_KEY_ALIAS          key alias (2ndglance-upload)
//   ANDROID_KEY_PASSWORD       key password
const { withAppBuildGradle } = require("expo/config-plugins");

const MARK = "// withAndroidReleaseSigning";

const SIGNING_BLOCK = `
        ${MARK}
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }`;

function patch(src) {
  if (src.includes(MARK)) return src;
  // Add a release signing config inside signingConfigs { ... }.
  let out = src.replace(/signingConfigs\s*\{/, (m) => `${m}${SIGNING_BLOCK}`);
  if (out === src) throw new Error("withAndroidReleaseSigning: no signingConfigs block found in app/build.gradle");
  // Point the release build type at it when the keystore is provided. Keep the generated default otherwise.
  const before = out;
  out = out.replace(
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
    `$1signingConfig System.getenv("ANDROID_KEYSTORE_PATH") ? signingConfigs.release : signingConfigs.debug`,
  );
  if (out === before) throw new Error("withAndroidReleaseSigning: no release signingConfig line found in app/build.gradle");
  return out;
}

module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== "groovy") throw new Error("withAndroidReleaseSigning: expected a Groovy app/build.gradle");
    c.modResults.contents = patch(c.modResults.contents);
    return c;
  });
module.exports.patch = patch;
