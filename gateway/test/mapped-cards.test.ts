// A show filed as a season of another series, shown under its own name (library/mapped-cards.ts, 20/12/2026): Lizzie
// Borden, the season 4 of « Monster », which Jellyfin names after Dahmer. A fake Jellyfin and TMDB, the real index.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyBaseLogger } from 'fastify';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openDb } from '../src/db.js';
import { JellyfinClient } from '../src/jellyfin.js';
import { LibraryIndex, type LibraryEntry } from '../src/library/index.js';
import { commonName, MappedCards } from '../src/library/mapped-cards.js';
import { SHOW_ID_KEY, shownTmdbId, toEntry } from '../src/library/sync.js';
import { favoriteEntry } from '../src/social/likes.js';
import { SeriesMappingStore } from '../src/servarr/series-mapping.js';

type Json = Record<string, unknown>;
const hex = (n: number) => n.toString(16).padStart(32, '0');
const [SERIES, S4, E1, E2, S1, D1] = [1, 2, 3, 4, 5, 6].map(hex) as [string, string, string, string, string, string];
const DAHMER = "DAHMER - Monstre : L'Histoire de Jeffrey Dahmer";
const LIZZIE = "Monstre : L'Histoire de Lizzie Borden";
const at = new Date('2026-12-20T17:00:00Z');

function setup() {
  const db = openDb(':memory:');
  const mappings = new SeriesMappingStore(db);
  const index = new LibraryIndex(db, mappings);
  mappings.set({ tmdbId: 299939, tvdbId: 389492, tvdbTitle: 'Monster (2022)', seasons: [{ tmdbSeason: 1, sonarrSeason: 4 }], createdAt: at.toISOString() });
  const items = new Map<string, Json>();
  const images: string[] = [];
  const state = { updates: [] as string[], imagesDown: false, suspect: false, tmdbDown: false };
  const reindex = () => index.upsert([...items.values()].map((i) => toEntry(i as never)).filter((e): e is LibraryEntry => e !== null), at);
  const add = (i: Json) => { items.set(i.Id as string, { LockedFields: [], ProviderIds: {}, ImageTags: {}, ...i }); reindex(); };
  add({ Id: SERIES, Type: 'Series', Name: DAHMER, Overview: 'Jeffrey Dahmer a massacré', ProductionYear: 2022, Genres: ['Crime'], Tags: ['milwaukee'], OfficialRating: 'FR-18',
    People: [{ Name: 'Evan Peters', Role: 'Jeffrey Dahmer', Type: 'Actor' }], ProviderIds: { Tmdb: '113988', Tvdb: '389492' },
    ImageTags: { Primary: 'p', Logo: 'l', Thumb: 't' }, BackdropImageTags: ['b'] });
  add({ Id: S4, Type: 'Season', Name: 'Season 4', IndexNumber: 4, SeriesId: SERIES });
  add({ Id: E1, Type: 'Episode', Name: 'Monster', IndexNumber: 1, ParentIndexNumber: 4, SeriesId: SERIES, SeasonId: S4 });
  add({ Id: E2, Type: 'Episode', Name: 'Monster', IndexNumber: 2, ParentIndexNumber: 4, SeriesId: SERIES, SeasonId: S4 });
  const shows: Record<number, Json> = {
    299939: { name: LIZZIE, original_name: 'Monster: The Lizzie Borden Story', overview: 'Lizzie Borden massacre ses parents', first_air_date: '2026-09-17', last_air_date: '2026-09-17',
      status: 'Ended', genres: [{ name: 'Drame' }], keywords: { results: [{ name: 'axe' }] }, credits: { cast: [{ name: 'Ella Beatty', character: 'Lizzie Borden' }] },
      poster_path: '/lizzie.jpg', backdrop_path: '/lizzie-wide.jpg', vote_average: 7 },
    113988: { name: DAHMER, poster_path: '/dahmer.jpg', backdrop_path: '/dahmer-wide.jpg' },
  };
  const cards = new MappedCards({
    db, index, mappings, suspect: () => state.suspect, admins: async () => ['admin'], now: () => at,
    log: { info: () => undefined, warn: () => undefined } as unknown as FastifyBaseLogger,
    jellyfin: {
      fullItem: async (id) => structuredClone(items.get(id) ?? null),
      updateItem: async (id, item) => { state.updates.push(id); items.set(id, structuredClone(item)); reindex(); },
      downloadImage: async (id, type, url) => { if (state.imagesDown) throw new Error('down'); images.push(`${id === SERIES ? 'series' : 'season'} ${type} ${url.split('/').pop()}`); },
      deleteImage: async (id, type, i) => { images.push(`${id === SERIES ? 'series' : 'season'} -${type}${i ?? ''}`); },
    },
    tmdb: {
      details: async (_t, id) => { if (state.tmdbDown) throw new Error('down'); return shows[id]!; },
      seasonEpisodes: async () => ({ name: 'Mini-série', overview: '', poster_path: '/mini.jpg', episodes: [
        { episode_number: 1, name: 'Bain de sang', overview: 'Tourmentée' }, { episode_number: 2, name: 'Une chatte tenace', overview: '' }] }),
      tvImages: async (id) => (id === 299939 ? { logos: [{ iso_639_1: 'en', file_path: '/en.png' }, { iso_639_1: 'fr', file_path: '/fr.svg' }, { iso_639_1: 'fr', file_path: '/fr.png' }] } : { logos: [{ iso_639_1: 'fr', file_path: '/d.png' }], backdrops: [{ iso_639_1: 'fr', file_path: '/d-thumb.jpg' }] }),
    },
  });
  const dahmerArrives = () => {
    add({ Id: S1, Type: 'Season', Name: 'Season 1', IndexNumber: 1, SeriesId: SERIES });
    add({ Id: D1, Type: 'Episode', Name: 'Episode One', IndexNumber: 1, ParentIndexNumber: 1, SeriesId: SERIES, SeasonId: S1 });
  };
  return { db, index, mappings, items, images, state, cards, add, dahmerArrives, name: (id: string) => items.get(id)!.Name };
}

test('alone there, Lizzie Borden is the series: name, summary, cast, pictures, episodes; once', async () => {
  const s = setup();
  assert.equal(await s.cards.run(), 4);
  const series = s.items.get(SERIES)!;
  assert.deepEqual([series.Name, series.Overview, series.ProductionYear, series.Genres, series.Tags], [LIZZIE, 'Lizzie Borden massacre ses parents', 2026, ['Drame'], ['axe']]);
  assert.deepEqual(series.People, [{ Name: 'Ella Beatty', Role: 'Lizzie Borden', Type: 'Actor' }]);
  assert.equal(series.OfficialRating, 'FR-18', 'what keeps it from children stays');
  assert.deepEqual([s.name(S4), s.name(E1), s.name(E2)], ['Mini-série', 'Bain de sang', 'Une chatte tenace']);
  assert.deepEqual(s.images, ['series Primary lizzie.jpg', 'series Backdrop lizzie-wide.jpg', 'series -Backdrop0', 'series Logo fr.png', 'series -Thumb', 'season Primary mini.jpg']);
  s.state.updates.length = 0;
  assert.equal(await s.cards.run(), 0);
  assert.deepEqual(s.state.updates, [], 'nothing written again');
});

test('the ids requests and cleanups go by are untouched; the season stays the show\'s, never LockData', async () => {
  const s = setup();
  await s.cards.run();
  assert.deepEqual(s.items.get(SERIES)!.ProviderIds, { Tmdb: '113988', Tvdb: '389492', [SHOW_ID_KEY]: '299939' });
  assert.equal(s.items.get(SERIES)!.LockData, undefined, 'it would lock every episode');
  assert.equal(s.index.get(SERIES)!.tmdbId, 113988);
  assert.equal(s.index.findItemId('tv', 299939), S4);
  assert.equal(s.index.findItemId('tv', 113988), null);
  assert.deepEqual(s.index.listEpisodeKeys(299939), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }]);
});

test('Dahmer arrives: the series takes the name they share and its own card, Lizzie Borden keeps hers on her season; gone again, hers again', async () => {
  const s = setup();
  await s.cards.run();
  s.images.length = 0;
  s.dahmerArrives();
  await s.cards.run();
  const series = s.items.get(SERIES)!;
  assert.deepEqual([series.Name, series.Overview, series.ProductionYear], ['Monster', 'Jeffrey Dahmer a massacré', 2022]);
  assert.deepEqual(series.ProviderIds, { Tmdb: '113988', Tvdb: '389492' });
  assert.deepEqual([s.name(S4), s.name(S1), s.name(D1)], [LIZZIE, 'Season 1', 'Episode One']);
  assert.ok(s.images.includes('series Primary dahmer.jpg') && s.images.includes('series Thumb d-thumb.jpg'));
  assert.equal(await s.cards.run(), 0);
  s.items.delete(S1); s.items.delete(D1); s.index.remove([S1, D1]);
  await s.cards.run();
  assert.deepEqual([s.name(SERIES), s.name(S4)], [LIZZIE, 'Mini-série']);
});

test('the mapped season gone, or its mapping: the series is given its own card back', async () => {
  for (const how of ['season', 'mapping']) {
    const s = setup();
    await s.cards.run();
    if (how === 'season') { s.dahmerArrives(); for (const id of [S4, E1, E2]) { s.items.delete(id); s.index.remove([id]); } } else s.mappings.remove(299939);
    await s.cards.run();
    const series = s.items.get(SERIES)!;
    assert.deepEqual([series.Name, series.LockedFields, series.ProviderIds], [DAHMER, [], { Tmdb: '113988', Tvdb: '389492' }], how);
    assert.equal(await s.cards.run(), 0);
  }
});

test('a picture that fails is tried again, what the series said before still kept; an administrator\'s own name stays', async () => {
  const s = setup();
  s.state.imagesDown = true;
  await s.cards.run();
  s.state.imagesDown = false;
  await s.cards.run();
  assert.ok(s.images.includes('series Primary lizzie.jpg'));
  s.items.get(SERIES)!.Name = 'Lizzie';
  s.add(s.items.get(SERIES)!);
  assert.equal(await s.cards.run(), 0);
  assert.equal(s.name(SERIES), 'Lizzie');
  s.add({ ...s.items.get(SERIES)!, Name: DAHMER });
  await s.cards.run();
  assert.equal(s.name(SERIES), LIZZIE, 'Jellyfin putting its former name back is not an edit');
  s.mappings.remove(299939);
  await s.cards.run();
  assert.equal(s.name(SERIES), DAHMER);
});

test('a series Jellyfin holds for another title, TMDB down, a show under its own TMDB id: nothing written', async () => {
  const s = setup();
  s.state.suspect = true;
  assert.equal(await s.cards.run(), 0);
  s.state.suspect = false;
  s.state.tmdbDown = true;
  assert.equal(await s.cards.run(), 0);
  s.state.tmdbDown = false;
  s.add({ ...s.items.get(SERIES)!, ProviderIds: { Tmdb: '299939', Tvdb: '389492' } });
  assert.equal(await s.cards.run(), 0);
  assert.deepEqual(s.state.updates, []);
});

test('what a member reads goes by the show: likes; the common name without its year', () => {
  const item = { Id: SERIES, Type: 'Series', Name: LIZZIE, ProviderIds: { Tmdb: '113988', Imdb: 'tt1', [SHOW_ID_KEY]: '299939' } };
  assert.equal(shownTmdbId(item.ProviderIds), 299939);
  assert.equal(shownTmdbId({ Tmdb: '113988' }), 113988);
  assert.equal(favoriteEntry(item as never)!.TmdbId, 299939);
  assert.equal(commonName('Monster (2022)'), 'Monster');
  assert.equal(commonName('Berlin'), 'Berlin');
});

test('an item is sent back to Jellyfin without its trickplay, which it cannot read (HTTP 500)', async () => {
  const bodies: Json[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (c: Buffer) => { text += c.toString(); });
    req.on('end', () => { bodies.push(JSON.parse(text) as Json); res.writeHead(204).end(); });
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  try {
    const item = { Id: E1, Name: 'Bain de sang', Trickplay: { [E1]: { 320: { Width: 320 } } } };
    await new JellyfinClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 'key').updateItem(E1, item);
    assert.deepEqual(bodies, [{ Id: E1, Name: 'Bain de sang' }]);
    assert.ok(item.Trickplay, 'the caller\'s item is left as it is');
  } finally {
    server.close();
  }
});
