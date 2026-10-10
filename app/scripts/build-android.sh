#!/usr/bin/env bash
# Builds the Android app's APK. Needs Node 22, a JDK 17, the Android SDK (ANDROID_HOME) and app/'s dependencies (npm ci).
#
#   scripts/build-android.sh                        for phones and TVs (ARM)
#   ABIS=x86_64 JOBS=4 scripts/build-android.sh     for the emulator, with 4 processes
#
# Gradle signs it with a debug key. ⚠️ An app installed is only ever updated by one signed with the same key: sign what
# you give to others with a key of your own (apksigner), and keep that key.
set -euo pipefail
cd "$(dirname "$0")/.."
export CI=1 NODE_ENV=production
version="$(node -p "require('./package.json').version")"
# Android only takes an update whose number is higher: 1.2.3 is 1002003.
code="$(node -p "'$version'.split('.').reduce((n, part) => n * 1000 + Number(part), 0)")"
before="$(mktemp)"
cp app.json "$before"
trap 'cp "$before" app.json; rm -f "$before"' EXIT
VERSION="$version" CODE="$code" node -e '
  const fs = require("node:fs");
  const app = JSON.parse(fs.readFileSync("app.json", "utf8"));
  app.expo.version = process.env.VERSION;
  app.expo.android.versionCode = Number(process.env.CODE);
  fs.writeFileSync("app.json", JSON.stringify(app, null, 2));'
npx expo prebuild --platform android --clean --no-install
(cd android && ./gradlew --no-daemon --max-workers="${JOBS:-2}" -q -PreactNativeArchitectures="${ABIS:-arm64-v8a,armeabi-v7a}" assembleRelease)
cp android/app/build/outputs/apk/release/app-release.apk "android/viewlok-$version.apk"
echo "android/viewlok-$version.apk (version code $code)"
