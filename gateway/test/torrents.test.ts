// The site's torrents for its administrators (servarr/downloads.ts, asked 29/10/2026), at a plain qBittorrent: each read
// as qBittorrent tells it (v4 and v5 states), tied to the *arr's queue item that has it and to the request it serves;
// only the categories Radarr and Sonarr use at that client; paused and resumed at the client; deleted through the *arr
// when one follows it (another release to come), else at the client with its files; a brick's client, its fields over
// the plain reading.
//
// Run with: npm test

import type { FastifyBaseLogger } from 'fastify';
import { openDb } from '../src/db.js';
import type { UserDirectory } from '../src/members/directory.js';
import { RequestStore } from '../src/requests/store.js';
import type { ServarrClient } from '../src/servarr/client.js';
import { categoriesAt, DownloadsService, episodesLabel, followers, plainPhase, type DownloadsClient, type TorrentFields } from '../src/servarr/downloads.js';
import type { Settings } from '../src/settings.js';
import { assert, run, test } from './helpers/harness.js';

const NOW = new Date('2026-10-29T12:00:00Z');
const MENTALIST = 'a'.repeat(40);
const DUNE = 'b'.repeat(40);
const LOOSE = 'c'.repeat(40);
const SEEDING = 'e'.repeat(40);
const ISO = 'f'.repeat(40);

const qbit = (over: Record<string, unknown>) => ({
  hash: MENTALIST, name: 'The.Mentalist.S05.MULTi.1080p', category: 'tv-sonarr', state: 'downloading', progress: 0.62, dlspeed: 5_900_000,
  size: 18_500_000_000, eta: 1340, num_seeds: 12, added_on: 1_798_000_000, ...over,
});

const field = (name: string, value: unknown) => ({ name, value });
const qbitClient = (host: string, port: number, more: Array<{ name: string; value: unknown }>, enable = true) =>
  ({ enable, implementation: 'QBittorrent', fields: [field('host', host), field('port', port), ...more] });

function world(fields?: TorrentFields) {
  const store = new RequestStore(openDb(':memory:'), () => NOW);
  const whole = store.create({ userId: 'u1', tmdbId: 5920, mediaType: 'tv', title: 'The Mentalist', status: 'Approved' });
  const season = store.create({ userId: 'u2', tmdbId: 5920, mediaType: 'tv', title: 'The Mentalist', status: 'Approved', season: 5 });
  const film = store.create({ userId: 'u1', tmdbId: 693134, mediaType: 'movie', title: 'Dune : Deuxième partie', status: 'Approved' });
  const torrents = [
    qbit({}),
    qbit({ hash: DUNE, name: 'Dune.Part.Two.2024.MULTi.2160p', category: 'radarr', state: 'stalledDL', progress: 0.37, dlspeed: 0, num_seeds: 0, eta: 8_640_000 }),
    qbit({ hash: LOOSE, name: 'Something.Else', state: 'missingFiles', progress: 0.1 }),
    qbit({ hash: SEEDING, name: 'Arrival.2016.1080p', category: 'radarr-done', state: 'stoppedUP', progress: 1, dlspeed: 0, eta: 8_640_000 }),
    qbit({ hash: ISO, name: 'debian-13.iso', category: 'linux', state: 'uploading', progress: 1 }),
  ];
  const calls: string[] = [];
  const client: DownloadsClient = {
    torrents: async () => torrents,
    stop: async (h) => void calls.push(`stop ${h}`),
    start: async (h) => void calls.push(`start ${h}`),
    remove: async (h) => void calls.push(`remove ${h}`),
  };
  const sonarrQueue = {
    records: [1, 2, 3].map((e) => ({ id: 100 + e, downloadId: MENTALIST.toUpperCase(), series: { title: 'The Mentalist', tmdbId: 5920 }, episode: { seasonNumber: 5, episodeNumber: e } })),
  };
  const radarrQueue = { records: [{ id: 7, downloadId: DUNE.toUpperCase(), movie: { title: 'Dune: Part Two', tmdbId: 693134 } }] };
  const clients = {
    sonarr: [qbitClient('QBIT', 8090, [field('tvCategory', 'tv-sonarr'), field('tvImportedCategory', '')]), qbitClient('qbit', 8090, [field('tvCategory', 'linux')], false)] as unknown,
    radarr: [qbitClient('qbit', 8090, [field('movieCategory', 'radarr'), field('movieImportedCategory', 'radarr-done')]), qbitClient('elsewhere', 8090, [field('movieCategory', 'linux')])] as unknown,
  };
  const read: string[] = [];
  const servarr = {
    queue: async (_u: string, _k: string, sonarr: boolean) => (sonarr ? sonarrQueue : radarrQueue),
    downloadClients: async (url: string) => {
      read.push(url);
      const answer = url === 'http://sonarr' ? clients.sonarr : clients.radarr;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    deleteQueueItem: async (url: string, _k: string, id: number, fromClient: boolean, blocklist: boolean) => void calls.push(`delete ${url} ${id} ${fromClient} ${blocklist}`),
  } as unknown as ServarrClient;
  const settings: Settings = {
    DownloadBackend: 'servarr', SonarrUrl: 'http://sonarr', SonarrApiKey: 'k', RadarrUrl: 'http://radarr', RadarrApiKey: 'k',
    TorrentClientUrl: 'http://qbit:8090', TorrentClientUsername: 'admin', TorrentClientPassword: 'p',
  };
  const log = { info: () => {}, warn: () => {} } as unknown as FastifyBaseLogger;
  const directory = { name: async (id: string) => (id === 'u2' ? 'Alice' : 'Boss') } as unknown as UserDirectory;
  const clock = { now: NOW.getTime() };
  const service = new DownloadsService({ servarr, settings: () => settings, store, directory, log, torrentClient: () => client, fields, now: () => clock.now });
  return { service, calls, settings, whole, season, film, clients, read, clock };
}

const hashes = (items: { Hash: string }[]) => items.map((i) => i.Hash).sort();

test('the episodes a download holds, said short', () => {
  assert.equal(episodesLabel([]), null);
  assert.equal(episodesLabel([{ season: 5, episode: 3 }]), 'S05E03');
  assert.equal(episodesLabel([{ season: 5, episode: 2 }, { season: 5, episode: 1 }, { season: 5, episode: 22 }]), 'S05E01-E22');
  assert.equal(episodesLabel([{ season: 2, episode: 1 }, { season: 1, episode: 3 }]), 'S01E03 · S02E01');
  const f = followers({ records: [{ id: 1, downloadId: 'not-a-hash' }, { id: 2, downloadId: MENTALIST.toUpperCase(), series: { title: 'X', tmdbId: 1 } }] }, null);
  assert.deepEqual([...f.keys()], [MENTALIST], 'a queue item with no torrent hash is left out');
});

test('where a torrent stands, from qBittorrent\'s state (v4 and v5)', () => {
  assert.equal(plainPhase('queuedDL', 0), 'queued');
  assert.equal(plainPhase('metaDL', 0), 'remote');
  assert.equal(plainPhase('pausedDL', 0.4), 'remote');
  assert.equal(plainPhase('stoppedDL', 0.4), 'remote');
  assert.equal(plainPhase('uploading', 1), 'done');
  assert.equal(plainPhase('pausedUP', 1), 'done');
  assert.equal(plainPhase('error', 0.5), 'error');
  assert.equal(plainPhase('missingFiles', 1), 'error');
});

test('the categories Radarr and Sonarr use at the client: the enabled qBittorrent at its host and port', () => {
  const at = new URL('http://qbit:8090');
  const sonarr = [qbitClient('qbit', 8090, [field('tvCategory', 'tv'), field('tvImportedCategory', 'tv-done')]), qbitClient('qbit', 9000, [field('tvCategory', 'x')])];
  assert.deepEqual([...categoriesAt(sonarr, at, ['tvCategory', 'tvImportedCategory'])!].sort(), ['tv', 'tv-done']);
  assert.deepEqual([...categoriesAt([qbitClient('qbit', 8090, [])], at, ['tvCategory', 'tvImportedCategory'])!], [''], 'no category: the uncategorized torrents');
  assert.equal(categoriesAt([qbitClient('other', 8090, [field('tvCategory', 'tv')])], at, ['tvCategory', 'tvImportedCategory']), null);
  assert.deepEqual([...categoriesAt([qbitClient('qbit', 80, [field('movieCategory', 'radarr')])], new URL('http://qbit/'), ['movieCategory', 'movieImportedCategory'])!], ['radarr']);
});

test('each torrent read as qBittorrent tells it, tied to its *arr and to the request it serves: the season\'s rather than the whole show\'s', async () => {
  const w = world();
  const v = await w.service.list();
  assert.deepEqual([v.Configured, v.Reachable], [true, true]);
  const byHash = new Map(v.Items.map((i) => [i.Hash, i]));
  const m = byHash.get(MENTALIST)!;
  assert.deepEqual([m.Arr, m.Title, m.Episodes, m.Phase, m.Copy, m.RemoteProgress, m.RemoteSpeed, m.Seeds, m.EtaSeconds, m.Files, m.Stopped, m.Stalled],
    ['sonarr', 'The Mentalist', 'S05E01-E03', 'remote', false, 0.62, 5_900_000, 12, 1340, 0, false, false]);
  assert.deepEqual(m.Request, { Id: w.season.id, Title: 'The Mentalist', Season: 5, Episode: null, UserName: 'Alice' });
  const d = byHash.get(DUNE)!;
  assert.deepEqual([d.Arr, d.Phase, d.Stalled, d.RemoteProgress, d.EtaSeconds, d.Request?.Id], ['radarr', 'remote', true, 0.37, null, w.film.id]);
  const loose = byHash.get(LOOSE)!;
  assert.deepEqual([loose.Arr, loose.Request, loose.Phase, loose.Error, loose.RetryAt], [null, null, 'error', null, null]);
  const seeding = byHash.get(SEEDING)!;
  assert.deepEqual([seeding.Phase, seeding.Stopped, seeding.RemoteProgress, seeding.EtaSeconds], ['done', true, 1, null], 'finished and stopped (v5)');
});

test('only the categories Radarr and Sonarr use at that client: another tool\'s torrents are neither listed nor touched', async () => {
  const w = world();
  assert.deepEqual(hashes((await w.service.list()).Items), [MENTALIST, DUNE, LOOSE, SEEDING].sort());
  assert.equal(await w.service.act(ISO, 'stop'), false);
  assert.equal(await w.service.remove(ISO), 'not-found');
  assert.deepEqual(w.calls, []);
});

test('the categories read again after a minute, the last ones kept while neither *arr answers', async () => {
  const w = world();
  await w.service.list();
  await w.service.list();
  assert.equal(w.read.length, 2, 'Radarr and Sonarr asked once');
  w.clock.now += 61_000;
  w.clients.sonarr = new Error('down');
  w.clients.radarr = new Error('down');
  assert.deepEqual(hashes((await w.service.list()).Items), [MENTALIST, DUNE, LOOSE, SEEDING].sort());
  assert.equal(w.read.length, 4);
});

test('no download client of Radarr or Sonarr at that address: every torrent listed', async () => {
  const w = world();
  w.clients.sonarr = [];
  w.clients.radarr = [qbitClient('qbit', 8091, [field('movieCategory', 'radarr')])];
  assert.equal((await w.service.list()).Items.length, 5);
});

test('a brick\'s client with fields of its own: what it reads over the plain way, every category when it sees the site\'s alone', async () => {
  const w = world({ scoped: true, read: (t, plain) => (t.hash === MENTALIST ? { Copy: true, Phase: 'local', LocalProgress: 0.5, Hash: 'x', Arr: 'radarr' } : { Seeds: plain.Seeds + 1 }) });
  const v = await w.service.list();
  assert.equal(v.Items.length, 5);
  assert.equal(w.read.length, 0, 'no download client read');
  const m = v.Items.find((i) => i.Hash === MENTALIST)!;
  assert.deepEqual([m.Copy, m.Phase, m.LocalProgress, m.Arr], [true, 'local', 0.5, 'sonarr'], 'its hash and what follows it stay the core\'s');
  assert.equal(v.Items.find((i) => i.Hash === DUNE)!.Seeds, 1);
});

test('paused and resumed at the client, only the site\'s own', async () => {
  const w = world();
  assert.equal(await w.service.act(MENTALIST, 'stop'), true);
  assert.equal(await w.service.act(DUNE.toUpperCase(), 'start'), true);
  assert.equal(await w.service.act('d'.repeat(40), 'stop'), false, 'not one the client has');
  assert.deepEqual(w.calls, [`stop ${MENTALIST}`, `start ${DUNE}`]);
});

test('deleted through the *arr that follows it (another release to come), else at the client with its files', async () => {
  const w = world();
  assert.equal(await w.service.remove(MENTALIST), 'replaced');
  assert.equal(await w.service.remove(LOOSE), 'removed');
  assert.equal(await w.service.remove('d'.repeat(40)), 'not-found');
  assert.deepEqual(w.calls, ['delete http://sonarr 101 true true', `remove ${LOOSE}`]);
});

test('no torrent client set: nothing asked', async () => {
  const w = world();
  w.settings.TorrentClientUrl = '';
  assert.deepEqual(await w.service.list(), { Configured: false, Reachable: false, Items: [] });
  assert.equal(await w.service.remove(MENTALIST), 'not-configured');
});

await run();
