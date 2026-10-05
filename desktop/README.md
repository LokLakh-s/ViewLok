# ViewLok - desktop app

Your ViewLok site in a window of its own, for Windows, Linux and macOS (Electron). It is the same code as the site, so
the same features; the app adds a window and an icon, the screen kept on while something plays, the window's size
remembered, a page that says when the server is away, and its own updates.

At its first launch, the app asks for your server's address: the one of your ViewLok site, not Jellyfin's. "Change
server" is on the sign-in page, on the page that says the server is away, and in the Mac's menu.

| File | What |
|---|---|
| `main.js` | the window (one app at a time), where it may go and what a page may ask for |
| `setup.html`, `setup.js`, `server.js` | the first launch's screen; the address typed is tried (https first on the Internet, http first at home), then kept in `server.json`, in the app's folder |
| `site.js` | the server's site: the only one shown in the window, every other link opens in the browser |
| `preload.js` | the only bridge to the page, `window.lokviewDesktop`; no Node in the page |
| `updates.js`, `startup.js`, `update.html` | updates from this repository's releases, offered at start and never installed when the app is closed; a Mac is only told, the app not being signed |
| `steam.js` | Steam's Game Mode (Steam Deck, Steam Machine): full screen, the TV layout, Steam's keyboard |
| `wakelock.js`, `bounds.js`, `menu.js`, `journal.js`, `offline.html` | the screen kept on, the window's size, the Mac's menu, the logs, the page without a server |
| `brand.js` | what an edition may fix: its server, its sign-in pages, its colours |

## Running it, testing it

```sh
cd desktop && npm ci && npm start
node --test test/unit.test.mjs
cd ../app && npm ci && cd ../desktop && node test/setup.mjs   # the first launch, in a real window
```

## Building it

`npm run dist:linux` (AppImage), `npm run dist:win` (installer), `npm run dist:mac` (dmg, on a Mac).

The apps are not signed with a paid certificate: Windows and macOS warn at the first launch. On Windows, "More info" then
"Run anyway"; on a Mac, System Settings, Privacy & Security, "Open Anyway".
