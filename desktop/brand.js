// What an edition of the desktop app may fix: its server, its sign-in pages, where its updates are. ViewLok fixes no
// server: the app asks for yours at its first launch (setup.js). Its updates are the releases on GitHub.

const REPOSITORY = 'LokLakh-s/ViewLok';

module.exports = {
  /** Windows' id of the app (package.json, build.appId). */
  appId: 'org.loklakh.viewlok',
  background: '#070d0e',
  /** The one server of this app; null: the member gives theirs. */
  server: null,
  /** An identity provider's pages, shown in the window too. */
  signIn: [],
  /** Windows reads latest.yml, as electron-builder writes it. */
  windowsChannel: null,
  /** No icon packs in this edition: the window keeps its own icon. */
  packIcon: null,
  /** The Mac, which cannot install its update itself: where the version published is said, and its download. */
  mac: {
    published: `https://api.github.com/repos/${REPOSITORY}/releases/latest`,
    // The file's own number: a release's is the whole project's.
    versionOf: (json) => /-(\d+\.\d+\.\d+)\.dmg$/.exec(json?.assets?.find?.((a) => /\.dmg$/.test(a?.name))?.name ?? '')?.[1],
    download: `https://github.com/${REPOSITORY}/releases/latest`,
  },
};
