// Android TV for an app built with Expo (21/11/2026, the family's TVs): a TV's launcher lists only the apps whose
// launcher activity has the LEANBACK_LAUNCHER category and that give a 16:9 banner. The Android project is generated at
// each build (prebuild), so this config plugin writes both there. Phones are unchanged; no touchscreen nor leanback is
// required (uses-feature required="false").
//
// The banner: tv-banner-320.png and tv-banner-640.png. In app.json: "plugins": [..., ["./plugins/android-tv", { "banner": "./assets/tv" }]].

const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const LEANBACK = 'android.intent.category.LEANBACK_LAUNCHER';

function withTvManifest(config) {
  return withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    manifest['uses-feature'] = manifest['uses-feature'] ?? [];
    for (const name of ['android.software.leanback', 'android.hardware.touchscreen']) {
      if (!manifest['uses-feature'].some((f) => f.$['android:name'] === name)) {
        manifest['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false' } });
      }
    }
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$['android:banner'] = '@drawable/tv_banner';
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    for (const filter of main['intent-filter'] ?? []) {
      const categories = filter.category ?? [];
      const launcher = categories.some((x) => x.$['android:name'] === 'android.intent.category.LAUNCHER');
      if (launcher && !categories.some((x) => x.$['android:name'] === LEANBACK)) {
        filter.category = [...categories, { $: { 'android:name': LEANBACK } }];
      }
    }
    return c;
  });
}

function withTvBanner(config, banner) {
  return withDangerousMod(config, [
    'android',
    (c) => {
      const from = path.resolve(c.modRequest.projectRoot, banner);
      const res = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      for (const [folder, size] of [['drawable-xhdpi', 320], ['drawable-xxxhdpi', 640]]) {
        fs.mkdirSync(path.join(res, folder), { recursive: true });
        fs.copyFileSync(path.join(from, `tv-banner-${size}.png`), path.join(res, folder, 'tv_banner.png'));
      }
      return c;
    },
  ]);
}

module.exports = function withAndroidTv(config, options = {}) {
  if (!options.banner) throw new Error('android-tv: the "banner" folder (tv-banner-320.png, tv-banner-640.png) is required');
  return withTvBanner(withTvManifest(config), options.banner);
};
