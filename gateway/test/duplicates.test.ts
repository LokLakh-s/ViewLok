// Duplicates (library/duplicates.ts, ViewLok's own, 19/10/2026): a movie or an episode in more than one file, each
// file and whether Sonarr or Radarr knows it; an episode's copy deleted, never Sonarr's file nor a movie's, one at a
// time, the library's mirror keeping the episode throughout.
//
// Run with: npm test

import { JellyfinClient } from '../src/jellyfin.js';
import { Duplicates, sameFile } from '../src/library/duplicates.js';
import { LibraryIndex } from '../src/library/index.js';
import { ActivityLog } from '../src/members/activity.js';
import { ServarrClient } from '../src/servarr/client.js';
import { API_KEY } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const servarr = m.outbound;
m.set({ SonarrUrl: `${servarr.url}/sonarr`, SonarrApiKey: 'k', RadarrUrl: `${servarr.url}/radarr`, RadarrApiKey: 'k' });

const id = (n: number) => n.toString(16).padStart(32, '0');
const SHOW = 'The Leftovers (2014) [tvdbid-269689]';
const RENAMED = 'The.Leftovers.2014.S01E10.The.Prodigal.Son.Returns.WEBDL-1080p.EAC3.5.1.h264-playWEB.mkv';
const COPY = 'The Leftovers S01E10 1080p AMZN WEB-DL DD 5 1 H 264-playWEB.mkv';
const jf = (file: string) => `/media/tv/${SHOW}/Season 01/${file}`;
const [series, copy, renamed, ep9, movie, movie720] = [id(1), id(2), id(3), id(4), id(5), id(6)];
const GB4 = 4_102_316_654;

// As in production on 19/10/2026: the copy is the version Jellyfin lists, both list both files.
const sources = [{ Id: renamed, Path: jf(RENAMED), Size: GB4 }, { Id: copy, Path: jf(COPY), Size: GB4 }];
m.jellyfin.addItem({ Id: series, Type: 'Series', Name: 'The Leftovers', ProviderIds: { Tvdb: '269689', Tmdb: '54344' } });
const episode = { Type: 'Episode', Name: 'Le retour du fils prodige', SeriesId: series, SeriesName: 'The Leftovers', ParentIndexNumber: 1, IndexNumber: 10 };
m.jellyfin.addItem({ Id: copy, ...episode, Path: jf(COPY), MediaSourceCount: 2, MediaSources: structuredClone(sources), DateCreated: '2026-10-18T22:50:21Z' } as never);
m.jellyfin.addItem({ Id: renamed, ...episode, Path: jf(RENAMED), PrimaryVersionId: copy, MediaSources: structuredClone(sources), DateCreated: '2026-10-18T22:48:46Z' } as never);
m.jellyfin.addItem({ Id: ep9, ...episode, Name: 'Ep 9', IndexNumber: 9, MediaSources: [{ Id: ep9, Path: jf('E09.mkv'), Size: 1 }] } as never);
const up = (n: string) => `/media/movies/Up (2009)/Up (2009) - ${n}.mkv`;
const upSources = [{ Id: movie, Path: up('1080p'), Size: 2 }, { Id: movie720, Path: up('720p'), Size: 1 }];
m.jellyfin.addItem({ Id: movie, Type: 'Movie', Name: 'Là-haut', ProviderIds: { Tmdb: '14160' }, MediaSourceCount: 2, MediaSources: structuredClone(upSources) } as never);
m.jellyfin.addItem({ Id: movie720, Type: 'Movie', Name: 'Là-haut', PrimaryVersionId: movie, MediaSources: structuredClone(upSources) } as never);

// Sonarr and Radarr, with their own paths (/data/media/…).
let backendDown = false;
servarr.on('/sonarr/api/v3/series', (r) => (backendDown ? { status: 500 } : { json: r.query.get('tvdbId') === '269689' ? [{ id: 7, path: `/data/media/tv/${SHOW}` }] : [] }));
// Sonarr's file for S01E10, and a record of the copy that no episode points at (a former file's, as on 19/10/2026).
servarr.on('/sonarr/api/v3/episodefile', (r) => ({
  json: r.query.get('seriesId') === '7' ? [
    { id: 1, path: `/data/media/tv/${SHOW}/Season 01/${RENAMED}`, relativePath: `Season 01/${RENAMED}` },
    { id: 2, path: `/data/media/tv/${SHOW}/Season 01/${COPY}`, relativePath: `Season 01/${COPY}` },
  ] : [],
}));
servarr.on('/sonarr/api/v3/episode', (r) => ({
  json: r.query.get('seriesId') === '7' ? [{ id: 70, seasonNumber: 1, episodeNumber: 10, episodeFileId: 1 }, { id: 69, seasonNumber: 1, episodeNumber: 9, episodeFileId: 0 }] : [],
}));
servarr.on('/radarr/api/v3/movie', () => ({ json: [{ id: 3, movieFile: { path: '/data/media/movies/Up (2009)/Up (2009) - 1080p.mkv', relativePath: 'Up (2009) - 1080p.mkv' } }] }));

const index = new LibraryIndex(m.db);
m.db.prepare("INSERT INTO library_items (item_id, type, name, series_id, season_number, episode_number, size_bytes, synced_at) VALUES (?, 'Episode', 'E10', ?, 1, 10, ?, ?)")
  .run(copy, series, GB4, '2026-10-02T10:00:00.000Z');
const duplicates = new Duplicates({
  jellyfin: new JellyfinClient(m.jellyfin.url, API_KEY), servarr: new ServarrClient(), settings: () => m.api.settings.all(), index,
  activity: new ActivityLog(m.db), log: m.app.log,
});
const deletes = () => m.jellyfin.calls('deleteItem').map((c) => c.url.replace(/^\/Items\//, ''));

test('sameFile: the title\'s folder and the path within it, whatever the root', () => {
  assert.equal(sameFile(jf(RENAMED), `/data/media/tv/${SHOW}/Season 01/${RENAMED}`, `Season 01/${RENAMED}`), true);
  assert.equal(sameFile(jf(COPY), `/data/media/tv/${SHOW}/Season 01/${RENAMED}`, `Season 01/${RENAMED}`), false);
  assert.equal(sameFile(`/media/tv/Other/Season 01/${RENAMED}`, `/data/media/tv/${SHOW}/Season 01/${RENAMED}`, `Season 01/${RENAMED}`), false, 'another show');
  assert.equal(sameFile(up('1080p'), '/data/media/movies/Up (2009)/Up (2009) - 1080p.mkv', 'Up (2009) - 1080p.mkv'), true);
});

test('GET Maintenance/Duplicates: each title in more than one file, its files, which one Sonarr or Radarr uses (a record no episode points at is not); administrators only', async () => {
  const r = await m.get('/Maintenance/Duplicates', admin);
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual(r.json.map((x: any) => [x.Type, x.ItemId, x.SeriesName ?? null, x.SeasonNumber ?? null, x.EpisodeNumber ?? null, x.Backend]), [
    ['Episode', copy, 'The Leftovers', 1, 10, 'Sonarr'], ['Movie', movie, null, null, null, 'Radarr'],
  ]);
  assert.deepEqual(r.json[0].Files, [
    { ItemId: renamed, Path: jf(RENAMED), Size: GB4, DateCreated: '2026-10-18T22:48:46Z', KnownByBackend: true, Deletable: false },
    { ItemId: copy, Path: jf(COPY), Size: GB4, DateCreated: '2026-10-18T22:50:21Z', KnownByBackend: false, Deletable: true },
  ]);
  assert.deepEqual(r.json[1].Files.map((f: any) => [f.Path, f.KnownByBackend, f.Deletable]), [[up('1080p'), true, false], [up('720p'), false, false]],
    "a movie's copy is never deletable here: Jellyfin would delete the whole folder");
  assert.equal((await m.get('/Maintenance/Duplicates', alice)).status, 403);
});

test('Sonarr unreachable: which file it knows is unknown, nothing deletable', async () => {
  backendDown = true;
  const r = await m.get('/Maintenance/Duplicates', admin);
  backendDown = false;
  assert.deepEqual(r.json[0].Files.map((f: any) => [f.KnownByBackend ?? null, f.Deletable]), [[null, false], [null, false]]);
});

test('POST Maintenance/Duplicates/{id}/Delete: refused while ViewLok does not act', async () => {
  assert.equal((await m.post(`/Maintenance/Duplicates/${copy}/Delete`, admin)).status, 503);
  assert.equal((await m.post(`/Maintenance/Duplicates/${copy}/Delete`, alice)).status, 403);
  assert.deepEqual(deletes(), []);
});

test('deleting: never Sonarr\'s file nor a movie\'s, not during a scan nor without Sonarr\'s answer', async () => {
  assert.deepEqual(await duplicates.deleteCopy(renamed, admin.id, 'admin'), { done: false, status: 409, detail: 'Sonarr knows this file: it is not a copy.' });
  assert.equal(((await duplicates.deleteCopy(movie720, admin.id, 'admin')) as { status: number }).status, 409);
  m.jellyfin.setScanRunning(true);
  assert.equal(((await duplicates.deleteCopy(copy, admin.id, 'admin')) as { status: number }).status, 409);
  m.jellyfin.setScanRunning(false);
  backendDown = true;
  assert.equal(((await duplicates.deleteCopy(copy, admin.id, 'admin')) as { status: number }).status, 503);
  backendDown = false;
  assert.equal(((await duplicates.deleteCopy(ep9, admin.id, 'admin')) as { status: number }).status, 404, 'a single file');
  assert.deepEqual(deletes(), []);
});

test('deleting the copy: that file only; the episode stays, now under its other version, in the library\'s mirror at once', async () => {
  assert.deepEqual(await duplicates.deleteCopy(copy, admin.id, 'admin'), { done: true });
  assert.deepEqual(deletes(), [copy]);
  assert.equal(index.get(copy), null);
  assert.deepEqual([index.get(renamed)?.episodeNumber, index.get(renamed)?.sizeBytes], [10, GB4], 'the episode never missing');
  assert.ok((await m.get('/Logs?category=deletion', admin)).json.some((e: any) => e.Message === `Duplicate file deleted: The Leftovers S1E10 (${COPY})` && e.User === 'admin'));
  const r = await m.get('/Maintenance/Duplicates', admin);
  assert.deepEqual(r.json.map((x: any) => x.Type), ['Movie'], 'no longer a duplicate');
  assert.equal(((await duplicates.deleteCopy(renamed, admin.id, 'admin')) as { status: number }).status, 404, 'its last file');
});

test('two copies deleted at once: one goes, the other is then the last file and stays', async () => {
  const [a, b] = [id(10), id(11)];
  const two = [{ Id: a, Path: '/media/tv/Nobody (2020)/Season 01/a.mkv', Size: 1 }, { Id: b, Path: '/media/tv/Nobody (2020)/Season 01/b.mkv', Size: 1 }];
  m.jellyfin.addItem({ Id: id(12), Type: 'Series', Name: 'Nobody', ProviderIds: { Tvdb: '1' } });
  m.jellyfin.addItem({ Id: a, ...episode, SeriesId: id(12), SeriesName: 'Nobody', MediaSourceCount: 2, MediaSources: structuredClone(two) } as never);
  m.jellyfin.addItem({ Id: b, ...episode, SeriesId: id(12), SeriesName: 'Nobody', PrimaryVersionId: a, MediaSources: structuredClone(two) } as never);
  const before = deletes().length;
  const outcomes = await Promise.all([duplicates.deleteCopy(a, admin.id, 'admin'), duplicates.deleteCopy(b, admin.id, 'admin')]);
  assert.deepEqual(outcomes.map((o) => o.done), [true, false], 'Sonarr does not have the show: both were copies, one is left');
  assert.deepEqual(deletes().slice(before), [a]);
});

await run(() => m.close());
