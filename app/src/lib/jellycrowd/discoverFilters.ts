// Discover's filters, as JellyCrowd's own catalogue offers them (LokLakh-s/JellyCrowd 1.4.3.0,
// Jellyfin.Plugin.JellyCrowd/Web/catalog.js: `filters`, pagePath, providerRowPath,
// renderActiveFilters, setMediaType, applyPersonFilter; Web/catalog.lib.js:
// discoverMediaType, seasonRangeActive, seasonRangeQuery, feedEndsOnEmptyPage), sent to
// GET Catalog/Discover (Api/CatalogController.cs, Discover; Models/DiscoverQuery.cs).
// Checked again against 1.5.0.0 (docs/inventaire-jellycrowd/A-catalogue-demandes.md).
//
//   genres     several at once, sent as `genres=a,b` (catalog.js, renderGenres and pagePath; A-41)
//   years      1900 to this year (a bound is sent only when it narrows)
//   rating     TMDB average, 0 to 10 by halves
//   seasons    1 to "20+" (series only; the server filters each page after the fact)
//   language   original language (ISO 639-1), country of origin (ISO 3166-1)
//   sort       popularity (default), rating, release date
//   provider   a streaming platform (with the reader's region)
//   person     a person's filmography (films only: TMDB has no person filter for series)
//
// ViewLok's own, beyond JellyCrowd's (asked 15/10/2026):
//   hide       titles already on ViewLok, those the member asked for: left out by the app, page
//              by page (cardState, status.ts), whichever server answers
//   runtime    a film's length, 0 to "4 h+" by quarters of an hour (TMDB's with_runtime)
//   airing     a series still running, ended (or cancelled), not aired yet (TMDB's with_status)
// The sort is no filter: shown by its own button, neither a chip nor in the panel, and kept by
// "Tout effacer", as in the library.
//
// In the address, only what differs from the defaults is kept. Pure, tested in
// test/jellycrowd-explore.test.ts.

import type { Query } from '../jellyfin/urls';
import type { ContentLocale } from './locale';
import type { CatalogMediaType } from './types';

export const MIN_YEAR = 1900;
export const MAX_RATING = 10;
export const RATING_STEP = 0.5;
/** Top of the season range: it reads "20+", no upper bound (catalog.lib.js, SEASONS_RANGE_MAX). */
export const SEASONS_RANGE_MAX = 20;
/** Empty pages in a row a season-filtered feed tolerates before it ends (catalog.lib.js, SEASON_FEED_EMPTY_PAGES). */
export const SEASON_FEED_EMPTY_PAGES = 6;
/** Items per TMDB page (api.ts's TMDB_PAGE_SIZE; not imported from there: api.ts imports this file). */
const PAGE_SIZE = 20;

/** The curated choices of catalog.js (FILTER_LANGUAGES, FILTER_COUNTRIES). */
export const FILTER_LANGUAGES = ['en', 'fr', 'es', 'it', 'de', 'pt', 'ja', 'ko', 'zh', 'hi'] as const;
export const FILTER_COUNTRIES = ['US', 'FR', 'ES', 'IT', 'GB', 'DE', 'JP', 'KR', 'CA', 'IN'] as const;

export type DiscoverSort = 'popularity' | 'rating' | 'release';
export const SORTS: readonly DiscoverSort[] = ['popularity', 'rating', 'release'];

/** What may be left out: the titles on ViewLok, those the member asked for. */
export type HiddenKind = 'library' | 'mine';
export const HIDDEN_KINDS: readonly HiddenKind[] = ['library', 'mine'];

/** A film's length, in minutes: the top of the range reads "4 h+" (no upper bound). */
export const MAX_RUNTIME = 240;
export const RUNTIME_STEP = 15;

/** A series' state on TMDB, as the library's "Diffusion" names them. */
export type AiringStatus = 'continuing' | 'ended' | 'upcoming';
export const AIRING_STATUSES: readonly AiringStatus[] = ['continuing', 'ended', 'upcoming'];

export interface DiscoverFilters {
  /** TMDB genre ids, in the order chosen; [] = every genre. */
  genres: number[];
  sort: DiscoverSort;
  minYear: number;
  maxYear: number;
  minRating: number;
  maxRating: number;
  minSeasons: number;
  maxSeasons: number;
  /** ISO 639-1, lower case; '' = any. */
  language: string;
  /** ISO 3166-1, upper case; '' = any. */
  country: string;
  /** A TMDB watch-provider id; 0 = none. */
  provider: number;
  /** A TMDB person id (their filmography); 0 = none. */
  person: number;
  /** The person's name, for the title and the chip (the API does not give it back). */
  personName: string;
  /** Left out by the app. */
  hide: HiddenKind[];
  /** Films only, minutes: 0 and MAX_RUNTIME = no bound. */
  minRuntime: number;
  maxRuntime: number;
  /** Series only. */
  airing: AiringStatus[];
}

/** The address's keys, one per filter (the genres: `genre=18,35`, a single one as before). */
export const FILTER_PARAMS = [
  'genre', 'sort', 'minYear', 'maxYear', 'minRating', 'maxRating', 'minSeasons', 'maxSeasons', 'lang', 'country', 'provider', 'person', 'name',
  'hide', 'minRuntime', 'maxRuntime', 'airing',
] as const;
export type FilterParam = (typeof FILTER_PARAMS)[number];

/** Genres at once, at most. */
const GENRES_MAX = 12;
/**
 * TMDB's merged series genres ("Sci-Fi & Fantasy", "Action & Adventure") and the films' genres that stand for their
 * halves since 20/10/2026 (ViewLok's server, splitTvGenres).
 */
const MERGED_HALVES: Readonly<Record<number, readonly number[]>> = { 10765: [878, 14], 10759: [28, 12] };

export function defaultFilters(year: number): DiscoverFilters {
  return {
    genres: [], sort: 'popularity', minYear: MIN_YEAR, maxYear: year, minRating: 0, maxRating: MAX_RATING,
    minSeasons: 1, maxSeasons: SEASONS_RANGE_MAX, language: '', country: '', provider: 0, person: 0, personName: '',
    hide: [], minRuntime: 0, maxRuntime: MAX_RUNTIME, airing: [],
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const numberOf = (v: string | string[] | undefined): number | null => {
  const s = first(v);
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const positiveInt = (v: string | string[] | undefined) => {
  const n = numberOf(v);
  return n !== null && Number.isInteger(n) && n > 0 ? n : 0;
};
/** Two bounds within [lo, hi], in order (catalog.lib.js, orderPair). */
function range(a: number | null, b: number | null, lo: number, hi: number, snap: (v: number) => number): [number, number] {
  const x = clamp(snap(a ?? lo), lo, hi);
  const y = clamp(snap(b ?? hi), lo, hi);
  return x <= y ? [x, y] : [y, x];
}
const halves = (v: number) => Math.round(v / RATING_STEP) * RATING_STEP;
const quarters = (v: number) => Math.round(v / RUNTIME_STEP) * RUNTIME_STEP;
/** A comma-separated list of known values, each once, in their own order. */
const known = <T extends string>(v: string | string[] | undefined, values: readonly T[]): T[] => {
  const asked = (first(v) ?? '').split(',').map((x) => x.trim());
  return values.filter((x) => asked.includes(x));
};

/** The filters an address carries; anything malformed or out of range falls back to its default. */
export function parseFilters(params: Record<string, string | string[] | undefined>, year: number): DiscoverFilters {
  const d = defaultFilters(year);
  const sort = first(params.sort);
  const [minYear, maxYear] = range(numberOf(params.minYear), numberOf(params.maxYear), MIN_YEAR, year, Math.round);
  const [minRating, maxRating] = range(numberOf(params.minRating), numberOf(params.maxRating), 0, MAX_RATING, halves);
  const [minSeasons, maxSeasons] = range(numberOf(params.minSeasons), numberOf(params.maxSeasons), 1, SEASONS_RANGE_MAX, Math.round);
  const [minRuntime, maxRuntime] = range(numberOf(params.minRuntime), numberOf(params.maxRuntime), 0, MAX_RUNTIME, quarters);
  const lang = (first(params.lang) ?? '').trim();
  const country = (first(params.country) ?? '').trim();
  const person = positiveInt(params.person);
  const genres: number[] = [];
  for (const part of (first(params.genre) ?? '').split(',')) {
    const id = positiveInt(part.trim());
    // A merged series genre, two since 20/10/2026: an address kept from before asks for both halves.
    for (const each of id ? MERGED_HALVES[id] ?? [id] : []) if (!genres.includes(each)) genres.push(each);
  }
  return {
    genres: genres.slice(0, GENRES_MAX),
    sort: SORTS.includes(sort as DiscoverSort) ? (sort as DiscoverSort) : d.sort,
    minYear, maxYear, minRating, maxRating, minSeasons, maxSeasons,
    language: /^[a-z]{2}$/i.test(lang) ? lang.toLowerCase() : '',
    country: /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : '',
    provider: positiveInt(params.provider),
    person,
    personName: person ? (first(params.name) ?? '').trim().slice(0, 120) : '',
    hide: known(params.hide, HIDDEN_KINDS),
    minRuntime, maxRuntime,
    airing: known(params.airing, AIRING_STATUSES),
  };
}

/**
 * The address's parameters for these filters: a value where it differs from the default,
 * undefined (removed from the address) elsewhere.
 */
export function filterParams(f: DiscoverFilters, year: number): Record<FilterParam, string | undefined> {
  const d = defaultFilters(year);
  const differs = <T,>(v: T, dv: T) => (v !== dv ? String(v) : undefined);
  return {
    genre: f.genres.length ? f.genres.join(',') : undefined,
    sort: differs(f.sort, d.sort),
    minYear: differs(f.minYear, d.minYear),
    maxYear: differs(f.maxYear, d.maxYear),
    minRating: differs(f.minRating, d.minRating),
    maxRating: differs(f.maxRating, d.maxRating),
    minSeasons: differs(f.minSeasons, d.minSeasons),
    maxSeasons: differs(f.maxSeasons, d.maxSeasons),
    lang: f.language || undefined,
    country: f.country || undefined,
    provider: f.provider ? String(f.provider) : undefined,
    person: f.person ? String(f.person) : undefined,
    name: f.person && f.personName ? f.personName : undefined,
    hide: f.hide.length ? f.hide.join(',') : undefined,
    minRuntime: differs(f.minRuntime, d.minRuntime),
    maxRuntime: differs(f.maxRuntime, d.maxRuntime),
    airing: f.airing.length ? f.airing.join(',') : undefined,
  };
}


/** The endpoint a set of filters hits: a filmography is always films (catalog.lib.js, discoverMediaType). */
export const discoverType = (type: CatalogMediaType, f: Pick<DiscoverFilters, 'person'>): CatalogMediaType => (f.person ? 'movie' : type);

/** The season range narrows something, on series only. */
export function seasonRangeActive(type: CatalogMediaType, f: DiscoverFilters): boolean {
  return discoverType(type, f) === 'tv' && (f.minSeasons > 1 || f.maxSeasons < SEASONS_RANGE_MAX);
}

/** The runtime range narrows something, on films only. */
export function runtimeRangeActive(type: CatalogMediaType, f: DiscoverFilters): boolean {
  return discoverType(type, f) === 'movie' && (f.minRuntime > 0 || f.maxRuntime < MAX_RUNTIME);
}

/** The airing statuses chosen, on series only. */
export const airingOf = (type: CatalogMediaType, f: DiscoverFilters): AiringStatus[] => (discoverType(type, f) === 'tv' ? f.airing : []);

type PanelFilter = 'hide' | 'years' | 'rating' | 'runtime' | 'seasons' | 'airing' | 'language' | 'country';

/** Which filters of the panel narrow the catalogue (the "Filtres" button counts them; the platform is counted apart). */
export function panelFilters(type: CatalogMediaType, f: DiscoverFilters, year: number): PanelFilter[] {
  const out: PanelFilter[] = [];
  if (f.hide.length) out.push('hide');
  if (f.minYear > MIN_YEAR || f.maxYear < year) out.push('years');
  if (f.minRating > 0 || f.maxRating < MAX_RATING) out.push('rating');
  if (runtimeRangeActive(type, f)) out.push('runtime');
  if (seasonRangeActive(type, f)) out.push('seasons');
  if (airingOf(type, f).length) out.push('airing');
  if (f.language) out.push('language');
  if (f.country) out.push('country');
  return out;
}

/** Anything beyond the type narrows the catalogue, a genre included (catalog.js, hasActiveFilters; A-27). */
export function hasActiveFilters(type: CatalogMediaType, f: DiscoverFilters, year: number): boolean {
  return f.genres.length > 0 || panelFilters(type, f, year).length > 0 || f.provider > 0 || f.person > 0;
}

/** A genre's chip: its id after "genre:". */
export type GenreChipKey = `genre:${number}`;
export type HideChipKey = `hide:${HiddenKind}`;
export type AiringChipKey = `airing:${AiringStatus}`;
export type ChipKey = 'person' | GenreChipKey | HideChipKey | AiringChipKey | 'provider' | 'years' | 'rating' | 'runtime' | 'seasons' | 'language' | 'country';

export const isGenreChip = (key: ChipKey): key is GenreChipKey => key.startsWith('genre:');
export const isHideChip = (key: ChipKey): key is HideChipKey => key.startsWith('hide:');
export const isAiringChip = (key: ChipKey): key is AiringChipKey => key.startsWith('airing:');

/**
 * The removable chips, in JellyCrowd's order (renderActiveFilters): the person, each genre,
 * then the panel's with the platform among them (A-52); ViewLok's own where they belong.
 */
export function activeChips(type: CatalogMediaType, f: DiscoverFilters, year: number): ChipKey[] {
  const panel = panelFilters(type, f, year);
  const order: ChipKey[] = [
    'person', ...f.genres.map((g): GenreChipKey => `genre:${g}`), ...f.hide.map((h): HideChipKey => `hide:${h}`),
    'years', 'rating', 'runtime', 'seasons', ...airingOf(type, f).map((a): AiringChipKey => `airing:${a}`), 'provider', 'language', 'country',
  ];
  return order.filter((k) => (k === 'person' ? f.person > 0 : k === 'provider' ? f.provider > 0
    : isGenreChip(k) || isHideChip(k) || isAiringChip(k) || (panel as string[]).includes(k)));
}

/** The filters without one chip's. */
export function clearChip(f: DiscoverFilters, key: ChipKey, year: number): DiscoverFilters {
  const d = defaultFilters(year);
  if (isGenreChip(key)) return { ...f, genres: f.genres.filter((g) => `genre:${g}` !== key) };
  if (isHideChip(key)) return { ...f, hide: f.hide.filter((h) => `hide:${h}` !== key) };
  if (isAiringChip(key)) return { ...f, airing: f.airing.filter((a) => `airing:${a}` !== key) };
  switch (key) {
    case 'person': return { ...f, person: 0, personName: '' };
    case 'provider': return { ...f, provider: 0 };
    case 'years': return { ...f, minYear: d.minYear, maxYear: d.maxYear };
    case 'rating': return { ...f, minRating: d.minRating, maxRating: d.maxRating };
    case 'runtime': return { ...f, minRuntime: d.minRuntime, maxRuntime: d.maxRuntime };
    case 'seasons': return { ...f, minSeasons: d.minSeasons, maxSeasons: d.maxSeasons };
    case 'language': return { ...f, language: '' };
    case 'country': return { ...f, country: '' };
  }
}

/**
 * Another type of title: the genres (each type has its own), the person, the platform and
 * the season range go, the rest stays (catalog.js, setMediaType); so do a film's length and a
 * series' status.
 */
export const forOtherType = (f: DiscoverFilters, year: number): DiscoverFilters => ({
  ...f, genres: [], person: 0, personName: '', provider: 0, minSeasons: 1, maxSeasons: SEASONS_RANGE_MAX, maxYear: Math.min(f.maxYear, year),
  minRuntime: 0, maxRuntime: MAX_RUNTIME, airing: [],
});

/** Every filter off, the sort kept (it is no filter); the genres and the person go too (catalog.js, resetFilters; A-53). */
export const clearedFilters = (f: DiscoverFilters, year: number): DiscoverFilters => ({ ...defaultFilters(year), sort: f.sort });

/** One genre in or out (catalog.js, renderGenres: toggles). */
export const toggleGenre = (f: DiscoverFilters, id: number): DiscoverFilters =>
  ({ ...f, genres: f.genres.includes(id) ? f.genres.filter((g) => g !== id) : [...f.genres, id].slice(0, GENRES_MAX) });

/** GET Catalog/Discover for one page of the filtered grid (catalog.js, pagePath). */
export function filteredDiscoverQuery(o: {
  mediaType: CatalogMediaType;
  page: number;
  locale: ContentLocale;
  filters: DiscoverFilters;
  year: number;
}): Query {
  const { filters: f, locale, year } = o;
  const type = discoverType(o.mediaType, f);
  const q: Query = { mediaType: type, language: locale.language, region: locale.region, sortBy: f.sort, page: o.page };
  if (f.genres.length) q.genres = f.genres.join(',');
  if (f.minYear > MIN_YEAR) q.minYear = f.minYear;
  if (f.maxYear < year) q.maxYear = f.maxYear;
  if (f.minRating > 0) q.minRating = f.minRating;
  if (f.maxRating < MAX_RATING) q.maxRating = f.maxRating;
  if (f.provider) {
    q.watchProviders = String(f.provider);
    q.watchRegion = locale.region;
  }
  if (f.language) q.originalLanguage = f.language;
  if (f.country) q.originCountry = f.country;
  if (f.person) q.withPeople = f.person;
  if (seasonRangeActive(o.mediaType, f)) {
    if (f.minSeasons > 1) q.minSeasons = f.minSeasons;
    if (f.maxSeasons < SEASONS_RANGE_MAX) q.maxSeasons = f.maxSeasons;
  }
  if (runtimeRangeActive(o.mediaType, f)) {
    if (f.minRuntime > 0) q.minRuntime = f.minRuntime;
    if (f.maxRuntime < MAX_RUNTIME) q.maxRuntime = f.maxRuntime;
  }
  const airing = airingOf(o.mediaType, f);
  if (airing.length) q.seriesStatus = airing.join(',');
  return q;
}

/** "1 h 30", "45 min", "4 h+" at the top of the runtime range. */
export function formatRuntimeBound(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const text = h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
  return minutes >= MAX_RUNTIME ? `${text}+` : text;
}

/**
 * Where a feed stands after a page of `received` titles. A feed filtered by seasons is
 * sparse: the server filters each TMDB page afterwards, so a short or empty page does not
 * end it; it ends after SEASON_FEED_EMPTY_PAGES empty pages in a row, the next page asked
 * at once after an empty one (catalog.js, appendGridBlock). Otherwise a short page is the last.
 */
export function pageOutcome(received: number, emptyStreak: number, sparse: boolean): { done: boolean; emptyStreak: number; skipAhead: boolean } {
  if (!sparse) return { done: received < PAGE_SIZE, emptyStreak: 0, skipAhead: false };
  if (received > 0) return { done: false, emptyStreak: 0, skipAhead: false };
  const streak = emptyStreak + 1;
  const done = streak >= SEASON_FEED_EMPTY_PAGES;
  return { done, emptyStreak: streak, skipAhead: !done };
}

/** "20+" at the top of the season range (catalog.lib.js, formatSeasonBound). */
export const formatSeasonBound = (n: number) => (n >= SEASONS_RANGE_MAX ? `${SEASONS_RANGE_MAX}+` : String(n));

/** A language or a country in the reader's language (Intl.DisplayNames), capitalised; the code when unknown. */
export function displayName(code: string, kind: 'language' | 'region', locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: kind }).of(code);
    if (name && name !== code) return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    // An engine without DisplayNames: the code stands.
  }
  return code;
}
