// The server asked of the member, in an app that fixes none (brand.js): its own screen (setup.html) at the first launch,
// and again when another server is asked for (the sign-in page, the page that says the server is away, a Mac's menu).
// The address typed is tried (server.js); the server that answers is kept, and the window opens its site.

const path = require('node:path');
const { app, ipcMain, net } = require('electron');
const server = require('./server');
const site = require('./site');

const SCREEN = path.join(__dirname, 'setup.html');
const OFFLINE = path.join(__dirname, 'offline.html');

let window = null;
/** Opens the site, once its server is known. */
let opened = () => {};
let listening = false;

/** Whether a request comes from this screen. */
const asks = (event) => site.asksFrom(event, SCREEN);

/** The screen in the window; the server there was, if any, can be kept. */
function show() {
  if (!site.chosen || !window || window.isDestroyed()) return;
  void window.loadFile(SCREEN, { query: site.origin() ? { server: site.origin() } : {} });
}

/** The address typed: whether a server answered there. */
async function give(event, typed) {
  if (!asks(event)) return null;
  const found = await server.find(String(typed).slice(0, 300), (url, init) => net.fetch(url, init));
  if (!found) return false;
  server.keep(app.getPath('userData'), found);
  site.use(found);
  opened();
  return true;
}

function watch(win, onOpen) {
  window = win;
  opened = onOpen;
  if (listening || !site.chosen) return;
  listening = true;
  ipcMain.handle('server-give', give);
  ipcMain.on('server-change', (event) => { if (site.asks(event) || site.asksFrom(event, OFFLINE)) show(); });
  ipcMain.on('server-keep', (event) => { if (asks(event) && site.start()) opened(); });
}

module.exports = { asks, show, watch };
