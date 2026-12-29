// Seasons taken out of packs Sonarr will not take (servarr/packs.ts, servarr/pack-fallback.ts, asked 28/10/2026): the
// names and files read, then the fallback and an administrator's torrent against an in-memory Sonarr, Prowlarr and
// torrent client. The real calls were made by hand on 28/10/2026 (The Last Man on Earth S01 out of an indexer's
// integral: 12 files of 66 fetched, imported by Sonarr).
//
// Run with: npm test

import type { FastifyBaseLogger } from 'fastify';
import { openDb } from '../src/db.js';
import { KeyedLock } from '../src/requests/locks.js';
import type { RequestRecord } from '../src/requests/model.js';
import { RequestStore } from '../src/requests/store.js';
import type { Json, ServarrClient } from '../src/servarr/client.js';
import { matchesSource, PACK_FALLBACK_AFTER_MS, PackFallback, packOutcomeDto, pageKey, parseReleases, parseSource, rebased, runsOf, seasonNeeds, type TorrentClient } from '../src/servarr/pack-fallback.js';
import { fileEpisodes, holdsSeason, packMark, packOrder, releaseScope, releaseTokens, rewrittenTitle, seasonEpisodes, selectFiles, speaksFrench, titleWords } from '../src/servarr/packs.js';
import type { ClientFile } from '../src/servarr/qbittorrent.js';
import { torrentFiles, torrentHash } from '../src/servarr/torrent-file.js';
import type { Settings } from '../src/settings.js';
import { assert, run, test } from './helpers/harness.js';

const TLMOE = ['The Last Man on Earth'];
const mark = (title: string, names = TLMOE, year: number | null = 2015) => {
  const tokens = releaseTokens(title);
  const from = titleWords(tokens, names, year);
  return from === null ? undefined : packMark(tokens, from)?.seasons ?? null;
};

// ---- names

test('an integral or several seasons are told from one season; another show of the same name is not this one', () => {
  assert.equal(mark('The Last Man On Earth INTEGRALE MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH'), 'all');
  assert.equal(mark('The.Last.Man.on.Earth.iNTEGRALE.MULTi.1080p.WEB.H264-FW.FRENCH'), 'all');
  assert.equal(mark('The Last Man On Earth.Integrale.French.720p.WEBRip.H264  [Highpnoze]'), 'all');
  assert.equal(mark("The Last Man on Earth L'Intégrale VFF 1080p"), 'all');
  assert.equal(mark('The Last Man on Earth Complete Series 1080p'), 'all');
  assert.equal(mark('The.Last.Man.on.Earth.2015.COMPLETE.MULTi.1080p'), 'all', 'its year after its title');
  assert.deepEqual(mark('The.Last.Man.on.Earth.S01-02-03.VFF.720p.HDTV.AC3.5.1.x264-SH0W.FRENCH'), [1, 2, 3]);
  assert.deepEqual(mark('The.Last.Man.on.Earth.S01-S04.MULTi.1080p'), [1, 2, 3, 4]);
  assert.deepEqual(mark('The Last Man on Earth S01 - S03 MULTi'), [1, 2, 3]);
  assert.deepEqual(mark('The Last Man on Earth S02-04 MULTi'), [2, 3, 4]);
  assert.deepEqual(mark('The Last Man on Earth S01 à S04 FRENCH'), [1, 2, 3, 4]);
  assert.deepEqual(mark('The.Last.Man.on.Earth.S01.S02.MULTi'), [1, 2]);
  assert.deepEqual(mark('The Last Man on Earth Saisons 1 à 4 MULTi'), [1, 2, 3, 4]);
  assert.deepEqual(mark('The Last Man on Earth Season 1-2 1080p'), [1, 2]);
  assert.equal(mark('The.Last.Man.on.Earth.S04.VFF.720p.HDTV.AC3.5.1.x264-SH0W.FRENCH'), null, 'one season: Sonarr\'s business');
  assert.equal(mark('The.Last.Man.on.Earth.S04E16.FRENCH.720p.HDTV.x264-SH0W.mkv'), null);
  assert.equal(mark('The Last Man on Earth S01 - 1080p'), null, 'a resolution is no season');
  assert.equal(mark('The.Last.Man.on.Earth.1964.VOSTFR.DVDRIP.x264.AAC-Prem'), undefined, 'the 1964 film is not the 2015 show');
  assert.equal(mark('The Last Man on Earth Night INTEGRALE'), null, 'a longer name is another show');
  assert.equal(mark('Lee Small - The Last Man On Earth (Japan Edition) 2023 [FLAC 16 Bit 44.1 KHz]'), undefined);
  assert.equal(mark('Doctor.Who.2005.INTEGRALE.MULTi', ['Doctor Who (2005)'], 2005), 'all', 'a year in the series\' name');
  assert.equal(mark("Grey's.Anatomy.S01-S03.MULTi", ['Grey’s Anatomy'], null) !== undefined, true, 'punctuation aside');
  assert.ok(holdsSeason('all', 7) && holdsSeason([1, 2], 2) && !holdsSeason([1, 2], 3));
});

test('Sonarr is given a season pack\'s name: the series as Sonarr writes it, the season, the release\'s words as they are', () => {
  const name = (title: string, season = 1, episode: number | null = null) => rewrittenTitle('The Last Man on Earth', title, TLMOE, 2015, season, episode);
  assert.equal(name('The Last Man On Earth INTEGRALE MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH'), 'The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
  assert.equal(name('The.Last.Man.on.Earth.S01-02-03.VFF.720p.HDTV.AC3.5.1.x264-SH0W.FRENCH', 2), 'The Last Man on Earth S02 VFF.720p.HDTV.AC3.5.1.x264-SH0W.FRENCH');
  assert.equal(name('The Last Man on Earth Saisons 1 à 4 MULTi 1080p', 3), 'The Last Man on Earth S03 MULTi 1080p');
  assert.equal(name('The.Last.Man.On.Earth.S01.VOSTFR.DVDRip.x264-ARK01'), 'The Last Man on Earth S01 VOSTFR.DVDRip.x264-ARK01', 'one season: its numbering replaced');
  assert.equal(name('The.Last.Man.On.Earth.S01.VOSTFR.DVDRip.x264-ARK01', 1, 5), 'The Last Man on Earth S01E05 VOSTFR.DVDRip.x264-ARK01');
  assert.equal(name('Le.Dernier.Homme.S01-S04.MULTi.1080p', 2), 'The Last Man on Earth S02 MULTi.1080p', 'another name: what follows its numbering');
  assert.equal(name('Le Dernier Homme MULTi'), 'The Last Man on Earth S01 Le Dernier Homme MULTi');
});

test('a file\'s episodes: ranges, doubles, 1x01; nothing for other files and samples', () => {
  const eps = (path: string) => fileEpisodes(path).map((e) => `${e.season}x${e.episode}`);
  assert.deepEqual(eps('P/The Last Man on Earth S01E01-E02 Alive in Tucson & The Elephant in the Room - Papaya.mkv'), ['1x1', '1x2']);
  assert.deepEqual(eps('P/The Last Man on Earth S01E03 Raisin Balls and Wedding Bells - Papaya.mkv'), ['1x3']);
  assert.deepEqual(eps('P/Show.S02E01E02.1080p.mkv'), ['2x1', '2x2']);
  assert.deepEqual(eps('P/Show.S02E01-03.1080p.mkv'), ['2x1', '2x2', '2x3']);
  assert.deepEqual(eps('P/Show.S02E05-720p.mkv'), ['2x5'], 'a resolution is no episode');
  assert.deepEqual(eps('P/Show - 3x07 - Title.avi'), ['3x7']);
  assert.deepEqual(eps('P/Show.1920x1080.S01E01.mp4'), ['1x1'], 'a resolution is no 1x01');
  assert.deepEqual(eps('P/Show.S01E01.nfo'), []);
  assert.deepEqual(eps('P/Sample/Show.S01E01.mkv'), []);
  assert.deepEqual(eps('P/Show.S01E01-sample.mkv'), []);
});

const papaya = () => {
  const s1 = ['S01E01-E02 Alive', ...Array.from({ length: 11 }, (_, k) => `S01E${String(k + 3).padStart(2, '0')} Episode`)];
  const s2 = Array.from({ length: 18 }, (_, k) => `S02E${String(k + 1).padStart(2, '0')} Episode`);
  return [
    ...s1.map((n) => [`The Last Man On Earth S01 1080p Multi X265 10bit - Papaya/The Last Man on Earth ${n} - Papaya.mkv`, 250_000_000] as const),
    ...s2.map((n) => [`The Last Man On Earth S02 1080p Multi X265 10bit - Papaya/The Last Man on Earth ${n} - Papaya.mkv`, 240_000_000] as const),
    ['The Last Man On Earth S02 1080p Multi X265 10bit - Papaya/infos.nfo', 1_000] as const,
  ];
};
const thirteen = Array.from({ length: 13 }, (_, k) => k + 1);

test('a season\'s files are chosen, and the episodes it lacks named', () => {
  const files = papaya().map(([path, size], index) => ({ index, path: `The Last Man On Earth INTEGRALE/${path}`, size }));
  const s1 = selectFiles(files, 1, null, thirteen);
  assert.equal(s1.files.length, 12, '13 episodes in 12 files');
  assert.equal(s1.size, 12 * 250_000_000);
  assert.deepEqual(s1.lacking, []);
  assert.deepEqual(selectFiles(files, 1, null, [...thirteen, 14]).lacking, [14]);
  const one = selectFiles(files, 2, 7, [7]);
  assert.deepEqual(one.files.map((f) => f.index), [12 + 6], 'an episode: its file alone');
  assert.equal(selectFiles(files, 3, null, [1]).files.length, 0);
});

test('the season written again before the episode (Channel Zero S04, 22/12/2026): that episode, unless the season has one of that number', () => {
  const dir = 'Channel.Zero.2016.MULTI.S04.1080P.WEBDL-Repack.x264-[REDISDEAD]';
  const files = [['404', 'Quand éclate la colère…'], ['402', 'Le Gardien'], ['403', "Maux d'amour"], ['401', 'La porte des secrets'], ['405', 'Tu m’appartiens'], ['406', 'Nous deux']]
    .map(([n, name], index) => ({ index, path: `${dir}/[S04.E${n}] Channel Zero - The Dream Door - ${name}.mkv`, size: 1_000 + index }));
  const six = [1, 2, 3, 4, 5, 6];
  const all = selectFiles(files, 4, null, six, six);
  assert.equal(all.files.length, 6);
  assert.deepEqual(all.lacking, []);
  const third = selectFiles(files, 4, [3], [3], six);
  assert.deepEqual([third.files.map((f) => f.index), third.lacking], [[2], []], 'an episode: its file alone');

  const soap = Array.from({ length: 200 }, (_, k) => k + 1);
  assert.deepEqual(seasonEpisodes('Soap.S01E150.mkv', 1, soap), [150], 'a real 150th episode');
  assert.deepEqual(seasonEpisodes('Show.S04E07.mkv', 4, six), [7], 'an episode the season does not have stays as written');
  assert.deepEqual(seasonEpisodes('Show.S04E407.mkv', 4, six), [407], 'nor is it one written again');
  assert.deepEqual(seasonEpisodes('Show.S04E503.mkv', 4, six), [503], 'another season\'s number');
  assert.deepEqual(seasonEpisodes('Show.S10E1004.mkv', 10, six), [4]);
  assert.deepEqual(seasonEpisodes('Show.S04E401E402.mkv', 4, six), [1, 2]);
  assert.deepEqual(seasonEpisodes('Show.S03E301.mkv', 4, six), []);
});

test('MULTi first, then French, then the most seeded, then the smallest', () => {
  const list = [
    { title: 'Show INTEGRALE VOSTFR 1080p', seeders: 90, size: 1 },
    { title: 'Show INTEGRALE MULTi 1080p', seeders: 3, size: 9 },
    { title: 'Show INTEGRALE TRUEFRENCH 720p', seeders: 3, size: 5 },
    { title: 'Show INTEGRALE MULTi 2160p', seeders: 40, size: 50 },
  ].sort(packOrder);
  assert.deepEqual(list.map((r) => r.title), ['Show INTEGRALE MULTi 2160p', 'Show INTEGRALE MULTi 1080p', 'Show INTEGRALE TRUEFRENCH 720p', 'Show INTEGRALE VOSTFR 1080p']);
  assert.ok(speaksFrench('x.VFF.x') && speaksFrench('x MULTi.FRENCH') && !speaksFrench('x.VOSTFR.x') && !speaksFrench('x.SUBFRENCH.x'));
});

test('a torrent named by its page or its hash; Prowlarr\'s links at another of its addresses', () => {
  assert.deepEqual(parseSource('  52A12C5AC97DE787880774DD2CCAFD75160F895D '), { hash: '52a12c5ac97de787880774dd2ccafd75160f895d' });
  assert.deepEqual(parseSource('magnet:?xt=urn:btih:52a12c5ac97de787880774dd2ccafd75160f895d&dn=x'), { hash: '52a12c5ac97de787880774dd2ccafd75160f895d' });
  assert.deepEqual(parseSource('https://www.tracker.example/torrent/379783'), { page: 'tracker.example/torrent/379783' });
  assert.equal(parseSource('The Last Man on Earth'), null);
  assert.equal(parseSource('ftp://x/y'), null);
  assert.equal(pageKey('http://Tracker.example/torrent/379783/'), 'tracker.example/torrent/379783');
  const [release] = parseReleases([{
    protocol: 'torrent', title: 'T', guid: 'https://www.tracker.example/torznab/api?t=get&token=x', infoUrl: 'https://www.tracker.example/torrent/379783',
    infoHash: '52A12C5AC97DE787880774DD2CCAFD75160F895D', seeders: 58, indexerId: 3, downloadUrl: 'http://localhost:9696/3/download?apikey=K&link=L',
  }, { protocol: 'usenet', title: 'N', guid: 'n' }]);
  assert.ok(release && matchesSource(release, parseSource('https://www.tracker.example/torrent/379783')!));
  assert.ok(matchesSource(release!, parseSource('52a12c5ac97de787880774dd2ccafd75160f895d')!));
  assert.ok(!matchesSource(release!, parseSource('https://www.tracker.example/torrent/1')!));
  assert.equal(rebased('http://localhost:9696/3/download?apikey=K&link=L', 'http://prowlarr:9696/'), 'http://prowlarr:9696/3/download?apikey=K&link=L');
  assert.equal(rebased('http://localhost:9696/prowlarr/3/download?apikey=K', 'http://p:1/prowlarr'), 'http://p:1/prowlarr/3/download?apikey=K');
});

test('what a season needs: aired episodes without a good file (French, for a show not French at first)', () => {
  const now = Date.parse('2026-10-28T00:00:00Z');
  const episodes = [
    { seasonNumber: 1, episodeNumber: 1, airDateUtc: '2015-03-01T00:00:00Z', episodeFileId: 7 },
    { seasonNumber: 1, episodeNumber: 2, airDateUtc: '2015-03-08T00:00:00Z', episodeFileId: 8 },
    { seasonNumber: 1, episodeNumber: 3, airDateUtc: '2015-03-15T00:00:00Z', episodeFileId: 0 },
    { seasonNumber: 1, episodeNumber: 4, airDateUtc: '2027-01-01T00:00:00Z', episodeFileId: 0 },
    { seasonNumber: 0, episodeNumber: 1, airDateUtc: '2015-01-01T00:00:00Z', episodeFileId: 0 },
  ];
  const files = new Map<number, Json>([[7, { languages: [{ id: 1, name: 'English' }] }], [8, { languages: [{ id: 2, name: 'French' }, { id: 1, name: 'English' }] }]]);
  const english = seasonNeeds(episodes, files, false, 1, null, now);
  assert.deepEqual(english.need, [1, 3], 'without French, or without a file; never one still to air');
  assert.equal(english.allAired, false);
  assert.equal(english.good, 1);
  assert.equal(english.withFile, 2);
  assert.deepEqual(seasonNeeds(episodes, files, true, 1, null, now).need, [3], 'a French show: any file will do');
  assert.deepEqual(seasonNeeds(episodes, files, false, 1, 2, now).need, [], 'one episode');
});

// ---- the fallback and an administrator's torrent

/** A .torrent: bencoded, its pieces a dummy. */
function bencode(v: unknown): Buffer {
  if (typeof v === 'number') return Buffer.from(`i${v}e`);
  if (typeof v === 'string' || Buffer.isBuffer(v)) {
    const b = Buffer.isBuffer(v) ? v : Buffer.from(v);
    return Buffer.concat([Buffer.from(`${b.length}:`), b]);
  }
  if (Array.isArray(v)) return Buffer.concat([Buffer.from('l'), ...v.map(bencode), Buffer.from('e')]);
  const o = v as Record<string, unknown>;
  return Buffer.concat([Buffer.from('d'), ...Object.keys(o).sort().flatMap((k) => [bencode(k), bencode(o[k])]), Buffer.from('e')]);
}
const torrentOf = (name: string, files: readonly (readonly [string, number])[]) =>
  bencode({ announce: 'http://t/announce', info: { name, 'piece length': 16384, pieces: Buffer.alloc(20), files: files.map(([p, length]) => ({ length, path: p.split('/') })) } });

const INTEGRAL = torrentOf('The Last Man On Earth INTEGRALE MULTi 1080p WEB-DL X265 10bit-Papaya', papaya());
const INTEGRAL_HASH = torrentHash(INTEGRAL);
const VOSTFR_PACK = torrentOf('TLMOE INTEGRALE VOSTFR', papaya());
const NOW = new Date('2026-10-28T02:00:00Z');

const SETTINGS = {
  DownloadBackend: 'servarr', SonarrUrl: 'http://sonarr', SonarrApiKey: 'k', SonarrRootFolderPath: '/tv', SonarrQualityProfileId: 5,
  ProwlarrUrl: 'http://prowlarr:9696', ProwlarrApiKey: 'pk', TorrentClientUrl: 'http://qbit:8090', TorrentClientUsername: 'u', TorrentClientPassword: 'p',
  PackFallbackEnabled: true,
} as unknown as Settings;

function world(o: {
  queue?: Json[]; files?: Json[]; fileIds?: Record<number, number>; decision?: Json; grabbed?: boolean; frenchFirst?: boolean; releases?: Json[];
  /** The show's original language, English unless said; Sonarr's history of it. */
  original?: Json; history?: Json[];
  /** More .torrent files Prowlarr hands over, by their link. */
  torrents?: Record<string, Buffer>;
} = {}) {
  const pushes: Json[] = [];
  const deleted: [number, boolean, boolean][] = [];
  const failed: number[] = [];
  const queries: string[] = [];
  const episodes = [
    ...thirteen.map((n) => ({ id: 100 + n, seasonNumber: 1, episodeNumber: n, airDateUtc: '2015-03-01T00:00:00Z', episodeFileId: o.fileIds?.[n] ?? 0 })),
    ...Array.from({ length: 18 }, (_, k) => ({ id: 200 + k, seasonNumber: 2, episodeNumber: k + 1, airDateUtc: '2016-01-01T00:00:00Z', episodeFileId: 0 })),
  ];
  const releases = o.releases ?? [
    {
      protocol: 'torrent', title: 'The Last Man On Earth INTEGRALE MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH', guid: 'g1', size: 20e9, seeders: 58, leechers: 0,
      indexerId: 3, infoUrl: 'https://www.tracker.example/torrent/379783', infoHash: INTEGRAL_HASH, publishDate: '2018-12-30T18:24:32Z',
      downloadUrl: 'http://prowlarr:9696/3/download?apikey=pk&link=integral',
    },
    {
      protocol: 'torrent', title: 'The Last Man On Earth INTEGRALE VOSTFR 1080p', guid: 'g2', size: 19e9, seeders: 300, indexerId: 3,
      downloadUrl: 'http://prowlarr:9696/3/download?apikey=pk&link=vostfr',
    },
    { protocol: 'torrent', title: 'The.Last.Man.On.Earth.S01.VOSTFR.DVDRip.x264-ARK01', guid: 'g3', size: 2e9, seeders: 2, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=s01' },
  ];
  const servarr = {
    async downloadClients() {
      return [
        { id: 1, name: 'qBittorrent', implementation: 'QBittorrent', enable: true, fields: [{ name: 'host', value: 'rdt-client' }, { name: 'port', value: 6500 }, { name: 'tvCategory', value: 'sonarr' }] },
        { id: 2, name: 'qBittorrent', implementation: 'QBittorrent', enable: true, fields: [{ name: 'host', value: 'qbit' }, { name: 'port', value: 8090 }, { name: 'tvCategory', value: 'sonarr' }] },
      ];
    },
    async indexers() { return [{ id: 22, name: 'Tracker (API) (Prowlarr)', fields: [{ name: 'baseUrl', value: 'http://prowlarr-from-sonarr:9696/3/' }] }]; },
    async seriesByTvdb(_u: string, _k: string, tvdbId: number) {
      return tvdbId === 281622 ? {
        id: 163, title: 'The Last Man on Earth', year: 2015, tvdbId, alternateTitles: [],
        originalLanguage: o.original ?? (o.frenchFirst ? { id: 2, name: 'French' } : { id: 1, name: 'English' }),
        seasons: [{ seasonNumber: 0, monitored: false }, { seasonNumber: 1, monitored: true }, { seasonNumber: 2, monitored: true }],
      } : null;
    },
    async episodes() { return episodes; },
    async episodeFiles() { return o.files ?? []; },
    async queue() { return { records: o.queue ?? [] }; },
    async prowlarrSearch(_u: string, _k: string, query: string) { queries.push(query); return releases; },
    async pushRelease(_u: string, _k: string, body: Json) { pushes.push(body); return [o.decision ?? { approved: true, temporarilyRejected: false, rejections: [] }]; },
    async grabsOf() { return { totalRecords: o.grabbed === false ? 0 : 13 }; },
    async deleteQueueItem(_u: string, _k: string, id: number, fromClient: boolean, blocklist: boolean) { deleted.push([id, fromClient, blocklist]); },
    async historyOf() { return o.history ?? []; },
    async markFailed(_u: string, _k: string, id: number) { failed.push(id); o.history!.push({ ...o.history!.find((h) => h.id === id)!, id: id + 1000, eventType: 'downloadFailed' }); },
  } as unknown as ServarrClient;
  const fetched: string[] = [];
  const fetchFn = (async (url: string) => {
    fetched.push(url);
    if (url.endsWith('link=integral')) return new Response(new Uint8Array(INTEGRAL));
    if (url.endsWith('link=vostfr')) return new Response(new Uint8Array(VOSTFR_PACK));
    const more = o.torrents?.[new URL(url).searchParams.get('link') ?? ''];
    if (more) return new Response(new Uint8Array(more));
    return new Response(null, { status: 302, headers: { location: 'magnet:?xt=urn:btih:0000000000000000000000000000000000000000' } });
  }) as typeof fetch;
  const client = {
    calls: [] as string[],
    torrents: new Map<string, { category: string; files: ClientFile[]; started: boolean }>(),
    has: async (hash: string) => client.torrents.has(hash),
    async addStopped(torrent: Buffer, category: string) {
      const hash = torrentHash(torrent);
      client.calls.push(`add ${category}`);
      client.torrents.set(hash, { category, started: false, files: torrentFiles(torrent).files.map((f) => ({ index: f.index, name: f.path, size: f.size, priority: 1 })) });
    },
    async files(hash: string) { return client.torrents.get(hash)?.files ?? []; },
    async filePriority(hash: string, indexes: readonly number[], priority: number) {
      client.calls.push(`prio ${indexes.length} ${priority}`);
      for (const f of client.torrents.get(hash)!.files) if (indexes.includes(f.index)) f.priority = priority;
    },
    async start(hash: string) { client.calls.push('start'); client.torrents.get(hash)!.started = true; },
    async remove(hash: string) { client.calls.push('remove'); client.torrents.delete(hash); },
  };
  const lines: string[] = [];
  const log = { info: (x: unknown, m: string) => lines.push(`${m} ${JSON.stringify(x)}`), warn: (x: unknown, m: string) => lines.push(`WARN ${m} ${JSON.stringify(x)}`), debug: () => undefined } as unknown as FastifyBaseLogger;
  const store = new RequestStore(openDb(':memory:'), () => NOW);
  let clock = NOW;
  const packs = new PackFallback({
    servarr, scopes: { sonarrScopeOf: async (r: RequestRecord) => ({ tvdbId: 281622, season: r.season }) }, store, settings: () => SETTINGS,
    titles: new KeyedLock(), log, now: () => clock, fetchFn, torrentClient: () => client as TorrentClient,
  });
  const request = (fields: Partial<RequestRecord> = {}) => store.create({
    userId: 'u', tmdbId: 61888, mediaType: 'tv', title: 'The Last Man on Earth', status: 'Approved', season: 1,
    dispatchedAt: new Date(NOW.getTime() - 3600_000).toISOString(), ...fields,
  });
  return { packs, client, pushes, deleted, failed, queries, fetched, lines, store, request, later: (ms: number) => { clock = new Date(clock.getTime() + ms); } };
}

test('on its own: the season\'s files of the French integral, handed to Sonarr as its season pack, then started', async () => {
  const w = world();
  w.request();
  assert.equal(await w.packs.fallback(), 1);
  assert.deepEqual(w.queries.sort(), ['The Last Man on Earth', 'The Last Man on Earth complete', 'The Last Man on Earth integrale']);
  assert.deepEqual(w.client.calls, ['add sonarr', 'prio 19 0', 'start'], 'stopped, the 19 files of season 2 left out, started once grabbed');
  const kept = w.client.torrents.get(INTEGRAL_HASH)!.files.filter((f) => f.priority > 0);
  assert.equal(kept.length, 12);
  assert.equal(w.pushes.length, 1);
  assert.deepEqual(w.pushes[0], {
    title: 'The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH',
    downloadUrl: 'http://prowlarr-from-sonarr:9696/3/download?apikey=pk&link=integral', protocol: 'torrent', publishDate: '2018-12-30T18:24:32Z',
    indexerId: 22, indexer: 'Tracker (API) (Prowlarr)', downloadClientId: 2, size: 12 * 250_000_000, seeders: 58, leechers: 0, infoHash: INTEGRAL_HASH, tvdbId: 281622,
  }, 'the torrent client, Sonarr\'s own indexer and address of Prowlarr, the season\'s size');
  assert.deepEqual(w.fetched, ['http://prowlarr:9696/3/download?apikey=pk&link=integral'], 'the French one first; the season pack is Sonarr\'s');
  assert.equal(await w.packs.fallback(), 0, 'not looked for again at once');
  assert.equal(w.pushes.length, 1);
});

test('on its own: not before Sonarr searched, nor for a season with a good file, still airing, on its way in French, or switched off', async () => {
  const fresh = world();
  fresh.request({ dispatchedAt: new Date(NOW.getTime() - PACK_FALLBACK_AFTER_MS + 60_000).toISOString() });
  assert.equal(await fresh.packs.fallback(), 0);
  assert.equal(fresh.queries.length, 0, 'sent a minute too early');
  assert.equal(PACK_FALLBACK_AFTER_MS, 3 * 60_000, '3 min (09/11/2026)');
  const due = world();
  due.request({ dispatchedAt: new Date(NOW.getTime() - PACK_FALLBACK_AFTER_MS).toISOString() });
  await due.packs.fallback();
  assert.ok(due.queries.length > 0, 'sent 3 min ago: looked for');
  const good = world({ fileIds: { 3: 9 }, files: [{ id: 9, languages: [{ id: 2, name: 'French' }, { id: 1, name: 'English' }] }] });
  good.request();
  assert.equal(await good.packs.fallback(), 0, 'one episode already in French: the season is not taken again');
  const french = world({ queue: [{ id: 5, seriesId: 163, downloadId: 'D', languages: [{ id: 2, name: 'French' }], episode: { seasonNumber: 1, episodeNumber: 1 } }] });
  french.request();
  assert.equal(await french.packs.fallback(), 0, 'French on its way');
  const off = world();
  off.request();
  const packs = new PackFallback({ ...(off.packs as unknown as { o: ConstructorParameters<typeof PackFallback>[0] }).o, settings: () => ({ ...SETTINGS, PackFallbackEnabled: false }) as Settings });
  assert.equal(await packs.fallback(), 0);
  const denied = world();
  denied.request({ status: 'Denied' });
  assert.equal(await denied.packs.fallback(), 0);
  assert.equal(off.pushes.length + good.pushes.length + french.pushes.length + denied.pushes.length, 0);
});

test('on its own: a download without French gives way to a French pack, removed from the queue but not blocklisted', async () => {
  const w = world({ queue: [1, 2].map((n) => ({ id: 30 + n, seriesId: 163, downloadId: 'VOST', languages: [{ id: 1, name: 'English' }], episode: { seasonNumber: 1, episodeNumber: n } })) });
  w.request();
  assert.equal(await w.packs.fallback(), 1);
  assert.equal(w.pushes[0]!.title, 'The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
  assert.deepEqual(w.deleted, [[32, true, false]], 'one removal for the download');
});

test('on its own: an available season whose files lack French, for 30 days', async () => {
  const fileIds = Object.fromEntries(thirteen.map((n) => [n, 50 + n]));
  const files = thirteen.map((n) => ({ id: 50 + n, languages: [{ id: 1, name: 'English' }] }));
  const w = world({ fileIds, files, releases: [] });
  w.request({ status: 'Available', availableAt: new Date(NOW.getTime() - 40 * 86_400_000).toISOString() });
  assert.equal(await w.packs.fallback(), 0);
  assert.equal(w.queries.length, 0, 'available 40 days ago: no more');
  const v = world({ fileIds, files });
  v.request({ status: 'Available', availableAt: new Date(NOW.getTime() - 2 * 86_400_000).toISOString() });
  assert.equal(await v.packs.fallback(), 1);
  assert.equal(v.fetched.length, 1, 'the French pack only: the VOSTFR one would not do');
  const french = world({ fileIds, files, frenchFirst: true });
  french.request({ status: 'Available', availableAt: new Date(NOW.getTime() - 2 * 86_400_000).toISOString() });
  assert.equal(await french.packs.fallback(), 0, 'a French show\'s files will do');
});

// ---- episodes, and names Sonarr does not know (21/12/2026)

test('on its own: available episodes whose files lack the original language: the release that promised it marked failed, then a MULTi alone', async () => {
  const [fr, en, es] = [{ id: 2, name: 'French' }, { id: 1, name: 'English' }, { id: 3, name: 'Spanish' }];
  const history: Json[] = [7, 8].flatMap((n) => [
    { id: n, eventType: 'grabbed', downloadId: 'LIAR', episodeId: 100 + n, languages: [fr, es], date: '2026-10-27T00:00:00Z' },
    { id: 10 + n, eventType: 'downloadFolderImported', downloadId: 'LIAR', episodeId: 100 + n, data: { fileId: String(n) }, date: '2026-10-27T01:00:00Z' },
  ]);
  const integral = { protocol: 'torrent', guid: 'g1', size: 20e9, seeders: 5, leechers: 0, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=integral' };
  const world2 = (title: string, languages: Json[]) => world({
    original: es, history: structuredClone(history), fileIds: { 7: 7, 8: 8 }, files: [7, 8].map((id) => ({ id, languages })), releases: [{ ...integral, title }],
  });
  const available = { status: 'Available' as const, availableAt: new Date(NOW.getTime() - 3600_000).toISOString() };
  const ask = (w: ReturnType<typeof world>) => { for (const episode of [7, 8]) w.request({ episode, ...available }); };

  const w = world2('The Last Man On Earth INTEGRALE MULTi 1080p WEB', [fr, en]);
  ask(w);
  assert.equal(await w.packs.fallback(), 0);
  assert.equal(w.failed.length, 1, 'the pack marked once');
  assert.equal(w.queries.length, 0, 'Sonarr searches first');
  assert.equal(await w.packs.fallback(), 1);
  assert.equal(w.failed.length, 1);
  assert.equal(w.pushes[0]!.title, 'The Last Man on Earth S01E07E08 MULTi 1080p WEB');

  const vff = world2('The Last Man On Earth INTEGRALE VFF 1080p WEB', [fr, en]);
  ask(vff);
  await vff.packs.fallback();
  assert.equal(await vff.packs.fallback(), 0, 'French alone would not bring the original');
  assert.equal(vff.fetched.length, 0);

  const both = world2('The Last Man On Earth INTEGRALE MULTi 1080p WEB', [fr, es]);
  ask(both);
  assert.equal(await both.packs.fallback(), 0, 'both languages: nothing to look for');
  assert.equal(both.queries.length + both.failed.length, 0);
});

test('what a release\'s name holds after the title; episodes in runs next to each other', () => {
  const scope = (title: string) => {
    const tokens = releaseTokens(title);
    const from = titleWords(tokens, ['Fauda', 'Innocent'], null);
    return from === null ? undefined : releaseScope(tokens, from);
  };
  assert.deepEqual(scope('Fauda.S03.MULTI.VFF.1080p.WEB'), { seasons: [3], episodes: null, several: false });
  assert.deepEqual(scope('Fauda Saison 3 MULTi'), { seasons: [3], episodes: null, several: false });
  assert.deepEqual(scope('Fauda.S03E12.FiNAL.MULTi.1080p'), { seasons: [3], episodes: [12], several: false });
  assert.deepEqual(scope('Innocent.S01E07E08.MULTi'), { seasons: [1], episodes: [7, 8], several: false });
  assert.deepEqual(scope('Fauda.S01-S04.MULTi'), { seasons: [1, 2, 3, 4], episodes: null, several: true });
  assert.equal(scope('Fauda.MULTi.1080p'), null, 'nothing said');
  assert.equal(scope('Hatufim.S01'), undefined, 'another show');
  assert.deepEqual(runsOf([10, 7, 8, 8]), [[7, 8], [10]]);
  assert.equal(rewrittenTitle('The Innocent', 'Innocent.2021.S01.MULTi.VFF.1080p', ['The Innocent', 'Innocent'], 2021, 1, [7, 8]), 'The Innocent S01E07E08 MULTi.VFF.1080p');
  const files = papaya().map(([path, size], index) => ({ index, path, size }));
  const two = selectFiles(files, 1, [4, 5], [4, 5]);
  assert.equal(two.files.length, 2);
  assert.deepEqual(two.lacking, []);
});

test('on its own: a requested episode\'s file alone out of a pack holding its season, as that episode; next ones together', async () => {
  const w = world();
  w.request({ episode: 3 });
  assert.equal(await w.packs.fallback(), 1);
  assert.equal(w.pushes[0]!.title, 'The Last Man on Earth S01E03 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
  assert.equal(w.pushes[0]!.size, 250_000_000, 'one file\'s size');
  assert.equal(w.client.torrents.get(INTEGRAL_HASH)!.files.filter((f) => f.priority > 0).length, 1);
  assert.equal(await w.packs.fallback(), 0, 'not looked for again at once');
  const pair = world();
  pair.request({ episode: 7, season: 2 });
  pair.request({ episode: 8, season: 2 });
  assert.equal(await pair.packs.fallback(), 1, 'one push for both');
  assert.equal(pair.pushes[0]!.title, 'The Last Man on Earth S02E07E08 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
  assert.equal(pair.client.torrents.get(INTEGRAL_HASH)!.files.filter((f) => f.priority > 0).length, 2);
  // A season pack Sonarr knows by its name: refused by Sonarr for one episode (« Full season pack »), taken here.
  const s1 = torrentOf('The.Last.Man.On.Earth.S01.MULTi.1080p', papaya().filter(([p]) => p.includes(' S01 ')));
  const single = world({ releases: [{ protocol: 'torrent', title: 'The.Last.Man.On.Earth.S01.MULTi.1080p', guid: 's', size: 3e9, seeders: 4, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=s1' }], torrents: { s1 } });
  single.request({ episode: 5 });
  assert.equal(await single.packs.fallback(), 1);
  assert.equal(single.pushes[0]!.title, 'The Last Man on Earth S01E05 MULTi.1080p');
  // Already on its way, a file already there, not aired yet, or a whole season asked for too: not looked for.
  const queued = world({ queue: [{ id: 5, seriesId: 163, downloadId: 'D', languages: [], episode: { seasonNumber: 1, episodeNumber: 3 } }] });
  queued.request({ episode: 3 });
  const there = world({ fileIds: { 3: 9 }, files: [{ id: 9, languages: [{ id: 2, name: 'French' }, { id: 1, name: 'English' }] }] });
  there.request({ episode: 3 });
  const both = world();
  both.request({ episode: 3 });
  both.request();
  assert.equal(await queued.packs.fallback() + await there.packs.fallback(), 0);
  assert.equal(await both.packs.fallback(), 1);
  assert.equal(both.pushes.length, 1, 'the season, not the episode again');
  assert.equal(both.pushes[0]!.title, 'The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
});

test('on its own: a release named as the request names the show, which Sonarr does not know, is taken; one Sonarr knows is left to it', async () => {
  const s1 = torrentOf('Le.Dernier.Homme.2015.S01.MULTi.1080p', papaya().filter(([p]) => p.includes(' S01 ')));
  const releases = [
    { protocol: 'torrent', title: 'The.Last.Man.On.Earth.S01.VOSTFR.DVDRip.x264-ARK01', guid: 'known', size: 2e9, seeders: 50, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=known' },
    { protocol: 'torrent', title: 'Le.Dernier.Homme.2015.S01.MULTi.1080p', guid: 'fr', size: 3e9, seeders: 2, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=fr' },
    { protocol: 'torrent', title: 'Le.Dernier.Homme.1999.S01.MULTi.1080p', guid: 'other', size: 3e9, seeders: 90, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=other' },
  ];
  const w = world({ releases, torrents: { fr: s1, known: s1, other: s1 } });
  w.request({ title: 'Le Dernier Homme' });
  assert.equal(await w.packs.fallback(), 1);
  assert.deepEqual(w.fetched, ['http://prowlarr:9696/3/download?apikey=pk&link=fr'].map((u) => u.replace('apikey=pk&', '')), 'the one Sonarr does not know, of the right year');
  assert.equal(w.pushes[0]!.title, 'The Last Man on Earth S01 MULTi.1080p');
  const ep = world({ releases: [
    { protocol: 'torrent', title: 'The.Last.Man.On.Earth.S01E04.MULTi', guid: 'k', size: 1e9, seeders: 9, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=k' },
    { protocol: 'torrent', title: 'Le.Dernier.Homme.S01E04.MULTi', guid: 'e', size: 1e9, seeders: 1, indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=e' },
  ], torrents: { e: torrentOf('Le.Dernier.Homme.S01E04.MULTi', papaya().filter(([p]) => p.includes('S01E04'))) } });
  ep.request({ episode: 4, title: 'Le Dernier Homme' });
  assert.equal(await ep.packs.fallback(), 1);
  assert.equal(ep.pushes[0]!.title, 'The Last Man on Earth S01E04 MULTi');
  assert.deepEqual(ep.fetched, ['http://prowlarr:9696/3/download?link=e'], 'the episode Sonarr knows by name was judged by its own search');
});

test('Sonarr\'s refusal: the torrent removed, the next pack tried; held back by its delay: the pending release dropped too', async () => {
  const w = world({ decision: { approved: false, rejections: ['Not an upgrade for existing episode file(s)'] } });
  w.request();
  assert.equal(await w.packs.fallback(), 0);
  assert.equal(w.pushes.length, 2, 'the MULTi pack, then the VOSTFR one');
  assert.equal(w.client.torrents.size, 0);
  assert.deepEqual(w.client.calls.filter((c) => c === 'remove').length, 2);
  assert.ok(w.lines.some((l) => l.includes('"outcome":"rejected"') && l.includes('Not an upgrade')));
  const notGrabbed = world({ grabbed: false });
  notGrabbed.request();
  assert.equal(await notGrabbed.packs.fallback(), 0);
  assert.equal(notGrabbed.client.torrents.size, 0, 'approved but not grabbed: removed');
  const pushed = 'The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH';
  const held = world({
    decision: { approved: false, temporarilyRejected: true, rejections: ['Waiting for better quality release'] },
    queue: [{ id: 77, seriesId: 163, status: 'delay', title: pushed, languages: [], episode: { seasonNumber: 1, episodeNumber: 1 } }],
  });
  held.request();
  assert.equal(await held.packs.fallback(), 0);
  assert.deepEqual(held.deleted, [[77, false, false]], 'Sonarr would grab it later, into a torrent left stopped');
  assert.equal(held.client.torrents.size, 0);
});

test('an administrator\'s torrent: by its page or its hash, the request\'s season of it', async () => {
  const w = world();
  const r = w.request({ dispatchedAt: null });
  assert.deepEqual(packOutcomeDto((await w.packs.give(r.id, 'https://www.tracker.example/torrent/379783'))!), {
    Outcome: 'sent', Season: 1, Episode: null, Files: 12, SizeBytes: 3_000_000_000, Release: 'The Last Man On Earth INTEGRALE MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH',
  });
  assert.deepEqual((await w.packs.give(r.id, INTEGRAL_HASH))?.outcome, 'busy', 'already in the client');
  assert.equal(await w.packs.give('nope', INTEGRAL_HASH), null);
  assert.deepEqual(await w.packs.give(r.id, 'ceci n’est pas un lien'), { outcome: 'bad-source' });
  assert.deepEqual(await w.packs.give(r.id, 'ffffffffffffffffffffffffffffffffffffffff'), { outcome: 'not-found' });
  assert.deepEqual(await w.packs.give(r.id, 'http://x/download?link=s01'), { outcome: 'not-found' }, 'not its page');
  const movie = w.store.create({ userId: 'u', tmdbId: 1, mediaType: 'movie', title: 'M', status: 'Approved' });
  assert.deepEqual(await w.packs.give(movie.id, INTEGRAL_HASH), { outcome: 'not-a-series' });
});

test('an administrator\'s torrent: an episode\'s file alone, a season it lacks named, a magnet-only release refused', async () => {
  const w = world();
  const episode = w.request({ episode: 7, season: 2 });
  const sent = await w.packs.give(episode.id, INTEGRAL_HASH);
  assert.equal(sent?.outcome, 'sent');
  assert.equal(w.pushes[0]!.title, 'The Last Man on Earth S02E07 MULTi 1080p WEB-DL X265 10bit-Papaya.FRENCH');
  assert.equal(w.client.torrents.get(INTEGRAL_HASH)!.files.filter((f) => f.priority > 0).length, 1);
  // Season 1 is asked for; the torrent its hash names holds season 2 only.
  const s2only = torrentOf('TLMOE S02', papaya().filter(([p]) => p.includes(' S02 ')));
  const releases = [{ protocol: 'torrent', title: 'The Last Man on Earth S02 MULTi', guid: 'x', infoHash: torrentHash(s2only), indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=s2' }];
  const l = world({ releases, torrents: { s2: s2only } });
  const r2 = l.request({ season: 1 });
  assert.deepEqual(await l.packs.give(r2.id, torrentHash(s2only)), { outcome: 'not-covering', season: 1, lacking: thirteen });
  assert.equal(l.client.calls.length, 0, 'nothing added');
  const magnet = world({ releases: [{ protocol: 'torrent', title: 'The Last Man on Earth INTEGRALE', guid: 'm', infoHash: 'a'.repeat(40), indexerId: 3, downloadUrl: 'http://prowlarr:9696/3/download?link=magnet' }] });
  const r3 = magnet.request();
  assert.deepEqual(await magnet.packs.give(r3.id, 'a'.repeat(40)), { outcome: 'no-torrent-file' });
});

test('nothing set, nothing done: no torrent client, or Sonarr without a client at its address', async () => {
  const w = world();
  const r = w.request();
  const unset = new PackFallback({ ...(w.packs as unknown as { o: ConstructorParameters<typeof PackFallback>[0] }).o, settings: () => ({ ...SETTINGS, TorrentClientUrl: '' }) as Settings });
  assert.deepEqual(await unset.give(r.id, INTEGRAL_HASH), { outcome: 'not-configured' });
  const elsewhere = new PackFallback({ ...(w.packs as unknown as { o: ConstructorParameters<typeof PackFallback>[0] }).o, settings: () => ({ ...SETTINGS, TorrentClientUrl: 'http://other:8090' }) as Settings });
  assert.deepEqual(await elsewhere.give(r.id, INTEGRAL_HASH), { outcome: 'not-configured' });
  assert.equal(await elsewhere.fallback(), 0);
  assert.ok(w.lines.some((l) => l.includes('Sonarr has no download client')));
  assert.equal(w.pushes.length, 0);
});

await run();
