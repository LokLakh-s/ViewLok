// Recherche: the library's filters (address ⇄ filters ⇄ GET /Items of Jellyfin 12.1, checked
// against Jellyfin.Api/Controllers/ItemsController.cs and FilterController.cs of tag v12.1),
// the chips, the sort, the mode switch and the old Découvrir addresses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { buildUrl } from '@/lib/jellyfin/urls';
import { filtersApi } from '@/lib/jellyfin/filters';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import {
  catalogSearchHref, filmographyHref, legacyDiscoverHref, librarySearchHref, parseMode, personTitlesHref, switchModeParams,
} from '@/lib/search/address';
import {
  LIBRARY_MIN_YEAR, clearLibraryChip, clearLibraryFilters, defaultLibraryFilters, filterValuesQuery, forLibraryType, hasLibraryFilters, libraryChips,
  libraryFilterParams, libraryItemsQuery, nextSort, parseLibraryFilters, sortQuery, studiosQuery, toggle, yearsOf, type LibraryFilters,
} from '@/lib/search/libraryFilters';
import { searchQueries } from '@/lib/search/queryPieces';
import { languageLabel, libraryChipLabel } from '@/ui/search/libraryLabels';

setLang('fr');

const YEAR = 2026;
const D = defaultLibraryFilters(YEAR);
const with_ = (o: Partial<LibraryFilters>): LibraryFilters => ({ ...D, ...o });
/** The query string Jellyfin receives, as a plain object. */
const sent = (f: LibraryFilters, startIndex = 0) =>
  Object.fromEntries(new URL(buildUrl('https://tv.example', '/Items', libraryItemsQuery(f, { startIndex, limit: 60, year: YEAR }))).searchParams);

// ---- the address

test('library filters: the defaults (everything, by title) and an empty address', () => {
  assert.deepEqual(D, {
    type: 'all', library: '', played: 'any', favorite: false, resumable: false, genres: [], minYear: 1900, maxYear: 2026, ratings: [], minRating: 0,
    audio: [], subtitles: [], studios: [], tags: [], person: '', personName: '', seriesStatus: [], quality: 'any', features: [], sort: 'title', order: 'asc',
  });
  assert.deepEqual(parseLibraryFilters({}, YEAR), D);
  assert.deepEqual(libraryFilterParams(D, YEAR), Object.fromEntries(Object.keys(libraryFilterParams(D, YEAR)).map((k) => [k, undefined])));
});

test('library filters: read from the address, each value checked, lists without blanks or repeats', () => {
  const f = parseLibraryFilters({
    type: 'series', library: 'f137a2dd21bbc1b99aa5c0f6bf02a805', status: 'unplayed', favorite: '1', resume: '1',
    genres: 'Drame| Thriller ||Drame', minYear: '2010', maxYear: '1990', age: 'FR-12|TV-MA', minRating: '7.3',
    audio: 'fre|eng', subs: 'fre', studios: 'a1b2|c3d4', tags: 'Noël', seriesStatus: 'Ended|Nope', quality: '4k', has: 'trailer|extras|bogus',
    sort: 'added', order: 'asc', pid: '9c4f0e6a2b7d4c1e8f3a5b6c7d8e9f01', pname: '  Agnès Varda ',
  }, YEAR);
  assert.deepEqual(f, {
    type: 'series', library: 'f137a2dd21bbc1b99aa5c0f6bf02a805', played: 'unplayed', favorite: true, resumable: true, genres: ['Drame', 'Thriller'],
    minYear: 1990, maxYear: 2010, ratings: ['FR-12', 'TV-MA'], minRating: 7.5, audio: ['fre', 'eng'], subtitles: ['fre'], studios: ['a1b2', 'c3d4'],
    tags: ['Noël'], person: '9c4f0e6a2b7d4c1e8f3a5b6c7d8e9f01', personName: 'Agnès Varda', seriesStatus: ['Ended'], quality: '4k', features: ['trailer', 'extras'],
    sort: 'added', order: 'asc',
  });
  // Malformed: the default (a name without a person means nothing).
  assert.deepEqual(parseLibraryFilters({
    type: 'tv', library: '../x', status: 'seen', favorite: 'yes', minYear: 'x', maxYear: '3000', minRating: '-1', audio: 'fr e', studios: 'a b',
    quality: '8k', sort: 'name', order: 'up', pid: 'a/b', pname: 'X',
  }, YEAR), D);
  // A sort's own direction when none is given; a list key handed twice: the first.
  assert.equal(parseLibraryFilters({ sort: 'rating' }, YEAR).order, 'desc');
  assert.deepEqual(parseLibraryFilters({ genres: ['Action', 'Drame'] }, YEAR).genres, ['Action']);
});

test('library filters: only what differs goes in the address, and comes back the same', () => {
  const f = with_({
    type: 'series', library: 'lib-series', played: 'played', favorite: true, genres: ['Drame', 'Science-Fiction & Fantastique'], minYear: 2000,
    ratings: ['12'], minRating: 8, audio: ['fre'], subtitles: ['eng', 'fre'], studios: ['s1'], tags: ['culte'], seriesStatus: ['Continuing'],
    quality: 'hd', features: ['subtitles'], sort: 'released', order: 'asc', person: 'p1', personName: 'Pierre Niney',
  });
  const params = libraryFilterParams(f, YEAR);
  assert.deepEqual(params, {
    type: 'series', library: 'lib-series', status: 'played', favorite: '1', resume: undefined, genres: 'Drame|Science-Fiction & Fantastique',
    minYear: '2000', maxYear: undefined, age: '12', minRating: '8', audio: 'fre', subs: 'eng|fre', studios: 's1', tags: 'culte',
    pid: 'p1', pname: 'Pierre Niney', seriesStatus: 'Continuing', quality: 'hd', has: 'subtitles', sort: 'released', order: 'asc',
  });
  assert.deepEqual(parseLibraryFilters(params, YEAR), f);
  // A sort in its own direction: no `order`; random has none.
  assert.equal(libraryFilterParams(with_({ sort: 'released', order: 'desc' }), YEAR).order, undefined);
  assert.equal(libraryFilterParams(with_({ sort: 'random', order: 'desc' }), YEAR).order, undefined);
  // The airing status belongs to series: films or everything, it is not kept.
  assert.equal(libraryFilterParams(with_({ seriesStatus: ['Ended'] }), YEAR).seriesStatus, undefined);
});

// ---- the query sent to Jellyfin (ItemsController.GetItems)

test('library query: the defaults, films and series, a page with its total', () => {
  assert.deepEqual(sent(D), {
    includeItemTypes: 'Movie,Series', recursive: 'true', collapseBoxSetItems: 'false', sortBy: 'SortName', sortOrder: 'Ascending',
    startIndex: '0', limit: '60', fields: 'PrimaryImageAspectRatio', enableImageTypes: 'Primary', imageTypeLimit: '1', enableUserData: 'true',
    enableTotalRecordCount: 'true',
  });
  assert.equal(sent(with_({ type: 'movie' }), 60).includeItemTypes, 'Movie');
  assert.equal(sent(with_({ type: 'movie' }), 60).startIndex, '60');
  assert.equal(sent(with_({ type: 'series' })).includeItemTypes, 'Series');
});

test('library query: each filter by its parameter, lists pipe- or comma-delimited as the server binds them', () => {
  const q = sent(with_({
    type: 'series', library: 'lib-series', played: 'unplayed', favorite: true, resumable: true, genres: ['Drame', 'Action & Adventure'],
    minYear: 2019, maxYear: 2022, ratings: ['TV-MA', '16'], minRating: 7, audio: ['fre', 'eng'], subtitles: ['fre'], studios: ['s1', 's2'],
    tags: ['culte', 'noël'], seriesStatus: ['Continuing', 'Ended'], features: ['trailer', 'extras', 'subtitles', 'themeSong', 'themeVideo'],
    person: 'p1', personName: 'Pierre Niney',
  }));
  // A person's titles, whatever their part (BaseItemRepository.TranslateQuery, PersonIds).
  assert.equal(q.personIds, 'p1');
  assert.equal(q.parentId, 'lib-series');
  // InternalItemsQuery.ApplyFilters: one of IsPlayed / IsUnplayed, then the member's own.
  assert.equal(q.filters, 'IsUnplayed,IsFavorite,IsResumable');
  assert.equal(q.genres, 'Drame|Action & Adventure');
  assert.equal(q.years, '2019,2020,2021,2022');
  assert.equal(q.officialRatings, 'TV-MA|16');
  assert.equal(q.minCommunityRating, '7');
  assert.equal(q.audioLanguages, 'fre,eng');
  assert.equal(q.subtitleLanguages, 'fre');
  assert.equal(q.studioIds, 's1,s2');
  assert.equal(q.tags, 'culte|noël');
  assert.equal(q.seriesStatus, 'Continuing,Ended');
  assert.deepEqual([q.hasTrailer, q.hasSpecialFeature, q.hasSubtitles, q.hasThemeSong, q.hasThemeVideo], ['true', 'true', 'true', 'true', 'true']);
  // The airing status only with series.
  assert.equal(sent(with_({ seriesStatus: ['Ended'] })).seriesStatus, undefined);
  assert.equal(sent(with_({ played: 'played' })).filters, 'IsPlayed');
});

test('library query: the resolution buckets (isHd=false SD, isHd=true HD below 4K, is4K 4K)', () => {
  assert.equal(sent(with_({ quality: 'sd' })).isHd, 'false');
  assert.equal(sent(with_({ quality: 'hd' })).isHd, 'true');
  assert.deepEqual([sent(with_({ quality: '4k' })).is4K, sent(with_({ quality: '4k' })).isHd], ['true', undefined]);
  assert.equal(sent(D).isHd, undefined);
});

test('library query: years only when they narrow, every year between the bounds', () => {
  assert.deepEqual(yearsOf(with_({ minYear: LIBRARY_MIN_YEAR, maxYear: YEAR }), YEAR), []);
  assert.deepEqual(yearsOf(with_({ maxYear: 1903 }), YEAR), [1900, 1901, 1902, 1903]);
  assert.equal(yearsOf(with_({ minYear: 2024 }), YEAR).join(','), '2024,2025,2026');
  assert.equal(sent(D).years, undefined);
});

test('library sort: each order\'s fields, ties by title; the same again reverses it; random has no direction', () => {
  assert.deepEqual(sortQuery('title', 'asc'), { sortBy: ['SortName'], sortOrder: ['Ascending'] });
  assert.deepEqual(sortQuery('title', 'desc'), { sortBy: ['SortName'], sortOrder: ['Descending'] });
  assert.deepEqual(sortQuery('added', 'desc'), { sortBy: ['DateCreated', 'SortName'], sortOrder: ['Descending', 'Ascending'] });
  assert.deepEqual(sortQuery('released', 'desc'), { sortBy: ['PremiereDate', 'ProductionYear', 'SortName'], sortOrder: ['Descending', 'Descending', 'Ascending'] });
  assert.deepEqual(sortQuery('rating', 'desc'), { sortBy: ['CommunityRating', 'SortName'], sortOrder: ['Descending', 'Ascending'] });
  assert.deepEqual(sortQuery('runtime', 'asc'), { sortBy: ['Runtime', 'SortName'], sortOrder: ['Ascending', 'Ascending'] });
  assert.deepEqual(sortQuery('played', 'desc'), { sortBy: ['DatePlayed', 'SortName'], sortOrder: ['Descending', 'Ascending'] });
  assert.deepEqual(sortQuery('random', 'asc'), { sortBy: ['Random'], sortOrder: ['Ascending'] });
  assert.deepEqual(nextSort({ sort: 'title', order: 'asc' }, 'rating'), { sort: 'rating', order: 'desc' });
  assert.deepEqual(nextSort({ sort: 'rating', order: 'desc' }, 'rating'), { sort: 'rating', order: 'asc' });
  assert.deepEqual(nextSort({ sort: 'random', order: 'asc' }, 'random'), { sort: 'random', order: 'asc' });
  assert.deepEqual([sent(with_({ sort: 'added', order: 'desc' })).sortBy, sent(with_({ sort: 'added', order: 'desc' })).sortOrder],
    ['DateCreated,SortName', 'Descending,Ascending']);
});

test('filter values: the same types and library for /Items/Filters, /Items/Filters2 and /Studios', async () => {
  assert.deepEqual(filterValuesQuery(with_({ type: 'movie', library: 'lib-films' })), { includeItemTypes: ['Movie'], parentId: 'lib-films' });
  assert.deepEqual(filterValuesQuery(D), { includeItemTypes: ['Movie', 'Series'], parentId: undefined });
  assert.deepEqual(studiosQuery(with_({ type: 'series' })), { includeItemTypes: ['Series'], parentId: undefined, enableImages: false, enableTotalRecordCount: false });
  const calls: string[] = [];
  const client: JellyfinClient = {
    baseUrl: 'https://tv.example',
    request: async <T,>(method: string, path: string, o?: { query?: Record<string, unknown> }) => {
      calls.push(`${method} ${buildUrl('', path, o?.query as never)}`);
      return {} as T;
    },
  };
  await filtersApi.legacy(client, filterValuesQuery(D));
  await filtersApi.values(client, filterValuesQuery(with_({ library: 'lib-films' })));
  await filtersApi.studios(client, studiosQuery(D));
  assert.deepEqual(calls, [
    'GET /Items/Filters?includeItemTypes=Movie%2CSeries',
    'GET /Items/Filters2?includeItemTypes=Movie%2CSeries&parentId=lib-films',
    'GET /Studios?includeItemTypes=Movie%2CSeries&enableImages=false&enableTotalRecordCount=false',
  ]);
});

// ---- chips

test('library chips: one per value, in the panel\'s order; each removes its own; "Tout effacer" keeps the type and the sort', () => {
  const f = with_({
    type: 'series', library: 'lib-series', played: 'unplayed', favorite: true, genres: ['Drame', 'Thriller'], minYear: 2000, minRating: 7,
    ratings: ['12'], audio: ['fre'], subtitles: ['eng'], studios: ['s1'], tags: ['culte'], seriesStatus: ['Ended'], quality: '4k', features: ['trailer'],
    sort: 'rating', order: 'desc',
  });
  const chips = libraryChips(f, YEAR);
  assert.deepEqual(chips.map((c) => c.key), [
    'library:lib-series', 'played:unplayed', 'favorite', 'genre:Drame', 'genre:Thriller', 'years', 'minRating:7', 'rating:12', 'audio:fre',
    'subtitles:eng', 'studio:s1', 'tag:culte', 'seriesStatus:Ended', 'quality:4k', 'feature:trailer',
  ]);
  assert.deepEqual(clearLibraryChip(f, chips[3]!, YEAR).genres, ['Thriller']);
  assert.equal(clearLibraryChip(f, chips[5]!, YEAR).minYear, 1900);
  assert.equal(clearLibraryChip(f, chips[1]!, YEAR).played, 'any');
  assert.equal(clearLibraryChip(f, chips[13]!, YEAR).quality, 'any');
  const cleared = clearLibraryFilters(f, YEAR);
  assert.deepEqual(cleared, { ...D, type: 'series', sort: 'rating', order: 'desc' });
  assert.equal(hasLibraryFilters(cleared, YEAR), false);
  // Films: the airing status is no chip (not sent either).
  assert.equal(libraryChips(with_({ seriesStatus: ['Ended'] }), YEAR).length, 0);
  assert.deepEqual(forLibraryType(f, 'movie').seriesStatus, []);
  assert.deepEqual(toggle(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(toggle(['a'], 'b'), ['a', 'b']);
});

test('library chips: what they say, names found for ids and codes', () => {
  const f = with_({ library: 'lib-films', played: 'played', studios: ['s1', 'gone'], audio: ['fre'], subtitles: ['und'], minYear: 1990, maxYear: 2010, minRating: 7.5, features: ['extras'], quality: 'sd' });
  const names = {
    library: (id: string) => (id === 'lib-films' ? 'Films' : null), studio: (id: string) => (id === 's1' ? 'A24' : null), language: (c: string) => languageLabel(c),
    person: () => 'Agnès Varda',
  };
  const labels = libraryChips(f, YEAR).map((c) => libraryChipLabel(c, names, { from: f.minYear, to: f.maxYear }));
  assert.deepEqual(labels, ['Films', 'Vus', '1990 – 2010', 'Note 7,5+', 'Audio : Français', 'Sous-titres : Indéterminée', 'A24', 'Studio', 'Définition : SD', 'Avec bonus']);
  // "J'aime" (no longer "Favoris": the heart's own word), a person.
  const mine = with_({ favorite: true, person: 'p1', personName: 'Agnès Varda' });
  assert.deepEqual(libraryChips(mine, YEAR).map((c) => libraryChipLabel(c, names, { from: 1900, to: YEAR })), ['J’aime', 'Avec Agnès Varda']);
  assert.deepEqual(clearLibraryChip(mine, libraryChips(mine, YEAR)[1]!, YEAR), { ...mine, person: '', personName: '' });
  // A code Intl does not know: the server's name, else the code.
  assert.equal(languageLabel('qaa', 'Original (qaa)'), 'Original (qaa)');
  assert.equal(languageLabel('qaa'), 'qaa');
  assert.equal(languageLabel('eng', 'English (eng)'), 'Anglais');
});

// ---- the page's address: modes, switch, old Découvrir addresses

test('a person\'s titles on ViewLok: the library filtered by them, their name carried for the chip', () => {
  assert.equal(String(personTitlesHref('9c4f', 'Agnès Varda')), '/search?mode=library&pid=9c4f&pname=Agn%C3%A8s+Varda');
  assert.equal(String(personTitlesHref('9c4f', '')), '/search?mode=library&pid=9c4f');
});

test('mode: as the address says; none said, the page\'s default (the catalogue), unless a filter only the library has is there', () => {
  assert.equal(parseMode({}), null);
  assert.equal(parseMode({ q: 'dune', type: 'movie', sort: 'rating', minYear: '2000' }), null, 'keys both modes have');
  assert.equal(parseMode({ mode: 'catalog' }), 'catalog');
  assert.equal(parseMode({ mode: ['catalog', 'x'] }), 'catalog');
  assert.equal(parseMode({ mode: 'library' }), 'library');
  assert.equal(parseMode({ mode: 'nope' }), null);
  // Library addresses from before 19/10/2026 (no mode): still the library.
  assert.equal(parseMode({ pid: '9c4f', pname: 'Agnès Varda' }), 'library');
  assert.equal(parseMode({ status: 'unplayed' }), 'library');
  assert.equal(parseMode({ type: 'series' }), 'library');
  assert.equal(parseMode({ genres: 'Drame' }), 'library');
  assert.equal(parseMode({ mode: 'catalog', status: 'unplayed' }), 'catalog');
  assert.equal(librarySearchHref(), '/search?mode=library');
  assert.equal(librarySearchHref('dune'), '/search?mode=library&q=dune');
});

test('mode switch: the words and the kind of title stay, every filter of the other mode goes', () => {
  const toCatalog = switchModeParams({ q: 'dune', type: 'series', genres: 'Drame', minYear: '2000', sort: 'added', status: 'unplayed' }, 'catalog');
  assert.equal(toCatalog.mode, 'catalog');
  assert.equal(toCatalog.type, 'tv');
  assert.equal('q' in toCatalog, false);
  for (const k of ['genres', 'minYear', 'sort', 'status', 'genre', 'provider', 'person', 'name']) assert.equal(toCatalog[k], undefined, k);
  const back = switchModeParams({ mode: 'catalog', type: 'tv', genre: '18', provider: '8', minRating: '6.5' }, 'library');
  assert.deepEqual(Object.fromEntries(Object.entries(back).filter(([, v]) => v !== undefined)), { mode: 'library', type: 'series' });
  assert.equal(switchModeParams({ type: 'movie' }, 'catalog').type, undefined);
  assert.equal(switchModeParams({ mode: 'catalog' }, 'library').type, undefined);
});

test('catalogue addresses: platforms and filmographies lead to the catalogue mode; old Découvrir addresses too', () => {
  assert.equal(catalogSearchHref(), '/search?mode=catalog');
  assert.equal(catalogSearchHref({ provider: 8 }), '/search?mode=catalog&provider=8');
  assert.equal(catalogSearchHref({ provider: 8, type: 'tv' }), '/search?mode=catalog&type=tv&provider=8');
  assert.equal(filmographyHref(1136406, 'Pierre Niney'), '/search?mode=catalog&person=1136406&name=Pierre+Niney');
  assert.equal(legacyDiscoverHref({}), null);
  assert.equal(legacyDiscoverHref({ unrelated: 'x' }), null);
  assert.equal(legacyDiscoverHref({ q: 'monte' }), '/search?mode=catalog&q=monte');
  assert.equal(legacyDiscoverHref({ person: '1136406', name: 'Pierre Niney' }), '/search?mode=catalog&person=1136406&name=Pierre+Niney');
  assert.equal(legacyDiscoverHref({ type: 'tv', genre: '18', minYear: '1990', lang: 'ja' }), '/search?mode=catalog&type=tv&genre=18&minYear=1990&lang=ja');
});

test('words found nowhere, again in pieces (21/10/2026, as the catalogue in gateway/src/catalog/queries.ts): without the part, then each piece', () => {
  const typed = 'La Révolution française - 2ème partie : Les Années terribles';
  assert.deepEqual(searchQueries(typed), [typed, 'La Révolution française Les Années terribles', 'La Révolution française', 'Les Années terribles']);
  assert.deepEqual(searchQueries('Kill Bill Vol. 2'), ['Kill Bill Vol. 2', 'Kill Bill']);
  assert.deepEqual(searchQueries('Dune: Part Two'), ['Dune: Part Two', 'Dune']);
  assert.deepEqual(searchQueries('Les Misérables, seconde partie'), ['Les Misérables, seconde partie', 'Les Misérables']);
  assert.deepEqual(searchQueries('Le Parrain – IIe partie'), ['Le Parrain – IIe partie', 'Le Parrain']);
  assert.deepEqual(searchQueries('ÉTÉ 85 2e partie'), ['ÉTÉ 85 2e partie', 'ÉTÉ 85']);
  assert.deepEqual(searchQueries('Spider-Man'), ['Spider-Man'], 'a dash without spaces joins a name');
  assert.deepEqual(searchQueries('Partie de campagne'), ['Partie de campagne'], 'a word, not a part');
  assert.deepEqual(searchQueries('Matrix'), ['Matrix']);
  assert.equal(searchQueries('Un - Deux - Trois - Quatre - Cinq').length, 4, 'four searches at most');
});
