// Jellyfin's identification checked against Sonarr's and Radarr's (library/identity.ts, 10/12/2026): the two traps of
// « Monster (2022) » (taken for « Monster High »; episodes without a number), with fakes of Sonarr/Radarr, Jellyfin and TMDB.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyBaseLogger } from 'fastify';
import { IDENTIFY_RETRY_MS, IdentityCheck, MISIDENTIFIED_EVENT, pairByFolder, arrTitles, sonarrNumbers } from '../src/library/identity.js';
import type { JellyfinItem } from '../src/jellyfin.js';
import type { Settings } from '../src/settings.js';

const hex = (n: number) => n.toString(16).padStart(32, '0');
const SETTINGS = { DownloadBackend: 'servarr', SonarrUrl: 'http://sonarr', SonarrApiKey: 'k', RadarrUrl: 'http://radarr', RadarrApiKey: 'k' } as unknown as Settings;
const MONSTER_DIR = 'Monster (2022) [tvdbid-389492]';
const MATRIX_DIR = 'The Matrix (1999) [imdbid-tt0133093]';

const monsterSonarr = { id: 9, title: 'Monster', year: 2022, tvdbId: 389492, tmdbId: 299939, imdbId: 'tt13207736', path: `/data/media/tv/${MONSTER_DIR}` };
const severanceSonarr = { id: 10, title: 'Severance', year: 2022, tvdbId: 371980, tmdbId: 95396, imdbId: 'tt11280740', path: '/data/media/tv/Severance (2022) [tvdbid-371980]' };
const matrixRadarr = { id: 3, title: 'The Matrix', year: 1999, tmdbId: 603, imdbId: 'tt0133093', path: `/data/media/movies/${MATRIX_DIR}` };

interface World {
  series: unknown[];
  movies: unknown[];
  items: JellyfinItem[];
  episodes: JellyfinItem[];
  files: Record<number, unknown[]>;
  sonarrEpisodes: Record<number, unknown[]>;
  find: Record<string, number[]>;
  external: Record<number, { tvdb_id?: number | null; imdb_id?: string | null }>;
  sonarrDown?: boolean;
}

function setup(w: Partial<World>, now = () => new Date('2026-12-10T12:00:00Z')) {
  const world: World = { series: [], movies: [], items: [], episodes: [], files: {}, sonarrEpisodes: {}, find: {}, external: {}, ...w };
  const applied: { id: string; result: Record<string, unknown> }[] = [];
  const updated: { id: string; item: Record<string, unknown> }[] = [];
  const bells: { userId: string; event: string; refId: string; title: string; message: string }[] = [];
  const lines: string[] = [];
  const log = { info: (_o: unknown, m: string) => lines.push(m), warn: (_o: unknown, m: string) => lines.push(`WARN ${m}`), debug: () => undefined } as unknown as FastifyBaseLogger;
  const check = new IdentityCheck({
    servarr: {
      allSeries: async () => { if (world.sonarrDown) throw new Error('Sonarr: network error'); return world.series; },
      allMovies: async () => world.movies,
      episodeFiles: async (_u: string, _k: string, id: number) => world.files[id] ?? [],
      episodes: async (_u: string, _k: string, id: number) => world.sonarrEpisodes[id] ?? [],
    },
    jellyfin: {
      allItems: async (q: URLSearchParams) => (q.get('includeItemTypes') === 'Episode' ? world.episodes : world.items),
      fullItem: async (id: string) => ({ Id: id, Name: 'Monster', IndexNumber: null, ParentIndexNumber: null, Overview: 'kept' }),
      updateItem: async (id: string, item: Record<string, unknown>) => { updated.push({ id, item }); },
      applySearchResult: async (id: string, result: Record<string, unknown>) => { applied.push({ id, result }); },
    },
    tmdb: {
      findByExternalId: async (id: string) => ({ tv_results: (world.find[id] ?? []).map((x) => ({ id: x })), movie_results: [] }),
      tvExternalIds: async (tmdbId: number) => world.external[tmdbId] ?? { tvdb_id: null, imdb_id: '' },
    },
    settings: () => SETTINGS,
    log, now,
    admins: async () => ['admin1', 'admin2'],
    bellOnce: (userId, event, build, refId) => {
      const t = ((k: string) => (k === 'notif_misidentified_body' ? '{jellyfin} | {title} | {arr} | {ids}' : k)) as never;
      bells.push({ userId, event, refId, ...build(t) });
    },
  });
  return { world, check, applied, updated, bells, lines };
}

const monsterHigh: JellyfinItem = { Id: hex(1), Type: 'Series', Name: 'Monster High : Un lycée pas comme les autres', Path: `/media/tv/${MONSTER_DIR}`, ProviderIds: { Tmdb: '131532', Tvdb: '425348' } };

test('trap 1: Monster taken for Monster High, TMDB knowing neither its TVDB nor its IMDb id: never identified blindly, the administrators told once, suspect', async () => {
  // Sonarr's own TMDB id (299939) is Lizzie Borden's show, and TMDB does not give it back that TVDB or IMDb id.
  const { check, applied, bells } = setup({ series: [monsterSonarr], items: [monsterHigh] });
  assert.equal(check.ready(), false);
  const r = await check.run();
  assert.equal(check.ready(), true);
  assert.equal(r.compared, 1);
  assert.deepEqual(applied, [], 'nothing applied: no TMDB id is certain');
  assert.ok(check.suspect(hex(1)), 'the unowned cleanup leaves it alone');
  assert.deepEqual(bells.map((b) => [b.userId, b.event, b.refId]), [['admin1', MISIDENTIFIED_EVENT, hex(1)], ['admin2', MISIDENTIFIED_EVENT, hex(1)]]);
  assert.equal(bells[0]!.title, 'Monster');
  assert.equal(bells[0]!.message, 'Monster High : Un lycée pas comme les autres | Monster | Sonarr | TVDB 389492, IMDb tt13207736');
  await check.run();
  assert.equal(bells.length, 2, 'told once');
});

test('trap 1, fixed by hand: identified as Monster (TMDB 113988, TVDB 389492), no longer suspect', async () => {
  const s = setup({ series: [monsterSonarr], items: [monsterHigh] });
  await s.check.run();
  s.world.items = [{ ...monsterHigh, Name: 'DAHMER - Monstre', ProviderIds: { Tmdb: '113988', Tvdb: '389492' } }];
  await s.check.run();
  assert.equal(s.check.suspect(hex(1)), false);
});

test('a series whose TMDB id TMDB finds by Sonarr\'s TVDB id: identified anew with Sonarr\'s ids', async () => {
  const wrong: JellyfinItem = { Id: hex(2), Type: 'Series', Name: 'Severance (1960)', Path: '/media/tv/Severance (2022) [tvdbid-371980]', ProviderIds: { Tmdb: '1' } };
  const { check, applied, bells } = setup({ series: [severanceSonarr], items: [wrong], find: { '371980': [95396] } });
  await check.run();
  assert.deepEqual(applied, [{ id: hex(2), result: { Name: 'Severance', ProductionYear: 2022, ProviderIds: { Tmdb: '95396', Tvdb: '371980', Imdb: 'tt11280740' }, SearchProviderName: 'TheMovieDb' } }]);
  assert.deepEqual(bells, []);
});

test('a series whose Sonarr TMDB id TMDB confirms (it gives back Sonarr\'s TVDB id): identified anew', async () => {
  const wrong: JellyfinItem = { Id: hex(2), Type: 'Series', Name: 'Severance (1960)', Path: '/media/tv/Severance (2022) [tvdbid-371980]', ProviderIds: { Tmdb: '1' } };
  const { check, applied } = setup({ series: [severanceSonarr], items: [wrong], external: { 95396: { tvdb_id: 371980 } } });
  await check.run();
  assert.equal(applied.length, 1);
  assert.equal((applied[0]!.result.ProviderIds as Record<string, string>).Tmdb, '95396');
});

test('a movie: Radarr\'s TMDB id is certain; still wrong on the next run: the administrators are told; tried again after a day', async () => {
  let clock = new Date('2026-12-10T12:00:00Z');
  const wrong: JellyfinItem = { Id: hex(3), Type: 'Movie', Name: 'The Matrix Reloaded', Path: `/media/mov/${MATRIX_DIR}/The.Matrix.1999.mkv`, ProviderIds: { Tmdb: '604' } };
  const { check, applied, bells } = setup({ movies: [matrixRadarr], items: [wrong] }, () => clock);
  await check.run();
  assert.deepEqual(applied.map((a) => a.result.ProviderIds), [{ Tmdb: '603', Imdb: 'tt0133093' }]);
  assert.deepEqual(bells, []);
  clock = new Date(clock.getTime() + 3600_000);
  await check.run();
  assert.equal(applied.length, 1, 'not applied again within a day');
  assert.equal(bells.length, 2, 'but the administrators are told');
  clock = new Date(clock.getTime() + IDENTIFY_RETRY_MS);
  await check.run();
  assert.equal(applied.length, 2, 'tried again after a day');
});

test('a title identified as its folder says is left alone; a folder name found twice is not judged', async () => {
  const right: JellyfinItem = { Id: hex(4), Type: 'Movie', Name: 'Matrix', Path: `/media/mov/${MATRIX_DIR}/m.mkv`, ProviderIds: { Imdb: 'tt0133093' } };
  const { check, applied, bells } = setup({ movies: [matrixRadarr], items: [right] });
  await check.run();
  assert.deepEqual([applied.length, bells.length, check.suspect(hex(4))], [0, 0, false]);
  const twice = [{ ...monsterHigh }, { ...monsterHigh, Id: hex(5), Path: `/media/kids/${MONSTER_DIR}` }];
  assert.deepEqual(pairByFolder(twice, arrTitles([monsterSonarr], 'Sonarr')), []);
});

test('a series a brick put there (hooks.ts, ownsItem) is never paired with Sonarr\'s of the same folder name', () => {
  const brickOwn = { ...monsterHigh, Path: `/media/tv-other/${MONSTER_DIR}`, ProviderIds: { url: 'https://video.example/monster', Tmdb: '1' } };
  const owns = (ids: unknown) => typeof ids === 'object' && ids !== null && 'url' in ids;
  assert.deepEqual(pairByFolder([brickOwn], arrTitles([monsterSonarr], 'Sonarr'), owns), []);
  assert.equal(pairByFolder([monsterHigh], arrTitles([monsterSonarr], 'Sonarr')).length, 1, 'Sonarr\'s own still is');
});

test('Sonarr unreachable before any run: not ready, so the unowned cleanup keeps waiting', async () => {
  const { check, lines } = setup({ series: [monsterSonarr], items: [monsterHigh], sonarrDown: true });
  await check.run();
  assert.equal(check.ready(), false);
  assert.ok(lines.includes('WARN identity check: could not read the libraries'));
});

test('trap 2: an episode without a number gets Sonarr\'s, from its file (a two-episode file too); numbered ones and unknown files untouched', async () => {
  const monster: JellyfinItem = { ...monsterHigh, Name: 'Monster', ProviderIds: { Tmdb: '113988', Tvdb: '389492' } };
  const dir = `/media/tv/${MONSTER_DIR}/Season 04`;
  const { check, updated } = setup({
    series: [monsterSonarr], items: [monster],
    episodes: [
      { Id: hex(11), Type: 'Episode', SeriesId: hex(1), Path: `${dir}/Monster.2022.S04E03.WEBDL-1080p.mkv`, IndexNumber: null, ParentIndexNumber: null },
      { Id: hex(12), Type: 'Episode', SeriesId: hex(1), Path: `${dir}/Monster.2022.S04E04E05.WEBDL-1080p.mkv`, IndexNumber: null, ParentIndexNumber: 4 },
      { Id: hex(13), Type: 'Episode', SeriesId: hex(1), Path: `${dir}/Monster.2022.S04E06.mkv`, IndexNumber: 6, ParentIndexNumber: 4 },
      { Id: hex(14), Type: 'Episode', SeriesId: hex(1), Path: `${dir}/stray.mkv`, IndexNumber: null, ParentIndexNumber: null },
      { Id: hex(15), Type: 'Episode', SeriesId: hex(99), Path: '/media/tv/Other/x.mkv', IndexNumber: null, ParentIndexNumber: null },
    ],
    files: { 9: [
      { id: 7, seasonNumber: 4, path: `/data/media/tv/${MONSTER_DIR}/Season 04/Monster.2022.S04E03.WEBDL-1080p.mkv` },
      { id: 8, seasonNumber: 4, relativePath: 'Season 04/Monster.2022.S04E04E05.WEBDL-1080p.mkv' },
      { id: 9, seasonNumber: 4, path: `/data/media/tv/${MONSTER_DIR}/Season 04/Monster.2022.S04E06.mkv` },
    ] },
    sonarrEpisodes: { 9: [{ episodeFileId: 7, episodeNumber: 3 }, { episodeFileId: 8, episodeNumber: 5 }, { episodeFileId: 8, episodeNumber: 4 }, { episodeFileId: 9, episodeNumber: 6 }, { episodeFileId: 0, episodeNumber: 7 }] },
  });
  const r = await check.run();
  assert.equal(r.numbered, 2);
  assert.deepEqual(updated.map((u) => [u.id, u.item.ParentIndexNumber, u.item.IndexNumber, u.item.IndexNumberEnd, u.item.Overview]), [
    [hex(11), 4, 3, null, 'kept'],
    [hex(12), 4, 4, 5, 'kept'],
  ], 'the rest of the item sent back as read');
});

test('trap 2 waits for trap 1: a suspect series\' episodes are not numbered', async () => {
  const { check, updated } = setup({
    series: [monsterSonarr], items: [monsterHigh],
    episodes: [{ Id: hex(11), Type: 'Episode', SeriesId: hex(1), Path: `/media/tv/${MONSTER_DIR}/Season 04/a.mkv`, IndexNumber: null }],
    files: { 9: [{ id: 7, seasonNumber: 4, relativePath: 'Season 04/a.mkv' }] }, sonarrEpisodes: { 9: [{ episodeFileId: 7, episodeNumber: 1 }] },
  });
  await check.run();
  assert.deepEqual(updated, []);
});

test('sonarrNumbers: by file name; a file without episodes is left out', () => {
  const m = sonarrNumbers([{ id: 1, seasonNumber: 2, relativePath: 'Season 02/a.mkv' }, { id: 2, seasonNumber: 2, relativePath: 'Season 02/b.mkv' }], [{ episodeFileId: 1, episodeNumber: 9 }]);
  assert.deepEqual([...m.entries()], [['a.mkv', { season: 2, first: 9, last: 9 }]]);
});
