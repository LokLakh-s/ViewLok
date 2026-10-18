// The sagas of films (22/10/2026, lib/sagas.ts and lib/sagaGrid.ts): « La Révolution française », two films Jellyfin keeps
// as a series of two episodes, read as films: their cards, their place among the films of a grid, the searches, the
// newest, the requests' words; the series out of the series.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import type { BaseItem } from '@/lib/jellyfin/types';
import { rowTitle } from '@/lib/jellycrowd/labels';
import { historyEntryLabel } from '@/lib/jellycrowd/activity';
import { requestTitle } from '@/lib/jellycrowd/admin/requests';
import { defaultLibraryFilters, libraryItemsQuery, type LibraryFilters } from '@/lib/search/libraryFilters';
import {
  excludedSeries, holdsParts, latestWithSagas, mergeParts, partsInOrder, partsQuery, sagaSearch, sagaSeriesQuery, SAGA_SORT_FIELDS,
} from '@/lib/sagaGrid';
import { NO_SAGAS, partOf, requestPart, sagaOf, sagasOf, setSagasForTest, showsParts } from '@/lib/sagas';
import { libraryFacts, playAction } from '@/lib/title';
import { cardText } from '@/ui/itemText';

setLang('fr');

const FILMS = 'f137a2dd21bbc1b99aa5c0f6bf02a805';
const SERIES = '98cc2209a7bb7d8a01dbe56109883861';
const P1 = 'a0c390fc19817cfe9600871b4f67aee6';
const P2 = '32eb63b1feb390fc30ce7558c1f64dea';
const sagas = sagasOf({
  FilmsLibraryId: 'F137A2DD-21BB-C1B9-9AA5-C0F6BF02A805',
  Sagas: [{ SeriesId: SERIES, TmdbId: 292496, FilmTmdbId: 4228, Parts: [
    { ItemId: P1, Number: 1, SeasonNumber: 1, EpisodeNumber: 1 }, { ItemId: P2, Number: 2, SeasonNumber: 1, EpisodeNumber: 2 },
  ] }],
});

const item = (o: Partial<BaseItem>): BaseItem => ({ Id: 'x', Name: 'X', Type: 'Movie', ...o }) as BaseItem;
const part1 = item({ Id: P1, Type: 'Episode', Name: 'Les Années Lumière', SeriesId: SERIES, SeriesName: 'La Révolution Française', IndexNumber: 1, ParentIndexNumber: 1,
  DateCreated: '2026-10-21T20:57:00Z', PremiereDate: '1989-10-25T00:00:00Z' });
const part2 = item({ Id: P2, Type: 'Episode', Name: 'Les Années Terribles', SeriesId: SERIES, SeriesName: 'La Révolution Française', IndexNumber: 2, ParentIndexNumber: 1,
  DateCreated: '2026-10-21T20:57:30Z', PremiereDate: '1989-11-01T00:00:00Z' });
const film = (name: string, o: Partial<BaseItem> = {}) => item({ Id: `m-${name}`, Name: name, SortName: name.toLowerCase(), ...o });
const filters = (o: Partial<LibraryFilters> = {}): LibraryFilters => ({ ...defaultLibraryFilters(2026), ...o });

test('the server\'s answer: by series, part and TMDB id; ids with or without dashes; nothing known: nothing changes', () => {
  assert.equal(sagas.filmsLibraryId, FILMS);
  assert.equal(partOf(part2, sagas)?.part.Number, 2);
  assert.equal(partOf({ ...part2, Type: 'Movie' }, sagas), null, 'only an episode is a part');
  assert.equal(sagaOf(item({ Id: SERIES.toUpperCase(), Type: 'Series' }), sagas)?.FilmTmdbId, 4228);
  assert.equal(sagaOf(item({ Id: 's1', Type: 'Season', SeriesId: SERIES }), sagas)?.TmdbId, 292496, 'a season of it too');
  assert.equal(requestPart(292496, 1, 2, sagas), 2);
  assert.equal(requestPart(292496, 1, null, sagas), null, 'a season: no part');
  assert.equal(requestPart(1399, 1, 2, sagas), null);
  assert.ok(showsParts(null, sagas) && showsParts(FILMS, sagas) && !showsParts('other', sagas));
  assert.equal(partOf(part1, NO_SAGAS), null);
  assert.deepEqual(sagasOf(null), { ...NO_SAGAS, bySeries: new Map(), byPart: new Map(), byTmdb: new Map() });
});

test('a part\'s card and page: a film, « Partie 1 · La Révolution Française »; the saga\'s: its films', () => {
  assert.deepEqual(cardText(part1, sagas), { title: 'Les Années Lumière', subtitle: 'Partie 1 · La Révolution Française' });
  assert.deepEqual(cardText(part1, NO_SAGAS).title, 'La Révolution Française', 'not a saga: an episode');
  setSagasForTest(sagas);
  try {
    const text = (f: ReturnType<typeof libraryFacts>[number] | undefined) => (f && 'text' in f ? f.text : null);
    assert.equal(text(libraryFacts(part1, { part: 1 })[0]), 'Partie 1');
    assert.equal(text(libraryFacts(item({ Type: 'Series', Name: 'La Révolution Française' }), { seasons: 1, films: 2 })[0]), '2 films');
    assert.equal(playAction(item({ Type: 'Series' }), part2)?.label, 'Lecture Partie 2');
  } finally {
    setSagasForTest(NO_SAGAS);
  }
});

test('grids: the series out of the series\', the parts among the films (the films\' library or every library)', () => {
  assert.deepEqual(excludedSeries(filters({ type: 'series' }), undefined, sagas), [SERIES]);
  assert.deepEqual(excludedSeries(filters({ type: 'movie' }), undefined, sagas), []);
  assert.deepEqual(excludedSeries(filters(), ['Movie', 'Series', 'Video'], sagas), [SERIES], 'a mixed library');
  assert.ok(holdsParts(filters({ type: 'movie', library: FILMS }), undefined, sagas));
  assert.ok(holdsParts(filters(), undefined, sagas), 'Recherche, every library');
  assert.ok(!holdsParts(filters({ type: 'movie', library: 'audiobooks' }), undefined, sagas), 'another library of films');
  assert.ok(!holdsParts(filters({ type: 'series' }), undefined, sagas));
  assert.ok(!holdsParts(filters({ type: 'movie' }), undefined, NO_SAGAS));
  const q = libraryItemsQuery(filters({ type: 'series' }), { startIndex: 0, limit: 60, year: 2026, exclude: [SERIES], fields: SAGA_SORT_FIELDS });
  assert.deepEqual([q.excludeItemIds, q.fields], [[SERIES], ['PrimaryImageAspectRatio', 'SortName', 'DateCreated']]);
});

test('the parts\' filters: theirs on them, the rest on their series; none of the series\': none asked', () => {
  const f = filters({ played: 'unplayed', minYear: 1989, maxYear: 1989, audio: ['fre'], quality: 'hd', features: ['subtitles', 'trailer'], genres: ['Drame', 'Histoire'], person: 'p1' });
  const q = partsQuery(f, sagas, 2026);
  assert.deepEqual([q.ids, q.includeItemTypes, q.filters, q.years, q.audioLanguages, q.isHd, q.hasSubtitles, q.genres, q.hasTrailer],
    [[P1, P2], ['Episode'], ['IsUnplayed'], [1989], ['fre'], true, true, undefined, undefined]);
  const s = sagaSeriesQuery(f, sagas)!;
  assert.deepEqual([s.ids, s.genres, s.personIds, s.hasTrailer, s.hasSubtitles, s.filters], [[SERIES], 'Drame|Histoire', ['p1'], true, undefined, undefined]);
  assert.equal(sagaSeriesQuery(filters({ played: 'played' }), sagas), null);
});

test('mergeParts: each part before the first film it sorts before, the rest once the last page is in; both ways', () => {
  const films = [film('Amélie'), film('Les Misérables'), film('Matrix')];
  const names = (l: BaseItem[]) => l.map((i) => i.Name);
  assert.deepEqual(names(mergeParts(films, [part2, part1], 'title', 'asc', false)),
    ['Amélie', 'Les Années Lumière', 'Les Années Terribles', 'Les Misérables', 'Matrix'], 'by their own names, accents aside');
  assert.deepEqual(names(mergeParts([film('Amélie')], [part1], 'title', 'asc', false)), ['Amélie'], 'after the page: waits for the next');
  assert.deepEqual(names(mergeParts([film('Amélie')], [part1], 'title', 'asc', true)), ['Amélie', 'Les Années Lumière'], 'the last page: at the end');
  assert.deepEqual(names(mergeParts([film('Matrix'), film('Amélie')], [part1], 'title', 'desc', false)), ['Matrix', 'Les Années Lumière', 'Amélie']);
  const added = [film('New', { DateCreated: '2026-10-22T00:00:00Z' }), film('Old', { DateCreated: '2026-01-01T00:00:00Z' })];
  assert.deepEqual(names(mergeParts(added, [part1, part2], 'added', 'desc', false)), ['New', 'Les Années Terribles', 'Les Années Lumière', 'Old']);
  const random = mergeParts([film('A'), film('B'), film('C')], [part1, part2], 'random', 'asc', true);
  assert.equal(random.length, 5);
  assert.deepEqual(names(mergeParts([], [part1], 'title', 'asc', true)), ['Les Années Lumière'], 'no film: the parts alone');
});

test('a word search: the saga\'s series and parts with the films; the parts of a series found, asked', () => {
  const series = item({ Id: SERIES, Type: 'Series', Name: 'La Révolution Française' });
  const other = item({ Id: 'show', Type: 'Series', Name: 'Shogun' });
  let r = sagaSearch({ Movie: [film('Danton')], Series: [series, other], Episode: [] }, sagas);
  assert.deepEqual([r.found.Series.map((i) => i.Name), r.parts, r.missing], [['Shogun'], [], [P1, P2]]);
  r = sagaSearch({ Movie: [], Series: [], Episode: [part2, item({ Id: 'e', Type: 'Episode', SeriesId: 'show' })] }, sagas);
  assert.deepEqual([r.found.Episode.map((i) => i.Id), r.parts.map((i) => i.Id), r.missing], [['e'], [P2], []]);
  assert.deepEqual(partsInOrder([part2, part1], sagas).map((i) => i.Id), [P1, P2]);
});

test('« Ajouts récents »: the saga out of every row, its parts among the films\' newest', () => {
  const series = item({ Id: SERIES, Type: 'Series' });
  const newest = [film('New', { DateCreated: '2026-10-22T00:00:00Z' }), film('Old', { DateCreated: '2026-01-01T00:00:00Z' })];
  assert.deepEqual(latestWithSagas([series, item({ Id: 'show', Type: 'Series' })], 'shows', [part1, part2], sagas, 16).map((i) => i.Id), ['show']);
  assert.deepEqual(latestWithSagas(newest, FILMS, [part1, part2], sagas, 3).map((i) => i.Name), ['New', 'Les Années Terribles', 'Les Années Lumière']);
});

test('requests, my media, history: « Partie 2 », not an episode', () => {
  setSagasForTest(sagas);
  try {
    assert.equal(rowTitle({ title: 'La Révolution française', year: '1989', season: 1, episode: 2, tmdbId: 292496 }), 'La Révolution française (1989) · Partie 2');
    assert.equal(requestTitle({ Title: 'La Révolution française', ReleaseDate: '1989-10-25', Season: 1, Episode: 2, TmdbId: 292496 }), 'La Révolution française (1989) · Partie 2');
    assert.equal(historyEntryLabel({ Title: 'Les Années Terribles', SeriesName: 'La Révolution Française', Season: 1, Episode: 2, ItemId: P2 }),
      'La Révolution Française · Partie 2 · Les Années Terribles');
    assert.equal(requestTitle({ Title: 'Dune', ReleaseDate: '2021-01-01', Season: 1, Episode: 2, TmdbId: 1 }), 'Dune (2021) · S1E2');
  } finally {
    setSagasForTest(NO_SAGAS);
  }
});
