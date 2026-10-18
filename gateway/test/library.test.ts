// The library index and its synchronisation with Jellyfin: what JellyCrowd's LibraryMatcher
// answered (series only with an episode, sizes of the item's own file, seasons and episodes
// off their series, virtual episodes left out), and the three ways the index follows
// Jellyfin (full sweep with confirmed removals, incremental sweep, LibraryChanged).
//
// Run with: npm test

import { openDb } from '../src/db.js';
import { JellyfinClient } from '../src/jellyfin.js';
import { LibraryIndex } from '../src/library/index.js';
import { LibraryMembership } from '../src/library/membership.js';
import { LibrarySync, parseTmdbId, SweepError, toEntry } from '../src/library/sync.js';
import { API_KEY, newId, startFakeJellyfin, type FakeJellyfin } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';

const jf: FakeJellyfin = await startFakeJellyfin();
const silent = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, child() { return silent; }, level: 'silent', silent() {} } as never;

/** A small library: two movies (one with two versions), a series with two seasons, an emptied series. */
function library() {
  jf.reset();
  const ids = { inception: newId(), matrix: newId(), matrix720: newId(), home: newId(), got: newId(), s1: newId(), s2: newId(), e11: newId(), e12: newId(), e21: newId(), e13v: newId(), bb: newId(), bbs1: newId() };
  jf.addItem({ Id: ids.inception, Type: 'Movie', Name: 'Inception', ProviderIds: { Tmdb: '27205', Imdb: 'tt1375666' }, MediaSources: [{ Id: ids.inception, Size: 1000 }] });
  jf.addItem({ Id: ids.matrix, Type: 'Movie', Name: 'Matrix', ProviderIds: { Tmdb: '603' }, MediaSources: [{ Id: ids.matrix, Size: 1500 }, { Id: ids.matrix720, Size: 800 }] });
  jf.addItem({ Id: ids.home, Type: 'Movie', Name: 'Home video', MediaSources: [{ Id: ids.home, Size: 10 }] });
  jf.addItem({ Id: ids.got, Type: 'Series', Name: 'Game of Thrones', ProviderIds: { Tmdb: '1399' } });
  // A season's ProviderIds.Tmdb is TMDB's season id: never taken for the series'.
  jf.addItem({ Id: ids.s1, Type: 'Season', Name: 'Season 1', SeriesId: ids.got, IndexNumber: 1, ProviderIds: { Tmdb: '3624' } });
  jf.addItem({ Id: ids.s2, Type: 'Season', Name: 'Season 2', SeriesId: ids.got, IndexNumber: 2, ProviderIds: { Tmdb: '3625' } });
  jf.addItem({ Id: ids.e11, Type: 'Episode', Name: 'Winter Is Coming', SeriesId: ids.got, SeasonId: ids.s1, ParentIndexNumber: 1, IndexNumber: 1, MediaSources: [{ Id: ids.e11, Size: 100 }] });
  jf.addItem({ Id: ids.e12, Type: 'Episode', Name: 'The Kingsroad', SeriesId: ids.got, SeasonId: ids.s1, ParentIndexNumber: 1, IndexNumber: 2, MediaSources: [{ Id: ids.e12, Size: 110 }] });
  jf.addItem({ Id: ids.e21, Type: 'Episode', Name: 'The North Remembers', SeriesId: ids.got, SeasonId: ids.s2, ParentIndexNumber: 2, IndexNumber: 1, MediaSources: [{ Id: ids.e21, Size: 120 }] });
  jf.addItem({ Id: ids.e13v, Type: 'Episode', Name: 'Lord Snow', SeriesId: ids.got, SeasonId: ids.s1, ParentIndexNumber: 1, IndexNumber: 3, LocationType: 'Virtual' });
  jf.addItem({ Id: ids.bb, Type: 'Series', Name: 'Breaking Bad', ProviderIds: { Tmdb: '1396' } });
  jf.addItem({ Id: ids.bbs1, Type: 'Season', Name: 'Season 1', SeriesId: ids.bb, IndexNumber: 1 });
  const db = openDb(':memory:');
  const index = new LibraryIndex(db);
  const sync = new LibrarySync({ jellyfin: new JellyfinClient(jf.url, API_KEY), index, log: silent, pageSize: 4 });
  return { ids, index, sync };
}

test('the TMDB id is read as JellyCrowd reads it (int.TryParse, provider key without case)', () => {
  assert.equal(parseTmdbId({ Tmdb: '603' }), 603);
  assert.equal(parseTmdbId({ tmdb: ' 603 ' }), 603);
  assert.equal(parseTmdbId({ Tmdb: '603a' }), null);
  assert.equal(parseTmdbId({ Imdb: 'tt1' }), null);
  assert.equal(parseTmdbId(null), null);
  assert.equal(toEntry({ Id: newId(), Type: 'Episode', LocationType: 'Virtual' }), null, 'virtual episodes are left out');
  assert.equal(toEntry({ Id: newId(), Type: 'Person' }), null);
});

test('full sweep: what LibraryMatcher answered', async () => {
  const { ids, index, sync } = library();
  const result = await sync.fullSweep();
  assert.equal(result.added.length, 11, 'everything but the virtual episode');
  assert.equal(index.findItemId('movie', 27205), ids.inception);
  assert.equal(index.findItemId('movie', 1), null);
  assert.equal(index.findItemId('tv', 1399), ids.got);
  assert.equal(index.findItemId('tv', 1396), null, 'a series without an episode is not there');
  assert.equal(index.findItemId('tv', 3624), null, "a season's TMDB id is not a series'");
  assert.equal(index.findItemId('book', 1), null);
  // Sizes: the item's own file only (a movie's other version is not counted, as JellyCrowd 1.5 does).
  assert.equal(index.getSizeBytes('movie', 603), 1500);
  assert.equal(index.getSizeBytes('tv', 1399), 330);
  assert.equal(index.getSizeBytes('tv', 1399, 1), 210);
  assert.equal(index.getSizeBytes('tv', 1399, 1, 2), 110);
  assert.equal(index.getSizeBytes('tv', 1396), 0);
  // Episodes and seasons hang off their series.
  assert.equal(index.findEpisodeItemId(1399, 1, 2), ids.e12);
  assert.equal(index.findEpisodeItemId(1399, 2, null), ids.e21);
  assert.equal(index.findEpisodeItemId(1399, 1, 3), null, 'the virtual episode is not there');
  assert.equal(index.findEpisodeItemId(1399, null, null), ids.got);
  assert.equal(index.findSeasonItemId(1399, 2), ids.s2);
  assert.equal(index.findSeasonItemId(1396, 1), ids.bbs1, 'the emptied series still has its season, as in Jellyfin');
  assert.deepEqual(index.listEpisodeKeys(1399), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 2, episode: 1 }]);
  assert.deepEqual(index.listEpisodeKeys(1399, 2), [{ season: 2, episode: 1 }]);
  // By season, as ListLibraryMedia; a series without a numbered season would be one entry.
  const media = index.listLibraryMedia();
  assert.deepEqual(media.map((m) => [m.mediaType, m.tmdbId, m.season, m.sizeBytes]).sort(), [
    ['movie', 27205, null, 1000], ['movie', 603, null, 1500], ['tv', 1396, 1, 0], ['tv', 1399, 1, 210], ['tv', 1399, 2, 120],
  ].sort());
  // A season knows its show (the administrators' "Médias" deletes a show whole); a movie has none.
  assert.ok(media.filter((m) => m.mediaType === 'tv').every((m) => m.seriesItemId !== null));
  assert.equal(media.find((m) => m.tmdbId === 1399 && m.season === 2)!.seriesItemId, ids.got);
  assert.ok(media.filter((m) => m.mediaType === 'movie').every((m) => m.seriesItemId === null));
  // Titles of the events: the episode carries its series' TMDB id.
  const e21 = result.added.find((t) => t.itemId === ids.e21)!;
  assert.deepEqual([e21.mediaType, e21.tmdbId, e21.season, e21.episode], ['tv', 1399, 2, 1]);
  // A second sweep changes nothing.
  const again = await sync.fullSweep();
  assert.deepEqual([again.added.length, again.updated.length, again.removed.length], [0, 0, 0]);
});

test('forget: an item just deleted leaves at once, with its seasons and episodes; its announcement then finds nothing', async () => {
  const { ids, index, sync } = library();
  await sync.fullSweep();
  assert.deepEqual(index.forget(ids.s2).map((e) => e.itemId).sort(), [ids.s2, ids.e21].sort(), 'a season and its episode');
  assert.ok(index.get(ids.got) && index.get(ids.e12), 'the show and its other season stay');
  const show = index.forget(ids.got).map((e) => e.itemId);
  assert.ok(show.includes(ids.got) && show.includes(ids.s1) && show.includes(ids.e11) && show.includes(ids.e12), 'a show and all it holds');
  assert.equal(index.findItemId('tv', 1399), null);
  assert.deepEqual(index.forget(ids.got), [], 'twice: nothing');
  jf.removeItem(ids.got);
  const late = await sync.applyLibraryChanged({ ItemsRemoved: [ids.got] });
  assert.deepEqual(late.removed, []);
});

test('a file of two episodes (S01E01-E02, IndexNumberEnd) counts for both (30/10/2026: The Last Man on Earth)', async () => {
  const { ids, index, sync } = library();
  const tlm = newId(), tlms1 = newId(), double = newId(), e13 = newId();
  jf.addItem({ Id: tlm, Type: 'Series', Name: 'The Last Man on Earth', ProviderIds: { Tmdb: '61888' } });
  jf.addItem({ Id: tlms1, Type: 'Season', Name: 'Season 1', SeriesId: tlm, IndexNumber: 1 });
  jf.addItem({ Id: double, Type: 'Episode', Name: 'Alive in Tucson / The Elephant in the Room', SeriesId: tlm, SeasonId: tlms1, ParentIndexNumber: 1, IndexNumber: 1, IndexNumberEnd: 2, MediaSources: [{ Id: double, Size: 580 }] });
  jf.addItem({ Id: e13, Type: 'Episode', Name: 'Sweet Melissa', SeriesId: tlm, SeasonId: tlms1, ParentIndexNumber: 1, IndexNumber: 3, MediaSources: [{ Id: e13, Size: 220 }] });
  await sync.fullSweep();
  assert.equal(index.get(double)!.episodeNumberEnd, 2);
  assert.equal(index.get(e13)!.episodeNumberEnd, null, 'one episode: no end');
  assert.equal(index.get(ids.e11)!.episodeNumberEnd, null);
  assert.deepEqual(index.listEpisodeKeys(61888, 1), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 1, episode: 3 }]);
  assert.deepEqual(index.listEpisodeKeys(61888), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 1, episode: 3 }]);
  assert.equal(index.findEpisodeItemId(61888, 1, 1), double);
  assert.equal(index.findEpisodeItemId(61888, 1, 2), double, 'the second episode is in the first one\'s file');
  assert.equal(index.findEpisodeItemId(61888, 1, 3), e13);
  assert.equal(index.findEpisodeItemId(61888, 1, 4), null);
  assert.equal(index.getSizeBytes('tv', 61888, 1), 800, 'the file counted once');
  // A second sweep changes nothing; an end Jellyfin drops (the file replaced by two) is an update.
  const again = await sync.fullSweep();
  assert.deepEqual([again.added.length, again.updated.length, again.removed.length], [0, 0, 0]);
  delete jf.items.find((i) => i.Id === double)!.IndexNumberEnd;
  const changed = await sync.applyLibraryChanged({ ItemsUpdated: [double] });
  assert.deepEqual(changed.updated.map((t) => t.itemId), [double]);
  assert.deepEqual(index.listEpisodeKeys(61888, 1), [{ season: 1, episode: 1 }, { season: 1, episode: 3 }]);
  assert.equal(index.findEpisodeItemId(61888, 1, 2), null);
  // An end that is not past the first episode is no range.
  assert.equal(toEntry({ Id: newId(), Type: 'Episode', SeriesId: tlm, ParentIndexNumber: 1, IndexNumber: 5, IndexNumberEnd: 5 })!.episodeNumberEnd, null);
  assert.equal(toEntry({ Id: newId(), Type: 'Movie', IndexNumber: 1, IndexNumberEnd: 2 })!.episodeNumberEnd, null);
});

test('an episode number with its own file comes before a range that also holds it', async () => {
  const { index, sync } = library();
  const show = newId(), s1 = newId(), double = newId(), alone = newId();
  jf.addItem({ Id: show, Type: 'Series', Name: 'Show', ProviderIds: { Tmdb: '7' } });
  jf.addItem({ Id: s1, Type: 'Season', Name: 'Season 1', SeriesId: show, IndexNumber: 1 });
  jf.addItem({ Id: double, Type: 'Episode', Name: 'One and two', SeriesId: show, SeasonId: s1, ParentIndexNumber: 1, IndexNumber: 1, IndexNumberEnd: 2 });
  jf.addItem({ Id: alone, Type: 'Episode', Name: 'Two', SeriesId: show, SeasonId: s1, ParentIndexNumber: 1, IndexNumber: 2 });
  await sync.fullSweep();
  assert.equal(index.findEpisodeItemId(7, 1, 2), alone);
  assert.deepEqual(index.listEpisodeKeys(7, 1), [{ season: 1, episode: 1 }, { season: 1, episode: 2 }], 'each episode once');
});

test('full sweep: a removal is confirmed by id before the index forgets anything', async () => {
  const { ids, index, sync } = library();
  await sync.fullSweep();
  jf.removeItem(ids.e21);
  const result = await sync.fullSweep();
  assert.deepEqual(result.removed.map((t) => [t.itemId, t.tmdbId, t.season, t.episode]), [[ids.e21, 1399, 2, 1]]);
  assert.equal(index.getSizeBytes('tv', 1399, 2), 0);
  // An item missing from the listing but still there by id (a page that shifted) stays.
  const before = index.count();
  jf.listingHides.push(ids.inception);
  const second = await sync.fullSweep();
  assert.equal(second.removed.length, 0);
  assert.equal(index.count(), before, 'nothing removed');
  assert.ok(jf.calls('items').some((r) => r.url.includes(`ids=${ids.inception}`)), 'checked by id');
});

test('full sweep: a total that changes between pages makes the sweep fail, removing nothing', async () => {
  const { index, sync } = library();
  await sync.fullSweep();
  const count = index.count();
  // Each page call adds an item: the total changes.
  const original = jf.items;
  let pages = 0;
  const proxy = new Proxy(original, {
    get(target, prop, receiver) {
      if (prop === 'filter') {
        pages++;
        if (pages === 2) target.push({ Id: newId(), Type: 'Movie', Name: 'Late', DateLastSaved: new Date().toISOString() });
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  jf.items = proxy;
  await assert.rejects(sync.fullSweep(), SweepError);
  jf.items = original;
  assert.equal(index.count(), count);
});

test('incremental sweep: what was saved since, never a removal', async () => {
  const { ids, index, sync } = library();
  await sync.fullSweep();
  const since = new Date();
  jf.removeItem(ids.e12);
  const late = newId();
  jf.addItem({ Id: late, Type: 'Movie', Name: 'Interstellar', ProviderIds: { Tmdb: '157336' }, MediaSources: [{ Id: late, Size: 42 }], DateLastSaved: new Date(Date.now() + 1000).toISOString() });
  const result = await sync.incrementalSweep(since);
  assert.deepEqual(result.added.map((t) => t.tmdbId), [157336]);
  assert.equal(result.removed.length, 0);
  assert.equal(index.findEpisodeItemId(1399, 1, 2), ids.e12, 'still indexed until a full sweep');
  assert.ok(jf.calls('items').some((r) => r.url.includes('minDateLastSaved=')));
});

test('LibraryChanged: removed ids leave, added and updated ones are read again', async () => {
  const { ids, index, sync } = library();
  await sync.fullSweep();
  const late = newId();
  jf.addItem({ Id: late, Type: 'Episode', Name: 'Lord Snow', SeriesId: ids.got, SeasonId: ids.s1, ParentIndexNumber: 1, IndexNumber: 3, MediaSources: [{ Id: late, Size: 130 }] });
  jf.removeItem(ids.inception);
  const matrix = jf.items.find((i) => i.Id === ids.matrix)!;
  matrix.MediaSources = [{ Id: ids.matrix, Size: 1600 }];
  const result = await sync.applyLibraryChanged({
    ItemsAdded: [late], ItemsRemoved: [ids.inception, newId()], ItemsUpdated: [ids.matrix, ids.got], FoldersAddedTo: [ids.s1],
  });
  assert.deepEqual(result.added.map((t) => [t.type, t.tmdbId, t.season, t.episode]), [['Episode', 1399, 1, 3]]);
  assert.deepEqual(result.removed.map((t) => [t.type, t.tmdbId]), [['Movie', 27205]]);
  assert.deepEqual(result.updated.map((t) => [t.type, t.tmdbId]), [['Movie', 603]], 'the unchanged series is no update');
  assert.equal(index.getSizeBytes('movie', 603), 1600);
  assert.equal(index.findItemId('movie', 27205), null);
  // An episode that became virtual leaves the index.
  const e11 = jf.items.find((i) => i.Id === ids.e11)!;
  e11.LocationType = 'Virtual';
  const second = await sync.applyLibraryChanged({ ItemsUpdated: [ids.e11] });
  assert.deepEqual(second.removed.map((t) => t.itemId), [ids.e11]);
});

test('calls carry the API key, ask for ProviderIds and MediaSources, and leave virtual items out', async () => {
  const { sync } = library();
  await sync.fullSweep();
  const call = jf.calls('items')[0]!;
  assert.equal(call.authorization, `MediaBrowser Token="${API_KEY}"`);
  const q = new URL(call.url, 'http://x').searchParams;
  assert.equal(q.get('includeItemTypes'), 'Movie,Series,Season,Episode');
  assert.equal(q.get('excludeLocationTypes'), 'Virtual');
  assert.equal(q.get('fields'), 'ProviderIds,MediaSources');
  assert.equal(q.get('recursive'), 'true');
});

test('each movie and series in its library (the administrators\' "Médias" filter): kept a minute; nothing when Jellyfin fails', async () => {
  const [films, shows] = [jf.libraries[0]!, jf.libraries[1]!];
  const movie = jf.addItem({ Id: newId(), Name: 'Dune', Type: 'Movie', LibraryId: films.ItemId });
  const series = jf.addItem({ Id: newId(), Name: 'Berlin', Type: 'Series', LibraryId: shows.ItemId });
  const added = [movie.Id, series.Id];
  let clock = 1_000_000;
  const membership = new LibraryMembership(new JellyfinClient(jf.url, API_KEY), () => clock, silent);
  try {
    const map = await membership.map();
    assert.deepEqual(map.get(movie.Id.replace(/-/g, '').toLowerCase()), { id: films.ItemId.replace(/-/g, '').toLowerCase(), name: films.Name });
    assert.deepEqual(map.get(series.Id.replace(/-/g, '').toLowerCase())?.name, shows.Name);
    // Kept a minute: a title added meanwhile shows after it.
    const later = jf.addItem({ Id: newId(), Name: 'Alien', Type: 'Movie', LibraryId: films.ItemId });
    added.push(later.Id);
    assert.equal((await membership.map()).has(later.Id.replace(/-/g, '').toLowerCase()), false);
    clock += 61_000;
    assert.equal((await membership.map()).has(later.Id.replace(/-/g, '').toLowerCase()), true);
    jf.faults.libraries = 500;
    clock += 61_000;
    assert.equal((await membership.map()).size, 0, 'the libraries unreadable: no filter rather than a wrong one');
  } finally {
    delete jf.faults.libraries;
    for (const id of added) jf.removeItem(id);
  }
});

await run(() => jf.close());
