// The app keeps itself up to date. Since 0.88.0 (a member's word, 09/12/2026: on a Steam Deck, the app froze when
// closed, the system with it, and nothing ever showed an update going on), nothing installs when the app is quit:
//
// - At start, before the site, the app looks for a new version (5 s at most: no network opens the site at once). One
//   found: its own screen (update.html) offers it, « Installer » or « Plus tard », with the keyboard and a controller
//   too. « Installer » downloads it there, a progress bar showing how far, then installs it and the app comes back
//   by itself.
// - While the app is open, looked for every hour: a version found is only told to the site, whose banner
//   (ui/nav/DesktopUpdateBanner.tsx) and Réglages › Mises à jour offer it; their click opens the same screen.
// - « Plus tard »: the site, the banner saying it; the next start offers it again.
//
// Before 0.88.0, a version was downloaded in the background, offered by the banner once ready, and installed when the
// app was next quit: on Linux, a 120 MB AppImage written while Steam waited for the app to end.
//
// Where from: package.json's build.publish, the files described by latest.yml (Windows) and
// latest-linux.yml (AppImage). An edition may give Windows a description of its own (build.win.publish's channel,
// brand.js windowsChannel): one whose update screen once answered nothing there leaves latest.yml at that version for
// good, so that it never opens on that screen again, and the site offers the next installer instead
// (app/src/lib/desktopUpdate.ts). The installers are not code-signed: each download's SHA-512 is checked against that
// description, fetched over HTTPS.
//
// macOS: the app is ad-hoc signed (no Apple developer account), and the Mac only installs an update over an app
// signed as the one it replaces. So there, the version published (brand.js) newer than this one is only
// said, the banner offering its download (installed by hand, as the first time).
//
// LOKVIEW_UPDATES_URL: another place to look (the tests' own server).
//
// What happened, kept on the member's computer (audit of 26/11/2026, PC3: a failing update showed nowhere):
// updates.log in the app's folder (%APPDATA%\lokview-desktop on Windows, ~/.config/lokview-desktop on Linux), one
// dated line per version found, offered at start, put off, downloaded, installed, or error; its last 50 lines.

const path = require('node:path');
const { app, ipcMain, shell } = require('electron');
const brand = require('./brand');
const { brief, journal } = require('./journal');
const site = require('./site');
const { lookAtStart, newer } = require('./startup');
const { autoUpdater } = require('electron-updater');

const EVERY_MS = 3600_000;
const FIRST_AFTER_MS = 20_000;
const AT_START_MS = 5_000;
/** The tests' own place, '' else (brand.js). */
const ELSEWHERE = (process.env.LOKVIEW_UPDATES_URL || '').replace(/([^/])$/, '$1/');
const SCREEN = path.join(__dirname, 'update.html');
const manual = process.platform === 'darwin';

/** What the tests read: the version found (or published, on a Mac) and the ones told to the page. */
const state = { ready: null, offered: new Set() };

/** One line in updates.log (journal.js). */
const record = journal('updates.log');

let window = null;
/** The page the update screen goes back to (« Plus tard », a failed download). */
let back = '';
/** The download asked (one at a time). */
let downloading = false;

/** Tells the page an update waits (again after each load of the page). */
function tell() {
  if (!state.ready || !window || window.isDestroyed()) return;
  state.offered.add(state.ready);
  window.webContents.send('update-ready', { version: state.ready, manual });
}

function offer(version) {
  state.ready = version;
  tell();
}

/** Whether a request comes from the update screen, the app's own file. */
const fromScreen = (event) => site.asksFrom(event, SCREEN);

/** The update screen in the window, for `version`; `go`: downloading at once (asked from the site). */
function showScreen(version, go = false) {
  if (!window || window.isDestroyed()) return;
  const now = window.webContents.getURL();
  if (site.shownHere(now)) back = now;
  void window.loadFile(SCREEN, { query: { version, ...(go ? { go: '1' } : {}) } });
}

/** The page's request, from the site only: the update screen, downloading (a Mac: opens the download). */
function install(event) {
  if (!site.asks(event) || !state.ready) return;
  if (manual) void actions.download();
  else showScreen(state.ready, true);
}

/** What the tests replace: the download (electron-updater's), installing and starting again, a Mac's download. */
const actions = {
  fetch: () => autoUpdater.downloadUpdate(),
  restart: () => autoUpdater.quitAndInstall(true, true),
  download: () => shell.openExternal(brand.mac.download),
};

/** The download's progress, told to the update screen: { percent, done, total } (bytes). */
function progress(p) {
  if (!window || window.isDestroyed()) return;
  window.webContents.send('update-progress', {
    percent: Math.max(0, Math.min(100, Number(p?.percent) || 0)),
    done: Number(p?.transferred) || 0,
    total: Number(p?.total) || 0,
  });
}

/** « Installer » on the update screen: downloads (progress told), then installs and starts again. */
async function download() {
  if (downloading || !state.ready) return;
  downloading = true;
  const version = state.ready;
  record(`download ${version}`);
  try {
    await actions.fetch();
    record(`install ${version}`);
    window?.webContents.send('update-progress', { percent: 100, done: 0, total: 0, installing: true });
    // The screen says « Installation… » before the app goes.
    setTimeout(() => actions.restart(), 600);
  } catch (err) {
    record(`error ${brief(err)}`);
    if (window && !window.isDestroyed()) window.webContents.send('update-progress', { failed: true });
  } finally {
    downloading = false;
  }
}

/** What the update screen asks: 'install', or 'later' (back to the site). */
function fromUpdateScreen(event, what) {
  if (!fromScreen(event)) return;
  if (what === 'install') void download();
  else if (what === 'later' && !downloading) {
    if (state.ready) record(`later ${state.ready}`);
    void window?.loadURL(back);
  }
}

/** macOS: the version published, compared with this one. */
async function checkPublished() {
  const res = await fetch(ELSEWHERE ? `${ELSEWHERE}versions.json` : brand.mac.published, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  const said = await res.json();
  const version = ELSEWHERE ? said?.mac : brand.mac.versionOf(said);
  if (typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) && newer(version, app.getVersion())) {
    record(`found ${version}`);
    offer(version);
  }
}

/** Whether this copy looks for updates: an installed app, or a test saying where. */
const looks = () => app.isPackaged || Boolean(process.env.LOKVIEW_UPDATES_URL);

/**
 * The page's « Rechercher les mises à jour », from the site only: { state: 'none' | 'downloading' | 'ready' |
 * 'unavailable', version, manual }. A version found is 'ready': the banner offers it, its click the update screen.
 */
async function lookNow(event) {
  if (!site.asks(event)) return null;
  const answer = (kind, version) => ({ state: kind, version, manual });
  if (!looks()) return answer('unavailable', app.getVersion());
  try {
    if (state.ready) return answer('ready', state.ready);
    await check(true);
    return state.ready ? answer('ready', state.ready) : answer('none', app.getVersion());
  } catch (err) {
    // electron-updater's own errors reach updates.log by its 'error' event; a Mac's, here.
    if (manual) record(`error ${brief(err)}`);
    return answer('unavailable', app.getVersion());
  }
}

/** Looks now (the hourly round, and the tests); `strict`: throws what failed, else the next round looks again. */
async function check(strict = false) {
  if (downloading) return;
  try {
    if (manual) await checkPublished();
    else {
      const found = await autoUpdater.checkForUpdates();
      const version = found?.updateInfo?.version;
      if (found?.isUpdateAvailable && version && newer(version, app.getVersion())) offer(version);
    }
  } catch (err) {
    if (manual) record(`error ${brief(err)}`);
    if (strict) throw err;
  }
}

let listening = false;

function watch(win) {
  window = win;
  win.webContents.on('did-finish-load', tell);
  if (!listening) {
    listening = true;
    ipcMain.on('install-update', install);
    ipcMain.handle('check-updates', lookNow);
    ipcMain.on('update-screen', fromUpdateScreen);
  }
  // Downloaded on the update screen only, when asked; never installed on quitting.
  if (!manual) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
  }
  // A copy run from the source (development) has nothing to update, unless a test says where to look.
  if (!looks()) return;
  if (!manual) {
    const channel = process.platform === 'win32' && brand.windowsChannel ? { channel: brand.windowsChannel } : {};
    if (ELSEWHERE) autoUpdater.setFeedURL({ provider: 'generic', url: ELSEWHERE, ...channel });
    autoUpdater.logger = null;
    autoUpdater.on('update-available', (info) => record(`found ${info.version}`));
    autoUpdater.on('download-progress', progress);
    autoUpdater.on('update-downloaded', (info) => record(`downloaded ${info.version}`));
    autoUpdater.on('error', (err) => record(`error ${brief(err)}`));
  } else {
    setTimeout(() => void check(), FIRST_AFTER_MS);
  }
  setInterval(() => void check(), EVERY_MS);
}

/** The window's first page: the update screen when a version is found at start (not on a Mac), else `start`. */
async function open(win, start) {
  back = start;
  if (!manual && looks()) {
    const version = await lookAtStart(() => autoUpdater.checkForUpdates(), app.getVersion(), AT_START_MS);
    if (version && !win.isDestroyed()) {
      record(`offered at start ${version}`);
      state.ready = version;
      void win.loadFile(SCREEN, { query: { version } });
      return;
    }
  }
  if (!win.isDestroyed()) void win.loadURL(start);
}

/** Whether quitting would install a downloaded version (never, since 0.88.0; the tests read it). */
const installsOnQuit = () => !manual && autoUpdater.autoInstallOnAppQuit;

module.exports = { watch, open, check, state, offer, actions, progress, showScreen, installsOnQuit, SCREEN };
