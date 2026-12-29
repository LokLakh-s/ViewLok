// « Mauvais média » (requests/bad-media.ts, 12/11/2026): a movie or an episode Radarr/Sonarr downloaded, found by its
// file; its torrent marked failed there first (blocklisted), then the file deleted, Jellyfin told, another searched
// for; a pack's other episodes only when asked; the owners and the administrators told; what each member sees; the
// report undone by its reporter, an owner or an administrator (the torrent allowed again, grabbed again while the media
// is missing), nobody else; the scheduler's pass (a failed deletion again, a replacement seen); a child has none of it.
//
// Run with: npm test

import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';
import type { HttpRequest } from './helpers/fake-http.js';

const m = await startMembers({ VIEWLOK_ACTIVE: 'true', WATCH_JELLYFIN: 'true' });
const arr = m.outbound;
m.set({ RadarrUrl: `${arr.url}/radarr`, RadarrApiKey: 'k', SonarrUrl: `${arr.url}/sonarr`, SonarrApiKey: 'k' });
const alice = m.member('alice');
const bob = m.member('bob');
const carol = m.member('carol');
const boss = m.member('boss', { IsAdministrator: true });
const kid = m.member('kid');
m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);

// Jellyfin: Dune (a movie), Dark S01E02-E04, a film placed by hand.
const id = (c: string) => c.repeat(32);
m.jellyfin.addItem({ Id: id('a'), Type: 'Movie', Name: 'Dune', ProviderIds: { Tmdb: '438631' }, Path: '/media/movies/Dune (2021)/Dune (2021).mkv' });
m.jellyfin.addItem({ Id: id('b'), Type: 'Series', Name: 'Dark', ProviderIds: { Tmdb: '70523', Tvdb: '334824' } });
for (const [c, e] of [['c', 2], ['d', 3], ['e', 4]] as const) {
  m.jellyfin.addItem({ Id: id(c), Type: 'Episode', Name: `Episode ${e}`, SeriesId: id('b'), ParentIndexNumber: 1, IndexNumber: e,
    Path: `/media/tv/Dark/Season 01/Dark - S01E0${e}.mkv` });
}
m.jellyfin.addItem({ Id: id('f'), Type: 'Movie', Name: 'Nouvelle', ProviderIds: { Tmdb: '1' }, Path: '/media/tor/Nouvelle.mp4' });
// Alice asked for Dune and Dark's first season; nobody for the rest.
const store = m.api.requests.store;
store.create({ userId: alice.id, tmdbId: 438631, mediaType: 'movie', title: 'Dune', status: 'Available', posterPath: '/dune.jpg' });
store.create({ userId: alice.id, tmdbId: 70523, mediaType: 'tv', title: 'Dark', status: 'Available', season: 1, posterPath: '/dark.jpg' });

// Radarr and Sonarr, as they answer (Radarr 6.4, Sonarr 4.0: checked on the real ones that day).
const radarr = {
  movieFile: { id: 50, path: '/data/media/movies/Dune (2021)/Dune (2021).mkv', relativePath: 'Dune (2021).mkv' } as Record<string, unknown> | null,
  blocklist: [] as Record<string, unknown>[],
};
const sonarr = {
  files: [91, 92, 93].map((n, i) => ({ id: n, path: `/data/media/tv/Dark/Season 01/Dark - S01E0${i + 2}.mkv`, relativePath: `Season 01/Dark - S01E0${i + 2}.mkv` })),
  episodes: [[1002, 2, 91], [1003, 3, 92], [1004, 4, 93]].map(([eid, e, f]) => ({ id: eid, seasonNumber: 1, episodeNumber: e, episodeFileId: f })),
  blocklist: [] as Record<string, unknown>[],
  deleteFails: 0,
};
const grab = (hid: number, key: string, idOf: number, source: string, hash: string) => ({
  id: hid, [key]: idOf, eventType: 'grabbed', sourceTitle: source, downloadId: hash, date: '2026-11-01T10:00:00Z',
  data: { downloadUrl: `http://prowlarr:9696/3/download?apikey=secret&link=${hash}`, indexer: 'Tracker (Prowlarr)', publishedDate: '2026-10-30T08:00:00Z', size: '4200000000', indexerId: '3' },
});
let markFails = false;
const pushed: Record<string, unknown>[] = [];
arr.on('/radarr/api/v3/movie', () => ({ json: [{ id: 5, title: 'Dune', ...(radarr.movieFile ? { movieFile: radarr.movieFile } : {}) }] }));
arr.on('/radarr/api/v3/history/movie', () => ({ json: [{ id: 900, movieId: 5, eventType: 'downloadFolderImported', downloadId: 'HASHDUNE', date: '2026-11-01T11:00:00Z', data: { fileId: '50' } }] }));
arr.on('/radarr/api/v3/history', (r) => ({ json: { records: r.query.get('downloadId') === 'HASHDUNE' ? [grab(800, 'movieId', 5, 'Dune.2021.CAM.x264', 'HASHDUNE')] : [], totalRecords: 1 } }));
arr.on(/^\/radarr\/api\/v3\/history\/failed\/\d+$/, () => {
  if (markFails) return { status: 500 };
  radarr.blocklist.push({ id: 70, movieId: 5, sourceTitle: 'Dune.2021.CAM.x264' });
  return { json: {} };
});
arr.on(/^\/radarr\/api\/v3\/moviefile\/\d+$/, () => {
  radarr.movieFile = null;
  return { json: {} };
});
arr.on('/radarr/api/v3/blocklist', () => ({ json: { records: radarr.blocklist, totalRecords: radarr.blocklist.length } }));
arr.on(/^\/radarr\/api\/v3\/blocklist\/\d+$/, (r) => {
  radarr.blocklist = radarr.blocklist.filter((b) => `/radarr/api/v3/blocklist/${String(b.id)}` !== r.path);
  return { json: {} };
});
arr.on('/radarr/api/v3/release/push', (r) => {
  pushed.push(JSON.parse(r.body) as Record<string, unknown>);
  return { json: [{ approved: true }] };
});
arr.on('/sonarr/api/v3/series', (r) => ({ json: r.query.get('tvdbId') === '334824' ? [{ id: 9, title: 'Dark' }] : [] }));
arr.on('/sonarr/api/v3/episodefile', () => ({ json: sonarr.files }));
arr.on('/sonarr/api/v3/episode', () => ({ json: sonarr.episodes }));
// E02 and E03 came in one pack; E04 in a torrent of its own.
arr.on('/sonarr/api/v3/history/series', () => ({ json: [[91, 'PACKDARK'], [92, 'PACKDARK'], [93, 'E04DARK']].map(([f, h], i) => ({
  id: 950 + i, seriesId: 9, eventType: 'downloadFolderImported', downloadId: h, date: '2026-11-02T10:00:00Z', data: { fileId: String(f) } })) }));
arr.on('/sonarr/api/v3/history', (r) => ({ json: { records: r.query.get('downloadId') === 'PACKDARK' ? [grab(810, 'seriesId', 9, 'Dark.S01.MULTi.1080p', 'PACKDARK')] : [], totalRecords: 1 } }));
arr.on(/^\/sonarr\/api\/v3\/history\/failed\/\d+$/, () => {
  sonarr.blocklist.push({ id: 71, seriesId: 9, sourceTitle: 'Dark.S01.MULTi.1080p' });
  return { json: {} };
});
arr.on(/^\/sonarr\/api\/v3\/episodefile\/\d+$/, (r) => {
  if (sonarr.deleteFails > 0) {
    sonarr.deleteFails--;
    return { status: 500 };
  }
  const gone = Number(r.path.split('/').pop());
  sonarr.files = sonarr.files.filter((f) => f.id !== gone);
  for (const e of sonarr.episodes) if (e.episodeFileId === gone) e.episodeFileId = 0;
  return { json: {} };
});
arr.on('/sonarr/api/v3/blocklist', () => ({ json: { records: sonarr.blocklist, totalRecords: sonarr.blocklist.length } }));
arr.on(/^\/sonarr\/api\/v3\/blocklist\/\d+$/, (r) => {
  sonarr.blocklist = sonarr.blocklist.filter((b) => `/sonarr/api/v3/blocklist/${String(b.id)}` !== r.path);
  return { json: {} };
});

const calls = (match: RegExp, method?: string) => arr.requests.filter((r: HttpRequest) => match.test(r.path) && (!method || r.method === method));
const bells = (who: { id: string }) => m.db.prepare('SELECT event, title, message, ref_id AS refId FROM notifications WHERE user_id = ? ORDER BY created_at, rowid').all(who.id) as { event: string; title: string; message: string; refId: string }[];

test('the flag: for an adult while ViewLok acts with Radarr or Sonarr, never for a child; a child has none of it', async () => {
  assert.equal((await m.get('/Settings/Visibility', bob)).json.BadMedia, true);
  assert.equal((await m.get('/Settings/Visibility', kid)).json.BadMedia, false);
  assert.equal((await m.get(`/BadMedia/Check?ItemId=${id('a')}`, kid)).status, 403);
  assert.equal((await m.post('/BadMedia', kid, { ItemId: id('a'), Reason: 'quality' })).status, 403);
  assert.equal((await m.get('/BadMedia/Mine', kid)).status, 403);
});

test('what can be reported: a file Radarr or Sonarr downloaded, by its file; a pack\'s other episodes said; one placed by hand, not', async () => {
  assert.deepEqual((await m.get(`/BadMedia/Check?ItemId=${id('a')}`, bob)).json, { Reportable: true, Others: [] });
  assert.deepEqual((await m.get(`/BadMedia/Check?ItemId=${id('c')}`, bob)).json, { Reportable: true, Others: [{ Season: 1, Episode: 3 }] });
  assert.deepEqual((await m.get(`/BadMedia/Check?ItemId=${id('f')}`, bob)).json, { Reportable: false, Why: 'not_downloaded' });
  // E04's torrent is not in the history any more: its grab cannot be marked failed.
  assert.deepEqual((await m.get(`/BadMedia/Check?ItemId=${id('e')}`, bob)).json, { Reportable: false, Why: 'no_torrent' });
  assert.equal((await m.get(`/BadMedia/Check?ItemId=${id('9')}`, bob)).status, 404);
});

test('a refusal leaves everything as it was: a wrong reason, a long note, Radarr refusing to blocklist', async () => {
  assert.equal((await m.post('/BadMedia', bob, { ItemId: id('a'), Reason: 'boring' })).status, 400);
  assert.equal((await m.post('/BadMedia', bob, { ItemId: id('a'), Reason: 'quality', Note: 'x'.repeat(501) })).status, 400);
  markFails = true;
  assert.equal((await m.post('/BadMedia', bob, { ItemId: id('a'), Reason: 'quality' })).status, 503);
  markFails = false;
  assert.equal(calls(/\/moviefile\//, 'DELETE').length, 0, 'not deleted when the torrent could not be banned');
  assert.equal((await m.get('/BadMedia/Admin', boss)).json.Reports.length, 0);
});

test('a movie reported by another member: banned first, then deleted, Jellyfin told, searched again; its owner and the administrators told', async () => {
  const start = arr.requests.length;
  const res = await m.post('/BadMedia', bob, { ItemId: id('a'), Reason: 'quality', Note: '  Une copie filmée au cinéma.  ' });
  assert.equal(res.status, 201, res.raw);
  const report = res.json.Report;
  assert.deepEqual([report.Title, report.MediaType, report.Reason, report.Note, report.Status, report.ByMe, report.PosterPath, report.Torrent],
    ['Dune', 'movie', 'quality', 'Une copie filmée au cinéma.', 'searching', true, '/dune.jpg', undefined]);
  const order = arr.requests.slice(start).filter((r) => r.method !== 'GET' && r.path.startsWith('/radarr/')).map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(order, ['POST /radarr/api/v3/history/failed/800', 'DELETE /radarr/api/v3/moviefile/50', 'POST /radarr/api/v3/command']);
  assert.deepEqual(JSON.parse(calls(/\/radarr\/api\/v3\/command$/)[0]!.body), { name: 'MoviesSearch', movieIds: [5] });
  const told = m.jellyfin.calls('mediaUpdated').at(-1)!.body as { Updates: { Path: string; UpdateType: string }[] };
  assert.deepEqual(told.Updates, [{ Path: '/media/movies/Dune (2021)/Dune (2021).mkv', UpdateType: 'Deleted' }]);
  await m.settle();
  assert.deepEqual(bells(alice).map((b) => [b.event, b.title, b.refId]), [['BadMediaMine', 'Dune', String(report.Id)]]);
  assert.match(bells(alice)[0]!.message, /bob l’a signalé comme mauvais média \(mauvaise qualité\)/);
  assert.deepEqual(bells(boss).map((b) => [b.event, b.title]), [['BadMedia', 'Dune']]);
  assert.equal(bells(bob).length, 0, 'not told of their own report');
  // Gone: it cannot be reported again.
  assert.equal((await m.post('/BadMedia', carol, { ItemId: id('a'), Reason: 'quality' })).status, 422);
});

test('who sees what: the reporter and the owner theirs, nobody else; the administrators everyone\'s, with the torrent', async () => {
  const mine = (await m.get('/BadMedia/Mine', bob)).json.Reports;
  assert.deepEqual(mine.map((r: Record<string, unknown>) => [r.Title, r.ByMe, r.Owner, r.CanUndo, r.ReportedBy]), [['Dune', true, false, true, 'bob']]);
  const owned = (await m.get('/BadMedia/Mine', alice)).json.Reports;
  assert.deepEqual(owned.map((r: Record<string, unknown>) => [r.Title, r.ByMe, r.Owner, r.CanUndo]), [['Dune', false, true, true]]);
  assert.deepEqual((await m.get('/BadMedia/Mine', carol)).json.Reports, []);
  assert.equal((await m.get('/BadMedia/Admin', carol)).status, 403);
  const all = (await m.get('/BadMedia/Admin', boss)).json.Reports;
  assert.deepEqual(all.map((r: Record<string, unknown>) => [r.Title, r.Torrent, r.Pending, r.ReportedBy]), [['Dune', 'Dune.2021.CAM.x264', false, 'bob']]);
  assert.ok(!JSON.stringify(all).includes('apikey'), 'never the torrent\'s link');
});

test('undone by the owner: the torrent allowed again and grabbed again while the movie is missing; the reporter told; once only', async () => {
  const [report] = (await m.get('/BadMedia/Mine', alice)).json.Reports;
  assert.equal((await m.post(`/BadMedia/${report.Id}/Undo`, carol)).status, 403, 'neither its reporter nor an owner');
  const undone = await m.post(`/BadMedia/${report.Id}/Undo`, alice);
  assert.equal(undone.status, 200, undone.raw);
  assert.deepEqual([undone.json.Report.Status, undone.json.Report.CancelledBy, undone.json.Report.CanUndo], ['cancelled', 'alice', false]);
  assert.deepEqual(radarr.blocklist, []);
  assert.deepEqual(pushed.map((p) => [p.title, p.downloadUrl, p.protocol, p.indexer, p.indexerId, p.tmdbId]),
    [['Dune.2021.CAM.x264', 'http://prowlarr:9696/3/download?apikey=secret&link=HASHDUNE', 'torrent', 'Tracker (Prowlarr)', 3, 438631]]);
  await m.settle();
  assert.deepEqual(bells(bob).map((b) => [b.event, b.title]), [['BadMediaMine', 'Dune']]);
  assert.match(bells(bob)[0]!.message, /alice a annulé ton signalement/);
  assert.equal((await m.post(`/BadMedia/${report.Id}/Undo`, boss)).status, 409);
});

test('an episode of a pack: with its other episode when asked, never another torrent\'s; a failed deletion tried again; the replacement seen', async () => {
  sonarr.deleteFails = 1;
  const res = await m.post('/BadMedia', carol, { ItemId: id('c'), Reason: 'language', WithOthers: true });
  assert.equal(res.status, 201, res.raw);
  const report = res.json.Report;
  assert.deepEqual([report.Title, report.Season, report.Episode, report.Others], ['Dark', 1, 2, [{ Season: 1, Episode: 3 }]]);
  assert.deepEqual(calls(/^\/sonarr\/api\/v3\/history\/failed\//, 'POST').map((r) => r.path), ['/sonarr/api/v3/history/failed/810']);
  // E02's deletion failed (Sonarr's 500), E03's went; E04 stays.
  assert.deepEqual(sonarr.files.map((f) => f.id), [91, 93]);
  assert.equal((await m.get('/BadMedia/Admin', boss)).json.Reports[0].Pending, true);
  await m.settle();
  assert.deepEqual(bells(alice).at(-1)!.title, 'Dark · S1E2', 'the season\'s owner told');
  // The scheduler's pass: E02 deleted now, then searched for with E03.
  assert.equal(await m.api.requests.badMedia.run(), 1);
  assert.deepEqual(sonarr.files.map((f) => f.id), [93]);
  assert.deepEqual(JSON.parse(calls(/^\/sonarr\/api\/v3\/command$/).at(-1)!.body), { name: 'EpisodeSearch', episodeIds: [1002, 1003] });
  const told = m.jellyfin.calls('mediaUpdated').flatMap((c) => (c.body as { Updates: { Path: string }[] }).Updates.map((u) => u.Path));
  assert.ok(told.includes('/media/tv/Dark/Season 01/Dark - S01E02.mkv') && told.includes('/media/tv/Dark/Season 01/Dark - S01E03.mkv'));
  assert.equal(await m.api.requests.badMedia.run(), 0, 'nothing came yet');
  // Another release came for both: « remplacé ».
  sonarr.episodes[0]!.episodeFileId = 97;
  sonarr.episodes[1]!.episodeFileId = 98;
  assert.equal(await m.api.requests.badMedia.run(), 1);
  const [after] = (await m.get('/BadMedia/Mine', carol)).json.Reports;
  assert.equal(after.Status, 'replaced');
  // Undone once replaced: only the ban lifted, nothing grabbed again.
  const before = pushed.length;
  assert.equal((await m.post(`/BadMedia/${after.Id}/Undo`, boss)).status, 200);
  assert.deepEqual(sonarr.blocklist, []);
  assert.equal(pushed.length, before);
});

await run(() => m.close());
