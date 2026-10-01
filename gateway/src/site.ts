// The web app served by the gateway itself (WEB_DIR): one container, one port, no web server needed in front. The
// member and admin API is then under /lokview-api/ alone, as behind a proxy that strips that prefix, and every other
// path is the site's: its files, or the app's page (a single-page app: /item/…). Without WEB_DIR, nothing of this runs.
//
// Only the files listed at start are served, by their exact path. A file with its gzipped copy beside it (name.gz, made
// with the image) is sent compressed to who accepts it.

import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/** Where the app calls the API on the site's own address (app/src/lib/config.ts). */
const API = '/lokview-api';
/** Where the site's paths go within the gateway: no API route begins so. */
const SITE = '/_site';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** Expo's built files: their content's hash is in their name. */
const HASHED = /^\/(?:_expo|assets)\//;

/**
 * What a page of the site may load. `jellyfin`: its public address (JELLYFIN_PUBLIC_URL); empty, the member may give any
 * (app/src/lib/servers.ts), so any is allowed for calls, pictures and videos, never for scripts.
 */
export function contentSecurityPolicy(jellyfin: string): string {
  const origin = jellyfin ? new URL(jellyfin).origin : '';
  const media = origin || 'http: https:';
  // Jellyfin's socket too: a browser does not take an https: source for a wss: address.
  const calls = origin ? `${origin} ${origin.replace(/^http/, 'ws')}` : 'http: https: ws: wss:';
  return [
    "default-src 'self'",
    "script-src 'self'",
    // react-native-web writes style attributes and rules at run time.
    "style-src 'self' 'unsafe-inline'",
    // TMDB's image CDN: the catalogue's posters and backdrops.
    `img-src 'self' data: blob: ${origin ? `${origin} https://image.tmdb.org` : media}`,
    `media-src 'self' blob: ${media}`,
    `connect-src 'self' ${calls}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** A request's path once the site is served here: the API's without its prefix, the probe's as it is, else the site's. */
export function siteRewrite(url: string): string {
  if (url.startsWith(`${API}/`)) return url.slice(API.length);
  if (url === '/health') return url;
  return SITE + (url.startsWith('/') ? url : '/');
}

/** Whether a rewritten path is the site's (requestlog.ts: its files are not worth a line each). */
export const isSitePath = (url: string): boolean => url.startsWith(`${SITE}/`);

interface SiteFile {
  path: string;
  size: number;
  type: string;
  /** Its gzipped copy's size; null: none. */
  gzipSize: number | null;
  /** Null: never asked again (its name changes with its content). */
  etag: string | null;
}

function filesOf(dir: string): Map<string, SiteFile> {
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  const all = new Set(paths);
  const files = new Map<string, SiteFile>();
  for (const path of paths) {
    if (path.endsWith('.gz') && all.has(path.slice(0, -3))) continue;
    const url = `/${relative(dir, path).split(sep).join('/')}`;
    files.set(url, {
      path,
      size: statSync(path).size,
      type: TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
      gzipSize: all.has(`${path}.gz`) ? statSync(`${path}.gz`).size : null,
      etag: HASHED.test(url) ? null : `"${createHash('sha256').update(readFileSync(path)).digest('base64url').slice(0, 22)}"`,
    });
  }
  return files;
}

/** The path asked, decoded; null: unreadable. */
function asked(url: string): string | null {
  try {
    return decodeURIComponent(url.slice(SITE.length).replace(/[?#].*$/, ''));
  } catch {
    return null;
  }
}

const accepts = (req: FastifyRequest) => /(?:^|,)\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?\s*(?:,|$))[\d.]+\s*)?(?:,|$)/i.test(String(req.headers['accept-encoding'] ?? ''));
const holds = (req: FastifyRequest, etag: string) =>
  String(req.headers['if-none-match'] ?? '').split(',').some((t) => t.trim().replace(/^W\//, '') === etag);

/** The site's version (version.txt, written when it is built); null: none said. */
export function siteVersion(dir: string): string | null {
  try {
    const text = readFileSync(join(dir, 'version.txt'), 'utf8').trim();
    return /^\d+\.\d+\.\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

export function registerSite(app: FastifyInstance, o: { dir: string; jellyfinPublicUrl: string }): void {
  const files = filesOf(o.dir);
  const page = files.get('/index.html');
  if (!page) throw new Error(`WEB_DIR: no index.html in ${o.dir}`);
  const csp = contentSecurityPolicy(o.jellyfinPublicUrl);

  const send = (req: FastifyRequest, reply: FastifyReply, file: SiteFile) => {
    // A name with its hash is kept for good; the others are checked at every visit: a new version shows at the next load.
    reply.header('cache-control', file.etag ? 'no-cache' : 'public, max-age=31536000, immutable');
    if (file.etag) reply.header('etag', file.etag);
    if (file.gzipSize !== null) reply.header('vary', 'accept-encoding');
    if (file.etag && holds(req, file.etag)) return reply.code(304).send();
    const gzip = file.gzipSize !== null && accepts(req);
    if (gzip) reply.header('content-encoding', 'gzip');
    reply.type(file.type).header('content-length', gzip ? file.gzipSize! : file.size);
    return reply.send(createReadStream(gzip ? `${file.path}.gz` : file.path));
  };

  app.get(`${SITE}/*`, { logLevel: 'warn' }, async (req, reply) => {
    reply.header('content-security-policy', csp).header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin');
    const path = asked(req.url);
    const file = path === null ? undefined : files.get(path);
    if (file) return send(req, reply, file);
    // A built file of another version: said missing, never the page in its place.
    if (path === null || HASHED.test(path)) return reply.code(404).type('text/plain; charset=utf-8').send('Not found');
    return send(req, reply, page);
  });
}
