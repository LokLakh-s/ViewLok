// What the window may show and do. It shows a remote site, so the rule is narrow: ViewLok's own pages (the server this
// app is of: brand.js, or the one the member gave, server.js) and its sign-in pages, when an identity provider has some
// (the site sends the member there and back); any other link opens in the system's browser. The site gets two
// permissions only: going full screen (the player) and writing to the clipboard (copying a link); the sign-in pages none.

const { fileURLToPath } = require('node:url');
const brand = require('./brand');
const { originOf } = require('./server');

const PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

let own = brand.server ?? '';

/** The server's address, '' until the member gave it. */
const origin = () => own;
const use = (next) => { own = next; };

/** Whether the member gives the server, and may give another. */
const chosen = brand.server === null;

/** Where the window starts: the site's root (the site itself goes on to its sign-in or its home); '': no server yet. */
const start = () => (own ? `${own}/` : '');

/** Whether the window may go there itself (else: the system's browser). */
const shownHere = (url) => {
  const there = originOf(url);
  return there !== '' && (there === own || brand.signIn.includes(there));
};

/** Whether a page of `from` gets `permission`. */
const allowed = (permission, from) => own !== '' && from === own && PERMISSIONS.has(permission);

/** Whether the system's browser may be asked to open it: web addresses only (no file:, no custom scheme). */
const openable = (url) => /^https?:\/\//i.test(url);

/** Whether a request of a page (ipcMain) comes from the site, not from another page shown in the window. */
const asks = (event) => own !== '' && originOf(event.senderFrame?.url ?? '') === own;

/** Whether a page's request (ipcMain) comes from `file`, a page of the app's own. `windows`: the tests' alone. */
function asksFrom(event, file, windows = process.platform === 'win32') {
  try {
    // Not the address' own path: on Windows, it has a slash before the drive's letter ("/C:/…"), so 0.88.0 ignored
    // its own update screen's buttons there. Nor its case, which Windows ignores too.
    const from = fileURLToPath(event.senderFrame.url, { windows });
    return windows ? from.toLowerCase() === file.toLowerCase() : from === file;
  } catch {
    return false;
  }
}

/** Whether an address is one of the app's icon pack images, which its page may make the window's icon (brand.js). */
const packIcon = (url) => !!brand.packIcon?.(String(url));

module.exports = { allowed, asks, asksFrom, chosen, openable, origin, originOf, packIcon, shownHere, start, use };
