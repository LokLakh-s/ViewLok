// The Android icon's background in the phone's dark theme (22/12/2026). The badge's ring is the icon's edge; what a
// squarer mask and the ring's cuts let through is light (adaptiveIcon.backgroundImage), and dark when the phone is.
// Expo has no option for it, and the Android project is generated at each build (prebuild): this config plugin adds the
// same resource for the night. The launcher reads it when it caches the icon (at the install or an update of the app),
// not at each change of theme.
//
// The image is drawn with the brand's other icons. In app.json: "plugins": [..., ["./plugins/android-night-icon",
// { "image": "./assets/android-icon-background-night.png" }]].

const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withNightIcon(config, { image }) {
  return withDangerousMod(config, [
    'android',
    async (c) => {
      const { projectRoot, platformProjectRoot } = c.modRequest;
      const folder = path.join(platformProjectRoot, 'app/src/main/res/mipmap-night-xxxhdpi');
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.copyFile(path.resolve(projectRoot, image), path.join(folder, 'ic_launcher_background.png'));
      return c;
    },
  ]);
};
