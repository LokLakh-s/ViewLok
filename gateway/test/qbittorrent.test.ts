// The torrent client's web API (servarr/qbittorrent.ts), against a fake qBittorrent: signed in with either session
// cookie (SID up to 5.1, QBT_SID_<port> since 5.2), signed in again when the session is gone, a refused password said,
// qBittorrent 5's start and stop with 4's resume and pause behind them. The real one: scripts/public/bench (CI).
//
// Run with: npm test

import { QbittorrentClient, TorrentClientError } from '../src/servarr/qbittorrent.js';
import { assert, run, test } from './helpers/harness.js';

interface Call { path: string; cookie: string | null; body: string }

/** A fake qBittorrent: `cookie` its session cookie's name, `v4` without start and stop, `expireAfter` calls. */
function fake(o: { cookie?: string; password?: string; v4?: boolean; expireAfter?: number } = {}) {
  const calls: Call[] = [];
  const name = o.cookie ?? 'QBT_SID_8080';
  let session = 0;
  let served = 0;
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const headers = (init.headers ?? {}) as Record<string, string>;
    const body = init.body instanceof URLSearchParams ? init.body.toString() : '';
    calls.push({ path, cookie: headers.cookie ?? null, body });
    if (path === '/api/v2/auth/login') {
      if (new URLSearchParams(body).get('password') !== (o.password ?? 'secret')) return new Response('Fails.', { status: 200 });
      session++;
      served = 0;
      return new Response('Ok.', { status: 200, headers: { 'set-cookie': `${name}=s${session}; HttpOnly; SameSite=Strict; path=/` } });
    }
    if (headers.cookie !== `${name}=s${session}` || (o.expireAfter !== undefined && served++ >= o.expireAfter)) return new Response('Forbidden', { status: 403 });
    if (o.v4 && /\/(start|stop)$/.test(path)) return new Response('Not Found', { status: 404 });
    if (path === '/api/v2/torrents/info') return Response.json([{ hash: 'a'.repeat(40), state: 'stoppedUP' }]);
    return new Response('', { status: 200 });
  }) as typeof fetch;
  return { calls, fetchFn };
}

test('signed in with qBittorrent 5.2\'s cookie (QBT_SID_<port>), and with SID before', async () => {
  for (const cookie of ['QBT_SID_8080', 'SID']) {
    const q = fake({ cookie });
    const client = new QbittorrentClient('http://qbit:8080/', 'admin', 'secret', q.fetchFn);
    assert.equal((await client.torrents()).length, 1, cookie);
    assert.deepEqual(q.calls.map((c) => [c.path, c.cookie]), [['/api/v2/auth/login', null], ['/api/v2/torrents/info', `${cookie}=s1`]], cookie);
  }
});

test('a session gone: signed in again once, the call made again', async () => {
  const q = fake({ expireAfter: 1 });
  const client = new QbittorrentClient('http://qbit:8080', 'admin', 'secret', q.fetchFn);
  await client.torrents();
  await client.torrents();
  assert.deepEqual(q.calls.map((c) => c.path), ['/api/v2/auth/login', '/api/v2/torrents/info', '/api/v2/torrents/info', '/api/v2/auth/login', '/api/v2/torrents/info']);
});

test('a wrong password: said as refused, never shown', async () => {
  const q = fake();
  const client = new QbittorrentClient('http://qbit:8080', 'admin', 'not-it', q.fetchFn);
  const err = await client.torrents().then(() => null, (e: unknown) => e);
  assert.ok(err instanceof TorrentClientError);
  assert.equal((err as Error).message, 'sign-in refused (HTTP 200)');
});

test('started and stopped: qBittorrent 5\'s routes, 4\'s resume and pause when they are missing', async () => {
  for (const v4 of [false, true]) {
    const q = fake({ v4 });
    const client = new QbittorrentClient('http://qbit:8080', 'admin', 'secret', q.fetchFn);
    await client.start('a'.repeat(40));
    await client.stop('a'.repeat(40));
    const paths = q.calls.map((c) => c.path).filter((p) => p !== '/api/v2/auth/login');
    assert.deepEqual(paths, v4
      ? ['/api/v2/torrents/start', '/api/v2/torrents/resume', '/api/v2/torrents/stop', '/api/v2/torrents/pause']
      : ['/api/v2/torrents/start', '/api/v2/torrents/stop']);
  }
});

await run();
