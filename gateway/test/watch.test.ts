// Following Jellyfin: the WebSocket connection (header authentication, keep-alive,
// subscriptions renewed after a reconnection, silent connection replaced), and the watcher
// (playback from Sessions, polling while the socket is down, library events through the
// account configured for them, sweeps).
//
// Run with: npm test

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { JellyfinClient } from '../src/jellyfin.js';
import { LibraryIndex } from '../src/library/index.js';
import { JellyfinSocket, type SocketMessage } from '../src/watch/socket.js';
import { JellyfinWatcher, type WatchEvent } from '../src/watch/watcher.js';
import { API_KEY, newId, startFakeJellyfin } from './helpers/fake-jellyfin.js';
import { assert, run, settle, test } from './helpers/harness.js';

const jf = await startFakeJellyfin();
const silent = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, child() { return silent; }, level: 'silent', silent() {} } as never;
const client = new JellyfinClient(jf.url, API_KEY);
const header = client.socketAuthorization({ client: 'ViewLok server', device: 'test', deviceId: 'test-socket', version: '1' });

const until = async (what: string, cond: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

function socket(extra: Partial<ConstructorParameters<typeof JellyfinSocket>[0]> = {}) {
  const received: SocketMessage[] = [];
  const s = new JellyfinSocket({
    url: jf.url, name: 'test', log: silent, authorization: () => header, onMessage: (m) => received.push(m),
    backoffMs: [50], subscriptions: [{ MessageType: 'SessionsStart', Data: '0,1000' }], ...extra,
  });
  return { s, received };
}

test('the key travels in the Authorization header; subscriptions follow the connection', async () => {
  jf.reset();
  const { s } = socket();
  s.start();
  await until('connected', () => jf.sockets.some((x) => x.sessionsSubscribed));
  const conn = jf.sockets[0]!;
  assert.equal(conn.userId, null, 'an API key connection');
  assert.ok(!conn.conn.request.url!.includes(API_KEY), 'not in the URL');
  assert.equal(conn.conn.request.headers.authorization, header);
  s.stop();
});

test('keep-alive: answered at once and every half period', async () => {
  jf.reset();
  jf.keepAliveSeconds = 0.2; // 100 ms
  const { s } = socket();
  s.start();
  await until('three keep-alives', () => (jf.sockets[0]?.received.filter((m) => (m as SocketMessage).MessageType === 'KeepAlive').length ?? 0) >= 3, 3000);
  s.stop();
});

test('a lost connection is opened again, with its subscriptions; messages reach the handler', async () => {
  jf.reset();
  const states: boolean[] = [];
  const { s, received } = socket({ onConnected: (up) => states.push(up) });
  s.start();
  await until('subscribed', () => jf.sockets.some((x) => x.sessionsSubscribed));
  jf.dropSockets();
  await until('subscribed again', () => s.connections === 2 && jf.sockets.some((x) => x.sessionsSubscribed));
  assert.deepEqual(states, [true, false, true]);
  jf.pushSessions([{ Id: 'x' }]);
  await until('message', () => received.some((m) => m.MessageType === 'Sessions'));
  assert.ok(!received.some((m) => m.MessageType === 'ForceKeepAlive' || m.MessageType === 'KeepAlive'), 'keep-alive stays inside');
  s.stop();
});

test('a refused connection is retried; a silent one is replaced', async () => {
  jf.reset();
  jf.socketRefusal = 401;
  const { s } = socket();
  s.start();
  await until('a few refusals', () => jf.socketRefusal === 401 && s.connections === 0, 300);
  await settle(200);
  jf.socketRefusal = null;
  await until('connected after refusals', () => s.connections === 1);
  s.stop();

  jf.reset();
  jf.keepAliveSeconds = null;
  jf.answerKeepAlive = false;
  const quiet = socket({ silenceMs: 150, watchdogEveryMs: 30 });
  quiet.s.start();
  await until('replaced', () => quiet.s.connections >= 2, 3000);
  quiet.s.stop();
  await settle(100);
  assert.equal(jf.sockets.length, 0, 'stop closes and does not reconnect');
});

/** A watcher on the fake, with its events. */
async function watcher(libraryUser: string | null = null) {
  const db = openDb(':memory:');
  const index = new LibraryIndex(db);
  const w = new JellyfinWatcher({
    jellyfin: client, index, db, log: silent, libraryUser, sessionsPollSeconds: 0.05, progressEveryMs: 0,
    socket: { backoffMs: [50] },
  });
  const events: WatchEvent[] = [];
  w.on((e) => events.push(e));
  return { w, index, events };
}

test('watcher: a full sweep at start, then playback from the Sessions messages', async () => {
  jf.reset();
  const movie = newId();
  jf.addItem({ Id: movie, Type: 'Movie', Name: 'Inception', ProviderIds: { Tmdb: '27205' }, MediaSources: [{ Id: movie, Size: 5 }] });
  const { w, events } = await watcher();
  await w.start();
  assert.deepEqual(events.map((e) => e.kind), ['title-added']);
  await until('subscribed', () => jf.sockets.some((x) => x.sessionsSubscribed));
  const user = newId();
  jf.pushSessions([{ Id: 's', UserId: user, UserName: 'viewer', Client: 'Kodi', NowPlayingItem: { Id: movie, Type: 'Movie', Name: 'Inception' }, PlayState: { PositionTicks: 0, IsPaused: false } }]);
  await until('started', () => events.some((e) => e.kind === 'playback-started'));
  jf.pushSessions([]);
  await until('stopped', () => events.some((e) => e.kind === 'playback-stopped'));
  w.stop();
});

test('watcher: while the sessions socket is down, GET /Sessions is polled', async () => {
  jf.reset();
  jf.socketRefusal = 503;
  const user = newId();
  jf.liveSessions = [{ Id: 's', UserId: user, NowPlayingItem: { Id: newId(), Type: 'Movie' }, PlayState: {} }];
  const { w, events } = await watcher();
  await w.start();
  await until('started by polling', () => events.some((e) => e.kind === 'playback-started'));
  assert.ok(jf.calls('sessions').length >= 1);
  w.stop();
});

test('watcher: LibraryChanged through the configured account (Quick Connect session, renewed when refused)', async () => {
  jf.reset();
  const account = jf.addUser('lokview-library');
  const { w, index, events } = await watcher('LOKVIEW-library');
  await w.start();
  await until('library socket of the account', () => jf.sockets.some((s) => s.userId === account.Id));
  assert.equal(jf.calls('authorize').length, 1);
  const device = jf.devices.find((d) => d.userId === account.Id)!;
  assert.equal(device.deviceId, 'lokview-server-library');
  // The API key connection does not get LibraryChanged; the account's does.
  const ep = newId();
  const series = newId();
  // Saved long ago: only the message can bring them, not the catch-up sweep of the connection.
  const old = '2000-01-01T00:00:00.000Z';
  jf.addItem({ Id: series, Type: 'Series', Name: 'Show', ProviderIds: { Tmdb: '1399' }, DateLastSaved: old });
  jf.addItem({ Id: ep, Type: 'Episode', Name: 'E1', SeriesId: series, ParentIndexNumber: 1, IndexNumber: 1, MediaSources: [{ Id: ep, Size: 9 }], DateLastSaved: old });
  assert.equal(jf.libraryChanged({ ItemsAdded: [series, ep] }), 1);
  await until('added', () => events.filter((e) => e.kind === 'title-added').length === 2);
  assert.equal(index.findItemId('tv', 1399), series);
  const added = events.find((e) => e.kind === 'title-added' && e.title.type === 'Episode');
  assert.ok(added && added.kind === 'title-added' && added.source === 'socket' && added.title.tmdbId === 1399);

  // The account's session is cut: the watcher opens a new one.
  jf.devices = jf.devices.filter((d) => d.userId !== account.Id);
  jf.dropSockets();
  await until('new session', () => jf.calls('authorize').length === 2 && jf.sockets.some((s) => s.userId === account.Id));
  w.stop();
});

test('watcher: no such account: library events by sweeps only, without failing', async () => {
  jf.reset();
  const { w } = await watcher('nobody');
  await w.start();
  await until('sessions socket', () => jf.sockets.some((s) => s.sessionsSubscribed));
  await settle(200);
  assert.ok(!jf.sockets.some((s) => s.userId !== null));
  w.stop();
});

test('the gateway runs the watch unless WATCH_JELLYFIN=false, and stops it on close', async () => {
  jf.reset();
  const env = { JELLYFIN_URL: jf.url, JELLYFIN_API_KEY: API_KEY, LOG_LEVEL: 'silent' };
  const off = buildApp(loadConfig({ ...env, WATCH_JELLYFIN: 'false' }), { db: openDb(':memory:'), logStream: { write() {} } });
  await off.ready();
  assert.equal(off.watcher, null);
  await off.close();
  assert.equal(jf.calls('items').length, 0, 'nothing asked of Jellyfin');

  const on = buildApp(loadConfig({ ...env, LOKVIEW_ACTIVE: 'false' }), { db: openDb(':memory:'), logStream: { write() {} } });
  await on.ready();
  assert.ok(on.watcher);
  await until('swept and subscribed', () => jf.calls('items').length > 0 && jf.sockets.some((s) => s.sessionsSubscribed));
  await on.close();
  await until('closed', () => jf.sockets.length === 0);
});

await run(() => jf.close());
