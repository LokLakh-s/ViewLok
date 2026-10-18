// Exploring JellyCrowd's catalogue further: Découvrir's filters (address ⇄ filters ⇄ the
// query sent to Catalog/Discover), the streaming platforms, a season-filtered feed's pages,
// the TMDB / IMDb and community links, and the paths of the new endpoints, against
// Api/CatalogController.cs and Web/catalog.js of plugin 1.4.3.0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { setLang } from '@/i18n';
import { jellycrowdApi } from '@/lib/jellycrowd/api';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import {
  MIN_YEAR, SEASON_FEED_EMPTY_PAGES, activeChips, clearChip, clearedFilters, defaultFilters, displayName, filterParams, filteredDiscoverQuery, forOtherType,
  formatRuntimeBound, formatSeasonBound, hasActiveFilters, pageOutcome, panelFilters, parseFilters, seasonRangeActive, toggleGenre,
  type DiscoverFilters,
} from '@/lib/jellycrowd/discoverFilters';
import { logoUrl, profileUrl } from '@/lib/jellycrowd/images';
import { communityLinks, externalUrl, imdbTitleUrl, tmdbTitleUrl } from '@/lib/jellycrowd/links';
import type { ContentLocale } from '@/lib/jellycrowd/locale';
import { PLATFORM_LIST_MAX, platformList, platformRows, providerName, providerRowQuery, providersQuery } from '@/lib/jellycrowd/providers';
import { discoverHref, filmographyHref } from '@/lib/jellycrowd/routes';
import { catalogSearchHref } from '@/lib/search/address';
import type { WatchProvider } from '@/lib/jellycrowd/types';
import { chipLabel } from '@/ui/jellycrowd/filters/labels';

setLang('fr');

const YEAR = 2026;
const FR: ContentLocale = { language: 'fr-FR', region: 'FR' };
const D = defaultFilters(YEAR);
const with_ = (o: Partial<DiscoverFilters>): DiscoverFilters => ({ ...D, ...o });
const provider = (Id: number, Name: string, DisplayPriority: number, LogoPath?: string): WatchProvider => ({ Id, Name, DisplayPriority, ...(LogoPath ? { LogoPath } : {}) });

// ---- the address

test('filters: the defaults are JellyCrowd\'s (1900 to this year, 0 to 10, 1 to 20+, popularity)', () => {
  assert.deepEqual(D, {
    genres: [], sort: 'popularity', minYear: 1900, maxYear: 2026, minRating: 0, maxRating: 10, minSeasons: 1, maxSeasons: 20,
    language: '', country: '', provider: 0, person: 0, personName: '', hide: [], minRuntime: 0, maxRuntime: 240, airing: [],
  });
  assert.deepEqual(parseFilters({}, YEAR), D);
});

test('filters: read from the address, ranges kept in bounds and in order, the rest checked', () => {
  const f = parseFilters({
    sort: 'rating', minYear: '2010', maxYear: '1990', minRating: '6.3', maxRating: '12', minSeasons: '0', maxSeasons: '3',
    lang: 'JA', country: 'kr', provider: '8', person: '31', name: '  Tom Hanks ', genre: '18, 35,x,18,-4',
    hide: 'mine,bogus,library,mine', minRuntime: '130', maxRuntime: '50', airing: 'ended, continuing,x',
  }, YEAR);
  assert.deepEqual(f, {
    genres: [18, 35], sort: 'rating', minYear: 1990, maxYear: 2010, minRating: 6.5, maxRating: 10, minSeasons: 1, maxSeasons: 3,
    language: 'ja', country: 'KR', provider: 8, person: 31, personName: 'Tom Hanks',
    // ViewLok's own: known values in their own order; the runtime by quarters of an hour, in order.
    hide: ['library', 'mine'], minRuntime: 45, maxRuntime: 135, airing: ['continuing', 'ended'],
  });
  // TMDB's merged series genres (an address from before 20/10/2026): both halves.
  assert.deepEqual(parseFilters({ genre: '10765,18,14,10759' }, YEAR).genres, [878, 14, 18, 28, 12]);
  // Malformed: the default.
  assert.deepEqual(parseFilters({
    sort: 'name', minYear: 'x', maxYear: '3000', lang: 'fra', country: '1', provider: '-2', person: '1.5', name: 'X', hide: 'all', minRuntime: 'x', airing: 'soon',
  }, YEAR), D);
  assert.deepEqual([parseFilters({ minRuntime: '-30', maxRuntime: '999' }, YEAR).minRuntime, parseFilters({ maxRuntime: '999' }, YEAR).maxRuntime], [0, 240]);
  // A name without a person means nothing.
  assert.equal(parseFilters({ name: 'Tom' }, YEAR).personName, '');
  // expo-router may hand a repeated key as a list: the first.
  assert.equal(parseFilters({ sort: ['release', 'rating'] }, YEAR).sort, 'release');
});

test('filters: only what differs from the defaults goes in the address, and comes back the same', () => {
  const none = filterParams(D, YEAR);
  assert.ok(Object.values(none).every((v) => v === undefined));
  const f = with_({
    genres: [18, 35], sort: 'release', minYear: 1990, maxRating: 8.5, maxSeasons: 4, language: 'fr', country: 'FR', provider: 337, person: 2, personName: 'Anna',
    hide: ['library'], maxRuntime: 120, airing: ['ended'],
  });
  const params = filterParams(f, YEAR);
  assert.deepEqual(params, {
    genre: '18,35', sort: 'release', minYear: '1990', maxYear: undefined, minRating: undefined, maxRating: '8.5', minSeasons: undefined, maxSeasons: '4',
    lang: 'fr', country: 'FR', provider: '337', person: '2', name: 'Anna', hide: 'library', minRuntime: undefined, maxRuntime: '120', airing: 'ended',
  });
  const back = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)) as Record<string, string>;
  assert.deepEqual(parseFilters(back, YEAR), f);
});

// ---- the query sent (catalog.js, pagePath)

test('Discover: no filter, the same query as before (type, language, region, popularity, page)', () => {
  assert.deepEqual(filteredDiscoverQuery({ mediaType: 'movie', page: 1, locale: FR, filters: D, year: YEAR }),
    { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1 });
  assert.equal(filteredDiscoverQuery({ mediaType: 'tv', page: 2, locale: FR, filters: with_({ genres: [18] }), year: YEAR }).genres, '18');
  // Several genres at once, as catalog.js sends them (pagePath: genres=a,b; A-41).
  assert.equal(filteredDiscoverQuery({ mediaType: 'tv', page: 1, locale: FR, filters: with_({ genres: [18, 9648] }), year: YEAR }).genres, '18,9648');
});

test('Discover: each filter as JellyCrowd sends it, a bound only when it narrows', () => {
  const f = with_({ genres: [16], sort: 'rating', minYear: 1990, maxYear: 2010, minRating: 6.5, maxRating: 9, minSeasons: 2, maxSeasons: 5, language: 'ja', country: 'JP', provider: 8 });
  assert.deepEqual(filteredDiscoverQuery({ mediaType: 'tv', page: 3, locale: FR, filters: f, year: YEAR }), {
    mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'rating', page: 3, genres: '16',
    minYear: 1990, maxYear: 2010, minRating: 6.5, maxRating: 9, watchProviders: '8', watchRegion: 'FR',
    originalLanguage: 'ja', originCountry: 'JP', minSeasons: 2, maxSeasons: 5,
  });
  // "20+" is no upper bound; a minimum of 1 is no lower bound.
  const q = filteredDiscoverQuery({ mediaType: 'tv', page: 1, locale: FR, filters: with_({ minSeasons: 3 }), year: YEAR });
  assert.equal(q.minSeasons, 3);
  assert.equal('maxSeasons' in q, false);
  // The current year is no upper bound: a title out later this year still shows.
  assert.equal('maxYear' in filteredDiscoverQuery({ mediaType: 'movie', page: 1, locale: FR, filters: with_({ minYear: 2000 }), year: YEAR }), false);
});

test('Discover: seasons are for series; a filmography is films, whatever the tab', () => {
  const films = filteredDiscoverQuery({ mediaType: 'movie', page: 1, locale: FR, filters: with_({ minSeasons: 2 }), year: YEAR });
  assert.equal('minSeasons' in films, false);
  const person = with_({ person: 31, personName: 'Tom Hanks', minSeasons: 2 });
  const q = filteredDiscoverQuery({ mediaType: 'tv', page: 1, locale: FR, filters: person, year: YEAR });
  assert.equal(q.mediaType, 'movie');
  assert.equal(q.withPeople, 31);
  assert.equal('minSeasons' in q, false);
  assert.equal(seasonRangeActive('tv', person), false);
  assert.equal(seasonRangeActive('tv', with_({ maxSeasons: 19 })), true);
  assert.equal(seasonRangeActive('movie', with_({ maxSeasons: 19 })), false);
});

test('Discover, ViewLok only: a film\'s length on films, a series\' status on series, never "Masquer" (the app does it)', () => {
  const f = with_({ minRuntime: 60, maxRuntime: 240, airing: ['continuing', 'ended'], hide: ['library', 'mine'] });
  const films = filteredDiscoverQuery({ mediaType: 'movie', page: 1, locale: FR, filters: f, year: YEAR });
  assert.deepEqual(films, { mediaType: 'movie', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, minRuntime: 60 }, '"4 h+" is no upper bound');
  const series = filteredDiscoverQuery({ mediaType: 'tv', page: 1, locale: FR, filters: f, year: YEAR });
  assert.deepEqual(series, { mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, seriesStatus: 'continuing,ended' });
  // A filmography is films: its length counts, not a status.
  assert.equal(filteredDiscoverQuery({ mediaType: 'tv', page: 1, locale: FR, filters: { ...f, person: 3 }, year: YEAR }).minRuntime, 60);
  assert.equal(formatRuntimeBound(90), '1 h 30');
  assert.equal(formatRuntimeBound(45), '45 min');
  assert.equal(formatRuntimeBound(120), '2 h');
  assert.equal(formatRuntimeBound(240), '4 h+');
});

// ---- chips, the button's count, the type's switch

test('chips: JellyCrowd\'s order, each removable alone; the button counts the panel\'s', () => {
  const f = with_({ person: 7, personName: 'Agnès Varda', provider: 8, sort: 'release', minYear: 1950, minRating: 7, maxSeasons: 3, language: 'fr', country: 'FR' });
  // The sort is no filter (its own button shows it): no chip, not counted (asked 15/10/2026).
  assert.deepEqual(activeChips('movie', f, YEAR), ['person', 'years', 'rating', 'provider', 'language', 'country']);
  // ViewLok's own where they belong: "Masquer" after the genres, the length after the rating, the status after the seasons.
  const own = with_({ genres: [18], hide: ['mine'], maxRuntime: 120, maxSeasons: 3, airing: ['ended', 'upcoming'] });
  assert.deepEqual(activeChips('movie', own, YEAR), ['genre:18', 'hide:mine', 'runtime']);
  assert.deepEqual(activeChips('tv', own, YEAR), ['genre:18', 'hide:mine', 'seasons', 'airing:ended', 'airing:upcoming']);
  assert.deepEqual(panelFilters('tv', own, YEAR), ['hide', 'seasons', 'airing']);
  assert.deepEqual(clearChip(own, 'airing:ended', YEAR).airing, ['upcoming']);
  assert.deepEqual(clearChip(own, 'hide:mine', YEAR).hide, []);
  assert.deepEqual(clearChip(own, 'runtime', YEAR), { ...own, maxRuntime: 240 });
  // "Tout effacer" keeps the sort.
  assert.deepEqual(clearedFilters(f, YEAR), with_({ sort: 'release' }));
  // A chip per genre, after the person (renderActiveFilters; A-52); each removes its own.
  const g = with_({ genres: [18, 35], person: 7, personName: 'A' });
  assert.deepEqual(activeChips('movie', g, YEAR), ['person', 'genre:18', 'genre:35']);
  assert.deepEqual(clearChip(g, 'genre:18', YEAR).genres, [35]);
  assert.deepEqual(activeChips('tv', with_({ maxSeasons: 3 }), YEAR), ['seasons']);
  assert.deepEqual(panelFilters('movie', f, YEAR), ['years', 'rating', 'language', 'country']);
  assert.deepEqual(clearChip(f, 'years', YEAR), { ...f, minYear: 1900, maxYear: 2026 });
  assert.deepEqual(clearChip(f, 'person', YEAR), { ...f, person: 0, personName: '' });
  assert.deepEqual(clearChip(f, 'provider', YEAR), { ...f, provider: 0 });
  assert.deepEqual(clearChip(with_({ maxSeasons: 3 }), 'seasons', YEAR), D);
  assert.equal(hasActiveFilters('movie', D, YEAR), false);
  assert.equal(hasActiveFilters('movie', with_({ provider: 8 }), YEAR), true);
  assert.equal(hasActiveFilters('movie', with_({ person: 3 }), YEAR), true);
  // A genre counts as a filter (catalog.js, hasActiveFilters; A-27), not on the panel's button.
  assert.equal(hasActiveFilters('movie', with_({ genres: [18] }), YEAR), true);
  assert.deepEqual(panelFilters('movie', with_({ genres: [18] }), YEAR), []);
  assert.deepEqual(toggleGenre(toggleGenre(D, 18), 35).genres, [18, 35]);
  assert.deepEqual(toggleGenre(with_({ genres: [18, 35] }), 18).genres, [35]);
  // A season range left from the series tab does not count on films.
  assert.equal(hasActiveFilters('movie', with_({ maxSeasons: 3 }), YEAR), false);
});

test('chips: what they say, in French and in English', () => {
  const f = with_({ person: 7, personName: 'Agnès Varda', sort: 'release', minYear: 1950, maxYear: 1970, minRating: 6.5, maxSeasons: 20, minSeasons: 2, language: 'ja', country: 'KR' });
  assert.equal(chipLabel('person', f, null), 'Agnès Varda');
  assert.equal(chipLabel('provider', f, 'Netflix'), 'Netflix');
  assert.equal(chipLabel('provider', f, null), 'Plateforme');
  assert.equal(chipLabel('runtime', with_({ minRuntime: 90, maxRuntime: 240 }), null), 'Durée : 1 h 30 et plus');
  assert.equal(chipLabel('runtime', with_({ maxRuntime: 180 }), null), 'Durée : 3 h au plus');
  assert.equal(chipLabel('runtime', with_({ minRuntime: 90, maxRuntime: 120 }), null), 'Durée 1 h 30 – 2 h');
  assert.equal(chipLabel('hide:library', f, null), `Sans ce qui est sur ${brand.name}`);
  assert.equal(chipLabel('hide:mine', f, null), 'Sans mes demandes');
  assert.equal(chipLabel('airing:continuing', f, null), 'En cours de diffusion');
  assert.equal(chipLabel('years', f, null), '1950 – 1970');
  assert.equal(chipLabel('rating', f, null), 'Note 6,5 – 10');
  assert.equal(chipLabel('seasons', f, null), 'Saisons 2 – 20+');
  assert.equal(chipLabel('language', f, null), 'Langue : Japonais');
  assert.equal(chipLabel('country', f, null), 'Pays : Corée du Sud');
  assert.equal(chipLabel('genre:18', f, null, (id) => (id === 18 ? 'Drame' : null)), 'Drame');
  assert.equal(chipLabel('genre:99', f, null), '#99');
  setLang('en');
  try {
    assert.equal(chipLabel('rating', f, null), 'Rating 6.5 – 10');
    assert.equal(chipLabel('language', f, null), 'Language: Japanese');
    assert.equal(chipLabel('hide:mine', f, null), 'Without my requests');
    assert.equal(chipLabel('airing:ended', f, null), 'Ended');
  } finally {
    setLang('fr');
  }
});

test('another type: the genres, the person, the platform, the seasons, the length and the status go, the rest stays', () => {
  const f = with_({
    genres: [18], person: 7, personName: 'A', provider: 8, minSeasons: 2, maxSeasons: 4, minYear: 1990, language: 'fr', sort: 'rating',
    hide: ['library'], minRuntime: 30, airing: ['ended'],
  });
  assert.deepEqual(forOtherType(f, YEAR), with_({ minYear: 1990, language: 'fr', sort: 'rating', hide: ['library'] }));
});

// ---- a season-filtered feed (catalog.js, appendGridBlock; catalog.lib.js, feedEndsOnEmptyPage)

test('pages: a short page ends a feed, but a sparse one goes on until six empty pages in a row', () => {
  assert.deepEqual(pageOutcome(20, 0, false), { done: false, emptyStreak: 0, skipAhead: false });
  assert.deepEqual(pageOutcome(7, 0, false), { done: true, emptyStreak: 0, skipAhead: false });
  assert.deepEqual(pageOutcome(0, 0, false), { done: true, emptyStreak: 0, skipAhead: false });
  assert.deepEqual(pageOutcome(3, 4, true), { done: false, emptyStreak: 0, skipAhead: false });
  assert.deepEqual(pageOutcome(0, 0, true), { done: false, emptyStreak: 1, skipAhead: true });
  let streak = 0;
  let out = pageOutcome(0, streak, true);
  while (out.skipAhead) { streak = out.emptyStreak; out = pageOutcome(0, streak, true); }
  assert.deepEqual(out, { done: true, emptyStreak: SEASON_FEED_EMPTY_PAGES, skipAhead: false });
});

test('labels: "20+" at the top of the seasons, names from Intl, the code otherwise', () => {
  assert.equal(formatSeasonBound(20), '20+');
  assert.equal(formatSeasonBound(4), '4');
  assert.equal(displayName('de', 'language', 'fr-FR'), 'Allemand');
  assert.equal(displayName('GB', 'region', 'en-US'), 'United Kingdom');
  assert.equal(displayName('zz', 'language', 'fr-FR'), 'zz');
  assert.equal(MIN_YEAR, 1900);
});

// ---- platforms (Api/CatalogController.cs, Providers; catalog.js, loadProviders and buildRowQueue)

test('platforms: each once, named, by display priority, fifteen at most; four rows', () => {
  const list = platformList([
    provider(337, 'Disney Plus', 3, '/disney.jpg'), provider(8, 'Netflix', 0, '/netflix.jpg'), provider(119, 'Amazon Prime Video', 1),
    provider(8, 'Netflix (doublon)', 9), provider(0, 'Sans id', 0), provider(5, '  ', 0), provider(350, 'Apple TV+', 3),
  ]);
  assert.deepEqual(list.map((p) => p.Id), [8, 119, 337, 350]);
  assert.deepEqual(platformRows(list).map((p) => p.Name), ['Netflix', 'Amazon Prime Video', 'Disney Plus', 'Apple TV+']);
  const many = platformList(Array.from({ length: 30 }, (_, i) => provider(i + 1, `P${i + 1}`, i)));
  assert.equal(many.length, PLATFORM_LIST_MAX);
  assert.equal(platformRows(many).length, 4);
  assert.deepEqual(platformList(null), []);
  assert.equal(providerName(list, 119), 'Amazon Prime Video');
  assert.equal(providerName(list, 1899), null);
});

test('platforms: the queries, in the reader\'s region', () => {
  assert.deepEqual(providersQuery(FR), { region: 'FR', language: 'fr-FR' });
  assert.deepEqual(providerRowQuery('tv', 8, FR), {
    mediaType: 'tv', language: 'fr-FR', region: 'FR', sortBy: 'popularity', page: 1, watchProviders: '8', watchRegion: 'FR',
  });
});

// ---- links

test('links: TMDB and IMDb pages, only for well-formed ids', () => {
  assert.equal(tmdbTitleUrl('movie', 603), 'https://www.themoviedb.org/movie/603');
  assert.equal(tmdbTitleUrl('tv', 95396), 'https://www.themoviedb.org/tv/95396');
  assert.equal(tmdbTitleUrl('person', 1), null);
  assert.equal(tmdbTitleUrl('movie', 0), null);
  assert.equal(imdbTitleUrl('tt0133093'), 'https://www.imdb.com/title/tt0133093');
  assert.equal(imdbTitleUrl(' tt0133093 '), 'https://www.imdb.com/title/tt0133093');
  assert.equal(imdbTitleUrl('nm0000158'), null);
  assert.equal(imdbTitleUrl(undefined), null);
});

test('community links: shown only when set, and only http(s)', () => {
  assert.deepEqual(communityLinks({ DiscordInviteUrl: 'https://discord.gg/abc', SupportLinkUrl: '' }), { discord: 'https://discord.gg/abc', support: null });
  assert.deepEqual(communityLinks({ DiscordInviteUrl: '  ', SupportLinkUrl: 'https://ko-fi.com/lokview ' }), { discord: null, support: 'https://ko-fi.com/lokview' });
  assert.deepEqual(communityLinks(null), { discord: null, support: null });
  assert.equal(externalUrl('javascript:alert(1)'), null);
  assert.equal(externalUrl('discord.gg/abc'), null);
  assert.equal(externalUrl('http://example.org/x?y=1'), 'http://example.org/x?y=1');
});

test('routes and pictures: a filmography\'s address, logos and photos from TMDB', () => {
  // The filmography is Recherche's catalogue mode now (Découvrir keeps its rows only).
  assert.equal(filmographyHref(31, 'Tom Hanks'), '/search?mode=catalog&person=31&name=Tom+Hanks');
  assert.equal(catalogSearchHref({ type: 'tv', genre: 18 }), '/search?mode=catalog&type=tv&genre=18');
  assert.equal(catalogSearchHref({ name: 'x' }), '/search?mode=catalog');
  assert.equal(discoverHref(), '/discover');
  assert.equal(logoUrl('/n.jpg', 72), 'https://image.tmdb.org/t/p/w92/n.jpg');
  assert.equal(logoUrl(undefined, 72), null);
  assert.equal(profileUrl('/p.jpg', 80), 'https://image.tmdb.org/t/p/w185/p.jpg');
  assert.equal(profileUrl('/p.jpg', 400), 'https://image.tmdb.org/t/p/w185/p.jpg');
});

// ---- the endpoints

test('endpoints: Providers, a platform\'s row, the filtered Discover', async () => {
  const urls: string[] = [];
  const c = createJellyCrowdClient({
    baseUrl: 'https://jellyfin.example', authorization: () => 'h',
    fetchFn: (async (input: RequestInfo | URL) => { urls.push(String(input)); return new Response('[]', { status: 200 }); }) as typeof fetch,
  });
  await jellycrowdApi.providers(c, 'tv', FR);
  await jellycrowdApi.providerRow(c, 'movie', 8, FR);
  await jellycrowdApi.filteredDiscover(c, { mediaType: 'tv', page: 1, locale: FR, filters: with_({ minRating: 7, maxSeasons: 2 }), year: YEAR });
  assert.deepEqual(urls, [
    'https://jellyfin.example/JellyCrowd/Catalog/Providers/tv?region=FR&language=fr-FR',
    'https://jellyfin.example/JellyCrowd/Catalog/Discover?mediaType=movie&language=fr-FR&region=FR&sortBy=popularity&page=1&watchProviders=8&watchRegion=FR',
    'https://jellyfin.example/JellyCrowd/Catalog/Discover?mediaType=tv&language=fr-FR&region=FR&sortBy=popularity&page=1&minRating=7&maxSeasons=2',
  ]);
});

