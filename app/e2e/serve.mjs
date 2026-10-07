// Serves the exported web app (dist/) as the site's nginx does: files as they
// are, any other path gets index.html (single-page app: /auth/callback, /item/…).
// Usage: node e2e/serve.mjs [dir=dist] [port=4173]
// Imported (realtest/driver.mjs), it only shares the CSP and the content types.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const servers = JSON.parse(fs.readFileSync(new URL('../src/bricks/servers.json', import.meta.url), 'utf8'));
// Not built in: the one the app's server gives (mocks.ts).
const jellyfin = servers.jellyfin || 'https://jellyfin.example';
// Then the app also tries Jellyfin's usual address, this host's port 8096 (src/lib/servers.ts).
const usual = servers.jellyfin ? '' : 'http://127.0.0.1:8096';
// The other hosts a brick shows pictures from (bricks/servers.json), which the web server allows too.
const images = (servers.images ?? []).join(' ');

// The site's Content-Security-Policy: keep it identical to the web server's, so that the smoke test fails on anything
// production would block (it fails on console errors).
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // react-native-web writes style attributes and rules at run time.
  "style-src 'self' 'unsafe-inline'",
  // TMDB's image CDN: the catalogue's posters and backdrops (JellyCrowd hands out TMDB paths).
  `img-src 'self' data: blob: ${[jellyfin, 'https://image.tmdb.org', images].filter(Boolean).join(' ')}`,
  `media-src 'self' blob: ${jellyfin}`,
  `connect-src 'self' ${[jellyfin, usual, servers.signIn, servers.formerSignIn].filter(Boolean).join(' ')}`,
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const root = path.resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 4173);

function fileFor(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const file = path.join(root, path.normalize(decoded));
  // Never outside the served folder.
  if (!file.startsWith(root + path.sep)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  http.createServer((req, res) => {
    const urlPath = new URL(req.url ?? '/', 'http://localhost').pathname;
    const file = fileFor(urlPath) ?? path.join(root, 'index.html');
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': CSP,
    });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}`));
}
