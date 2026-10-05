// ViewLok's desktop app (Windows, Linux, macOS): the site in a window of its own. Same code as the site, so the same
// features from day one; the app adds what a browser tab lacks: a window and an icon of its own, the screen kept on
// while a film plays (wakelock.js), its size remembered (bounds.js), its own updates (updates.js: offered
// at start on a screen of the app's own, update.html, never installed on quitting). Signing in is the site's (site.js),
// the session kept. Whose site: the one brand.js fixes, else the member's, asked at the first launch (setup.js).
//
// Security: the window shows a remote site, so it gets no Node at all (sandbox, context isolation, preload.js
// exposes two facts); it only goes to ViewLok and its sign-in pages, other links open in the system's browser;
// the site gets full screen and the clipboard, nothing else (no camera, no notifications, no location).
//
// One app at a time: launching it again brings the open window forward (two windows, two players).
//
// Launched from Steam's Game Mode (a Steam Deck or a Steam Machine on the TV, steam.js): full screen from the start,
// the desktop's window size left as it was.

const { app, BrowserWindow, ipcMain, nativeImage, net, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const bounds = require('./bounds');
const brand = require('./brand');
const menu = require('./menu');
const pads = require('./pads');
const server = require('./server');
const setup = require('./setup');
const site = require('./site');
const steam = require('./steam');
const updates = require('./updates');
const wakelock = require('./wakelock');

const mac = process.platform === 'darwin';
const GAME_MODE = steam.gameMode();

// launch.log's line of this start, written in start(): the variables as Steam gave them, and the platform Electron
// drew through (Chromium writes the one it chose on its command line).
const OZONE = app.commandLine.getSwitchValue('ozone-platform');
const LAUNCH = `${steam.describe(app.getVersion())}${OZONE ? ` ozone=${OZONE}` : ''}`;

// Game Mode under gamescope with Wayland exposed: drawn through gamescope's X server instead, as games are. Through
// Wayland, Electron drew in a window of its own (800×600) that gamescope left at that size, the TV mostly black (Banc
// Steam, 01/12/2026). Electron chooses before this file runs, so the app starts once again, told X11, without
// Wayland's address (GTK and the GPU process would still follow it: the GPU process crashed). From the AppImage itself
// (APPIMAGE): the program inside it goes when this start ends. Steam keeps the game running while its last process
// lives.
const AGAIN_THROUGH_X = GAME_MODE && process.platform === 'linux' && Boolean(process.env.DISPLAY) && Boolean(process.env.WAYLAND_DISPLAY)
  && OZONE !== 'x11';
if (AGAIN_THROUGH_X) {
  steam.record(LAUNCH);
  steam.record('Wayland exposed: started again through X');
  delete process.env.WAYLAND_DISPLAY;
  process.env.XDG_SESSION_TYPE = 'x11';
  process.env.GDK_BACKEND = 'x11';
  app.relaunch({ execPath: process.env.APPIMAGE || process.execPath, args: [...process.argv.slice(1), '--ozone-platform=x11'] });
  app.exit(0);
}

// Windows: the app runs under the id its Start menu shortcut carries (package.json, build.appId), so that the
// taskbar groups its window with the pinned shortcut; without it, Electron's own id and a second icon (audit of
// 26/11/2026, PC1).
if (process.platform === 'win32') app.setAppUserModelId(brand.appId);

// Windows: leaving full screen, a letterboxed film's picture stayed a moment in a band too low and too wide (seen
// 27/10/2026): Chromium hands a full-screen letterboxed video to Windows' compositor (DirectComposition), whose
// placement lags behind the window. Without that optimisation, the page's own compositing places it at once.
if (process.platform === 'win32') app.commandLine.appendSwitch('disable-features', 'DirectCompositionLetterboxVideoOptimization');
// Another first page (the tests).
const START = process.env.LOKVIEW_DESKTOP_START;

function createWindow() {
  // Game Mode: the whole screen, whatever size the desktop's window had.
  const saved = GAME_MODE ? { bounds: {}, maximized: false } : bounds.load();
  const win = new BrowserWindow({
    ...saved.bounds, minWidth: 360, minHeight: 480,
    // Only when true: on a Mac, `fullscreen: false` written out forbids the window any full screen, the player's too
    // (a member's report, 15/12/2026).
    ...(GAME_MODE ? { fullscreen: true } : {}),
    backgroundColor: brand.background, title: 'ViewLok', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false,
      additionalArguments: [`--lokview-desktop-version=${app.getVersion()}`, ...(GAME_MODE ? ['--lokview-game-mode'] : []),
        ...(site.chosen ? ['--lokview-chooses-server'] : [])],
    },
  });
  if (saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  const page = win.webContents;
  // New windows (target="_blank", window.open): the system's browser.
  page.setWindowOpenHandler(({ url }) => {
    if (site.openable(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // Links and scripts going elsewhere: the system's browser. A server's redirect is followed (a sign-in may pass
  // through another provider's page and come back).
  page.on('will-navigate', (event, url) => {
    if (site.shownHere(url) || url.startsWith('file:')) return;
    event.preventDefault();
    if (site.openable(url)) void shell.openExternal(url);
  });
  // The site out of reach (no network, the server away): a page that says so and tries again.
  page.on('did-fail-load', (_e, code, _desc, url, mainFrame) => {
    if (!mainFrame || code === -3 || !site.shownHere(url)) return; // -3: replaced by another navigation
    steam.record(`load failed ${code} ${site.originOf(url)}`);
    void win.loadFile(path.join(__dirname, 'offline.html'), { query: { url, ...(site.chosen ? { change: '1' } : {}) } });
  });
  page.once('did-finish-load', () => steam.record(`loaded, window ${win.getSize().join('x')}${win.isFullScreen() ? ' full screen' : ''}`));
  // The page crashed: loaded again rather than left blank.
  page.on('render-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) page.reload();
  });

  wakelock.watch(win);
  if (!GAME_MODE) bounds.watch(win);
  // Its first page: the site, or before it the update screen when a new version is found (updates.js).
  updates.watch(win);
  setup.watch(win, () => void updates.open(win, site.start()));
  if (START || site.start()) void updates.open(win, START || site.start());
  else setup.show();
  return win;
}

// The window's icon in the page's theme colour (preload.js setIcon; icons/ drawn by scripts/brand-themes.py), asked
// by ViewLok's own page only. The Dock's icon on a Mac stays the app's own. Only a known accent's file: anything else
// keeps the icon as it is.
let themeIcon = null;
let pack = null;
ipcMain.on('set-icon', (event, accent) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || mac || !site.asks(event) || !/^[0-9a-f]{6}$/.test(accent)) return;
  const file = path.join(__dirname, 'icons', `${accent}.png`);
  if (!fs.existsSync(file)) return;
  themeIcon = file;
  if (!pack) win.setIcon(file);
});
// The member's icon pack, in a server that gives one (brand.js packIcon): the window's and the Dock's icon while the app
// runs, from the pack's own address only, asked by the site's own page. Null: the theme's again (the app's own in the Dock).
ipcMain.on('set-icon-pack', (event, url) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !site.asks(event) || (url !== null && !site.packIcon(url)) || url === pack) return;
  pack = url;
  if (!url) {
    if (mac) app.dock.setIcon(path.join(__dirname, 'icon.png'));
    else win.setIcon(themeIcon ?? path.join(__dirname, 'icon.png'));
    return;
  }
  net.fetch(url).then(async (r) => {
    const image = r.ok ? nativeImage.createFromBuffer(Buffer.from(await r.arrayBuffer())) : null;
    if (!image || image.isEmpty()) throw new Error('no icon');
    if (pack !== url || win.isDestroyed()) return;
    if (mac) app.dock.setIcon(image);
    else win.setIcon(image);
  }).catch(() => {
    // The pack's server away: the icon stays, asked again at the page's next change.
    if (pack === url) pack = null;
  });
});

// Game Mode: Steam's keyboard, asked by the site when the controller presses a text field (the search). Through Steam's
// own address, which Steam opens over the game; from ViewLok's page or the first launch's only, in Game Mode only. Not
// seen on a real Deck yet: launch.log says whether it was asked and whether the system took the address.
ipcMain.on('steam-keyboard', (event) => {
  if (!GAME_MODE || !(site.asks(event) || setup.asks(event))) return;
  shell.openExternal('steam://open/keyboard').then(() => steam.record('Steam keyboard asked'), (err) => steam.record(`Steam keyboard: ${String(err?.message ?? err).slice(0, 120)}`));
});

// Linux: the controllers' batteries (pads.js), asked by the site's own page.
if (process.platform === 'linux') {
  ipcMain.handle('controllers', (event) => (site.asks(event) ? pads.controllers().catch(() => null) : null));
}

function start() {
  steam.record(LAUNCH);
  const allow = (permission, url) => site.allowed(permission, site.originOf(url));
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => callback(allow(permission, details?.requestingUrl ?? wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allow(permission, requestingOrigin));
  if (site.chosen) site.use(server.kept(app.getPath('userData')));
  menu.install(setup.show);
  createWindow();
  // macOS: the app stays in the Dock once its window is closed; the Dock brings a new one.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

// What the tests read from the main process.
global.lokview = { wakelock, updates, site, setup, gameMode: GAME_MODE };

// launch.log (steam.js): any of the app's processes dying (the page's, the GPU's: a black screen's clues); the start
// itself in start().
app.on('child-process-gone', (_e, details) => {
  if (details.reason !== 'clean-exit') steam.record(`${details.type} process gone: ${details.reason} (${details.exitCode})`);
});
app.on('render-process-gone', (_e, _wc, details) => {
  if (details.reason !== 'clean-exit') steam.record(`page process gone: ${details.reason} (${details.exitCode})`);
});

if (AGAIN_THROUGH_X) {
  // Leaving: the next start draws.
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.whenReady().then(start);
}

app.on('window-all-closed', () => {
  if (!mac) app.quit();
});
