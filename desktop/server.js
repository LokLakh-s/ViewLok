// The member's server, when the app fixes none (brand.js): what they type made into addresses, the one that answers as
// ViewLok's server found, and kept in the app's folder (server.json). The same rules as the phones' app
// (app/src/lib/servers.ts). Without Electron: plain Node runs it in test/unit.test.mjs.

const fs = require('node:fs');
const path = require('node:path');

const FILE = 'server.json';
const TIMEOUT_MS = 8_000;

const originOf = (url) => {
  try {
    const { protocol, origin } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? origin : '';
  } catch {
    return '';
  }
};

/** The addresses to try for what a member typed: as it is with its http(s)://, else both, the likelier first. */
function addressesOf(typed) {
  const text = String(typed).trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (!text || /\s/.test(text)) return [];
  const schemes = /^https?:\/\//i.test(text) ? [''] : /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? []
    // At home: an IP address, a name without a dot or in .local/.lan, a port of its own.
    : /^(\[|\d+\.\d+\.\d+\.\d+|[^./:]+(:|\/|$))|\.(local|lan|home)\b|:\d+/i.test(text) ? ['http://', 'https://'] : ['https://', 'http://'];
  // The site is at its address' root (a proxy in front of it gives it a name of its own).
  return [...new Set(schemes.map((s) => originOf(s + text)).filter(Boolean))];
}

/** Whether ViewLok's server answers at `origin`: the address it answers from (its proxy may send http to https), or ''. */
async function ask(origin, fetchFn) {
  try {
    const res = await fetchFn(`${origin}/lokview-api/server`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const said = res.ok ? await res.json() : null;
    // Any site answers something: this one says what it is.
    if (!said || typeof said !== 'object' || !('JellyfinId' in said) || typeof said.Version !== 'string') return '';
    return originOf(res.url) || origin;
  } catch {
    return '';
  }
}

/** The server at what the member typed, or '' when none answers there. */
async function find(typed, fetchFn) {
  for (const origin of addressesOf(typed)) {
    const there = await ask(origin, fetchFn);
    if (there) return there;
  }
  return '';
}

/** The server kept in `dir`, or '' (the first launch). */
function kept(dir) {
  try {
    return originOf(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')).server);
  } catch {
    return '';
  }
}

function keep(dir, origin) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, FILE), `${JSON.stringify({ server: origin })}\n`);
}

module.exports = { addressesOf, find, keep, kept, originOf };
