// All the page gets from the desktop app: that it runs in it, on which system, and its version (the site's
// "Appli PC et téléphone" then says which one is installed and offers no download of itself); the app's own update:
// told when it is ready, installed when the page asks (its banner, ui/nav/DesktopUpdateBanner.tsx), looked for when
// the page asks (« Rechercher les mises à jour », from 0.40); the window's icon in the theme's colour (icons/,
// from 0.22); whether Steam's Game Mode launched it (the site's TV mode, with a controller, from 01/12/2026, steam.js)
// and Steam's keyboard asked for a text field there; the app's own update screen (update.html, from 0.88): install,
// later, the download's progress; the controllers' batteries (pads.js, on Linux); and, in an app that fixes no server
// (brand.js), another server asked for, given on the first launch's screen (setup.html). No Node.

const { contextBridge, ipcRenderer } = require('electron');

const version = (process.argv.find((a) => a.startsWith('--lokview-desktop-version=')) ?? '').split('=')[1] ?? '';
const gameMode = process.argv.includes('--lokview-game-mode');
const choosesServer = process.argv.includes('--lokview-chooses-server');

// The update told (updates.js, again after each load), kept: a page that listens later still hears it.
let ready = null;
const waiting = [];
ipcRenderer.on('update-ready', (_e, info) => {
  ready = { version: String(info?.version ?? ''), manual: info?.manual === true };
  for (const cb of waiting) cb(ready);
});

contextBridge.exposeInMainWorld('lokviewDesktop', Object.freeze({
  platform: process.platform,
  version,
  /** Launched by Steam's Game Mode (a Steam Deck or a Steam Machine on the TV): the site's TV mode. */
  gameMode,
  /** The app's next version is ready (downloaded; on a Mac, published): `cb({ version, manual })` (updates.js). */
  onUpdateReady: (cb) => {
    waiting.push(cb);
    if (ready) cb(ready);
  },
  /** Installs it and starts the app again (a Mac: opens its download). */
  installUpdate: () => ipcRenderer.send('install-update'),
  /** Looks now: { state: 'none' | 'downloading' | 'ready' | 'unavailable', version, manual } (updates.js). */
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  /** The window's icon for a theme's accent: "12c46a" and the like (the site's ui/brandAssets.ts accentKey). */
  setIcon: (accent) => ipcRenderer.send('set-icon', String(accent)),
  /** The member's icon pack (brand.js packIcon: its address, 256 px), over the theme's icon; null: the theme's again. */
  setIconPack: (url) => ipcRenderer.send('set-icon-pack', url ? String(url) : null),
  /** Game Mode: Steam's keyboard, over the app, for the text field the controller pressed. */
  openKeyboard: () => ipcRenderer.send('steam-keyboard'),
  /** Linux: the controllers' batteries and what Steam Input's pads stand for (pads.js); null when it does not answer. */
  ...(process.platform === 'linux' ? { controllers: () => ipcRenderer.invoke('controllers') } : {}),
  /** The update screen (update.html; the app answers it alone): « Installer », « Plus tard », how far the download is. */
  updateInstall: () => ipcRenderer.send('update-screen', 'install'),
  updateLater: () => ipcRenderer.send('update-screen', 'later'),
  onUpdateProgress: (cb) => {
    ipcRenderer.on('update-progress', (_e, p) => cb({
      percent: Number(p?.percent) || 0, done: Number(p?.done) || 0, total: Number(p?.total) || 0,
      installing: p?.installing === true, failed: p?.failed === true,
    }));
  },
  ...(choosesServer ? {
    /** The member's server, another one: the first launch's screen again. */
    changeServer: () => ipcRenderer.send('server-change'),
    /** That screen's (setup.html; the app answers it alone): the address typed; resolves with whether a server answered. */
    giveServer: (typed) => ipcRenderer.invoke('server-give', String(typed)),
    /** Back to the server there was. */
    keepServer: () => ipcRenderer.send('server-keep'),
  } : {}),
}));
