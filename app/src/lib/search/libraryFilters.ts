// Recherche, "Sur ViewLok": the member's films and series, filtered, sorted and paged by the
// server. Every filter is a parameter of GET /Items in Jellyfin 12.1, checked in its source
// (jellyfin/jellyfin, tag v12.1):
//
//   Jellyfin.Api/Controllers/ItemsController.cs, GetItems
//     includeItemTypes (comma)   films, series, or both
//     parentId                   one library (a CollectionFolder of /UserViews)
//     filters (comma, ItemFilter) IsUnplayed | IsPlayed (one or the other: the server answers
//                                400 "Conflicting filters" to both), IsFavorite, IsResumable
//                                (InternalItemsQuery.ApplyFilters)
//     genres (pipe)              names; any of them (BaseItemRepository.TranslateQuery)
//     years (comma)              production years
//     officialRatings (pipe)     age ratings; any of them
//     minCommunityRating         the public's rating, at least
//     audioLanguages (comma)     a track in any of these languages (a series: in an episode)
//     subtitleLanguages (comma)  likewise for subtitles
//     studioIds (comma)          studios and networks (ids from GET /Studios; the `studios`
//                                names would make the server create unknown ones: GetStudio)
//     personIds (comma)          a person's titles, in any role (BaseItemRepository.TranslateQuery:
//                                the person item's name joined to the titles' people); the person
//                                picked from GET /Persons?searchTerm= (PersonsController.GetPersons,
//                                limited to what the member may see), or from a title's credits
//     tags (pipe)                any of them
//     seriesStatus (comma)       Continuing | Ended | Unreleased (series only)
//     isHd / is4K                the server's buckets: SD (isHd=false), HD below 4K (isHd=true), 4K
//     hasSubtitles, hasTrailer, hasSpecialFeature, hasThemeSong, hasThemeVideo
//     sortBy / sortOrder (comma) ItemSortBy: SortName, DateCreated, PremiereDate, ProductionYear,
//                                CommunityRating, Runtime, DatePlayed, Random
//     startIndex, limit, enableTotalRecordCount
//
//   Jellyfin.Api/Controllers/FilterController.cs: the values to choose from, for the same
//   types and library: GET /Items/Filters (QueryFiltersLegacy: Genres, Tags, OfficialRatings,
//   Years) and GET /Items/Filters2 (QueryFilters: AudioLanguages, SubtitleLanguages);
//   Jellyfin.Api/Controllers/StudiosController.cs: GET /Studios. As jellyfin-web 12.1's own
//   library filters do (FilterButton.tsx, useFetchItems.ts).
//
// In the address, only what differs from the defaults is kept; lists are joined with "|".
// Pure, tested in test/search.test.ts.

import type { Query } from '../jellyfin/urls';

export type LibraryType = 'all' | 'movie' | 'series';
export type PlayedState = 'any' | 'unplayed' | 'played';
export type Quality = 'any' | 'sd' | 'hd' | '4k';
export type SeriesStatus = 'Continuing' | 'Ended' | 'Unreleased';
export type Feature = 'subtitles' | 'trailer' | 'extras' | 'themeSong' | 'themeVideo';
export type LibrarySortKey = 'title' | 'added' | 'released' | 'rating' | 'runtime' | 'played' | 'random';
export type SortDirection = 'asc' | 'desc';

export const LIBRARY_TYPES: readonly LibraryType[] = ['all', 'movie', 'series'];
export const SERIES_STATUSES: readonly SeriesStatus[] = ['Continuing', 'Ended', 'Unreleased'];
export const QUALITIES: readonly Exclude<Quality, 'any'>[] = ['4k', 'hd', 'sd'];
export const FEATURES: readonly Feature[] = ['subtitles', 'trailer', 'extras', 'themeSong', 'themeVideo'];
export const LIBRARY_SORT_KEYS: readonly LibrarySortKey[] = ['title', 'added', 'released', 'rating', 'runtime', 'played', 'random'];
/** The public's rating, at least: the choices offered (0 = any). */
export const MIN_RATINGS = [5, 6, 7, 8, 9] as const;

/** Years: the same bounds as the catalogue's. */
export const LIBRARY_MIN_YEAR = 1900;
/** Titles per page. */
export const LIBRARY_PAGE = 60;

export interface LibraryFilters {
  type: LibraryType;
  /** A library's id; '' = all. */
  library: string;
  played: PlayedState;
  favorite: boolean;
  resumable: boolean;
  genres: string[];
  minYear: number;
  maxYear: number;
  /** Official (age) ratings. */
  ratings: string[];
  /** The public's rating, at least; 0 = any. */
  minRating: number;
  /** Audio languages, as the server names them ("fre", "eng"). */
  audio: string[];
  subtitles: string[];
  /** Studio ids. */
  studios: string[];
  tags: string[];
  /** A person's item id ('' = none) and name (for the chip: the address carries it, as a filmography's). */
  person: string;
  personName: string;
  /** Series only. */
  seriesStatus: SeriesStatus[];
  quality: Quality;
  features: Feature[];
  sort: LibrarySortKey;
  order: SortDirection;
}

/** Each sort's fields and the way it starts (names A→Z; dates, ratings, the most first). */
const SORTS: Record<LibrarySortKey, { by: string[]; natural: SortDirection }> = {
  title: { by: ['SortName'], natural: 'asc' },
  added: { by: ['DateCreated'], natural: 'desc' },
  released: { by: ['PremiereDate', 'ProductionYear'], natural: 'desc' },
  rating: { by: ['CommunityRating'], natural: 'desc' },
  runtime: { by: ['Runtime'], natural: 'asc' },
  played: { by: ['DatePlayed'], natural: 'desc' },
  random: { by: ['Random'], natural: 'asc' },
};

export const naturalOrder = (sort: LibrarySortKey): SortDirection => SORTS[sort].natural;

/** The address's keys, one per filter (the page adds `q` and `mode`). */
export const LIBRARY_PARAMS = [
  'type', 'library', 'status', 'favorite', 'resume', 'genres', 'minYear', 'maxYear', 'age', 'minRating', 'audio', 'subs', 'studios', 'tags',
  'pid', 'pname', 'seriesStatus', 'quality', 'has', 'sort', 'order',
] as const;
export type LibraryParam = (typeof LIBRARY_PARAMS)[number];

export function defaultLibraryFilters(year: number): LibraryFilters {
  return {
    type: 'all', library: '', played: 'any', favorite: false, resumable: false, genres: [], minYear: LIBRARY_MIN_YEAR, maxYear: year,
    ratings: [], minRating: 0, audio: [], subtitles: [], studios: [], tags: [], person: '', personName: '', seriesStatus: [], quality: 'any', features: [],
    sort: 'title', order: 'asc',
  };
}

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const LIST_MAX = 50;
/** A "|"-joined list: trimmed, without blanks nor repeats, each value checked. */
function list(v: string | string[] | undefined, ok: (s: string) => boolean = (s) => s.length <= 120): string[] {
  const out: string[] = [];
  for (const raw of (first(v) ?? '').split('|')) {
    const s = raw.trim();
    if (s && ok(s) && !out.includes(s)) out.push(s);
  }
  return out.slice(0, LIST_MAX);
}
const oneOf = <T extends string>(v: string | string[] | undefined, options: readonly T[], fallback: T): T => {
  const s = first(v);
  return options.includes(s as T) ? (s as T) : fallback;
};
const ID = /^[\w-]{1,64}$/;
const LANGUAGE = /^[\w-]{2,12}$/;

function yearRange(params: Params, year: number): [number, number] {
  const n = (v: string | string[] | undefined) => {
    const s = first(v);
    const x = s === undefined || s.trim() === '' ? NaN : Math.round(Number(s));
    return Number.isFinite(x) ? Math.min(year, Math.max(LIBRARY_MIN_YEAR, x)) : null;
  };
  const lo = n(params.minYear) ?? LIBRARY_MIN_YEAR;
  const hi = n(params.maxYear) ?? year;
  return lo <= hi ? [lo, hi] : [hi, lo];
}

/** The filters an address carries; anything malformed falls back to its default. */
export function parseLibraryFilters(params: Params, year: number): LibraryFilters {
  const d = defaultLibraryFilters(year);
  const [minYear, maxYear] = yearRange(params, year);
  const rating = Number(first(params.minRating));
  const sort = oneOf(params.sort, LIBRARY_SORT_KEYS, d.sort);
  const library = (first(params.library) ?? '').trim();
  const person = (first(params.pid) ?? '').trim();
  return {
    type: oneOf(params.type, LIBRARY_TYPES, d.type),
    library: ID.test(library) ? library : '',
    played: oneOf(params.status, ['any', 'unplayed', 'played'] as const, 'any'),
    favorite: first(params.favorite) === '1',
    resumable: first(params.resume) === '1',
    genres: list(params.genres),
    minYear,
    maxYear,
    ratings: list(params.age, (s) => s.length <= 40),
    minRating: Number.isFinite(rating) && rating > 0 ? Math.min(10, Math.round(rating * 2) / 2) : 0,
    audio: list(params.audio, (s) => LANGUAGE.test(s)),
    subtitles: list(params.subs, (s) => LANGUAGE.test(s)),
    studios: list(params.studios, (s) => ID.test(s)),
    tags: list(params.tags),
    person: ID.test(person) ? person : '',
    personName: ID.test(person) ? (first(params.pname) ?? '').trim().slice(0, 120) : '',
    seriesStatus: list(params.seriesStatus, (s) => (SERIES_STATUSES as readonly string[]).includes(s)) as SeriesStatus[],
    quality: oneOf(params.quality, ['any', ...QUALITIES] as const, 'any'),
    features: FEATURES.filter((f) => list(params.has).includes(f)),
    sort,
    order: oneOf(params.order, ['asc', 'desc'] as const, naturalOrder(sort)),
  };
}

const joined = (v: readonly string[]) => (v.length ? v.join('|') : undefined);

/** The address's parameters for these filters: a value where it differs from the default, undefined elsewhere. */
export function libraryFilterParams(f: LibraryFilters, year: number): Record<LibraryParam, string | undefined> {
  return {
    type: f.type === 'all' ? undefined : f.type,
    library: f.library || undefined,
    status: f.played === 'any' ? undefined : f.played,
    favorite: f.favorite ? '1' : undefined,
    resume: f.resumable ? '1' : undefined,
    genres: joined(f.genres),
    minYear: f.minYear > LIBRARY_MIN_YEAR ? String(f.minYear) : undefined,
    maxYear: f.maxYear < year ? String(f.maxYear) : undefined,
    age: joined(f.ratings),
    minRating: f.minRating > 0 ? String(f.minRating) : undefined,
    audio: joined(f.audio),
    subs: joined(f.subtitles),
    studios: joined(f.studios),
    tags: joined(f.tags),
    pid: f.person || undefined,
    pname: f.person && f.personName ? f.personName : undefined,
    seriesStatus: f.type === 'series' ? joined(f.seriesStatus) : undefined,
    quality: f.quality === 'any' ? undefined : f.quality,
    has: joined(f.features),
    sort: f.sort === 'title' ? undefined : f.sort,
    order: f.order === naturalOrder(f.sort) || f.sort === 'random' ? undefined : f.order,
  };
}

/** The item kinds asked for. */
export function itemTypesOf(type: LibraryType): string[] {
  return type === 'movie' ? ['Movie'] : type === 'series' ? ['Series'] : ['Movie', 'Series'];
}

/** The fields and directions of a sort; ties go by title (A→Z). */
export function sortQuery(sort: LibrarySortKey, order: SortDirection): { sortBy: string[]; sortOrder: string[] } {
  const { by } = SORTS[sort];
  const dir = order === 'asc' ? 'Ascending' : 'Descending';
  if (sort === 'random') return { sortBy: by, sortOrder: ['Ascending'] };
  if (sort === 'title') return { sortBy: by, sortOrder: [dir] };
  return { sortBy: [...by, 'SortName'], sortOrder: [...by.map(() => dir), 'Ascending'] };
}

/** The years between two bounds, when they narrow anything. */
export function yearsOf(f: Pick<LibraryFilters, 'minYear' | 'maxYear'>, year: number): number[] {
  if (f.minYear <= LIBRARY_MIN_YEAR && f.maxYear >= year) return [];
  const out: number[] = [];
  for (let y = f.minYear; y <= f.maxYear; y++) out.push(y);
  return out;
}

export const FEATURE_PARAMS: Record<Feature, string> = {
  subtitles: 'hasSubtitles', trailer: 'hasTrailer', extras: 'hasSpecialFeature', themeSong: 'hasThemeSong', themeVideo: 'hasThemeVideo',
};

/** The ItemFilter values for the member's own state. */
export function itemFilters(f: LibraryFilters): string[] {
  const out: string[] = [];
  if (f.played === 'unplayed') out.push('IsUnplayed');
  if (f.played === 'played') out.push('IsPlayed');
  if (f.favorite) out.push('IsFavorite');
  if (f.resumable) out.push('IsResumable');
  return out;
}

/**
 * GET /Items for one page of the grid. Pipe-delimited lists are joined here (buildUrl joins arrays with commas).
 * `types`: the item kinds of a library page, instead of the type's (a mixed library also holds plain videos).
 * `exclude`: items left out (the sagas' series, lib/sagaGrid.ts); `fields`: more fields (what the sagas' parts are
 * placed by).
 */
export function libraryItemsQuery(f: LibraryFilters, o: {
  startIndex: number; limit: number; year: number; types?: readonly string[]; exclude?: readonly string[]; fields?: readonly string[];
}): Query {
  const q: Query = {
    includeItemTypes: o.types?.length ? [...o.types] : itemTypesOf(f.type),
    recursive: true,
    // Films one by one, never folded into their collections (the member's "group into collections").
    collapseBoxSetItems: false,
    ...sortQuery(f.sort, f.order),
    startIndex: o.startIndex,
    limit: o.limit,
    fields: ['PrimaryImageAspectRatio', ...(o.fields ?? [])],
    enableImageTypes: ['Primary'],
    imageTypeLimit: 1,
    enableUserData: true,
    enableTotalRecordCount: true,
  };
  if (f.library) q.parentId = f.library;
  if (o.exclude?.length) q.excludeItemIds = [...o.exclude];
  const filters = itemFilters(f);
  if (filters.length) q.filters = filters;
  if (f.genres.length) q.genres = f.genres.join('|');
  const years = yearsOf(f, o.year);
  if (years.length) q.years = years;
  if (f.ratings.length) q.officialRatings = f.ratings.join('|');
  if (f.minRating > 0) q.minCommunityRating = f.minRating;
  if (f.audio.length) q.audioLanguages = f.audio;
  if (f.subtitles.length) q.subtitleLanguages = f.subtitles;
  if (f.studios.length) q.studioIds = f.studios;
  if (f.tags.length) q.tags = f.tags.join('|');
  if (f.person) q.personIds = [f.person];
  if (f.type === 'series' && f.seriesStatus.length) q.seriesStatus = f.seriesStatus;
  if (f.quality === 'sd') q.isHd = false;
  if (f.quality === 'hd') q.isHd = true;
  if (f.quality === '4k') q.is4K = true;
  for (const feature of f.features) q[FEATURE_PARAMS[feature]] = true;
  return q;
}

/** GET /Items/Filters and /Items/Filters2: the values found among these types, in this library. */
export function filterValuesQuery(f: Pick<LibraryFilters, 'type' | 'library'>): Query {
  return { includeItemTypes: itemTypesOf(f.type), parentId: f.library || undefined };
}

/** GET /Studios: the studios and networks of these titles (no pictures, no count). */
export function studiosQuery(f: Pick<LibraryFilters, 'type' | 'library'>): Query {
  return { includeItemTypes: itemTypesOf(f.type), parentId: f.library || undefined, enableImages: false, enableTotalRecordCount: false };
}

// ---- chips

export type LibraryChipKind =
  | 'library' | 'played' | 'favorite' | 'resumable' | 'person' | 'genre' | 'years' | 'rating' | 'minRating' | 'audio' | 'subtitles' | 'studio' | 'tag'
  | 'seriesStatus' | 'quality' | 'feature';

export interface LibraryChip {
  /** Unique among the chips ("genre:Drame"). */
  key: string;
  kind: LibraryChipKind;
  /** The value it stands for (a genre, a language code, a studio id…). */
  value: string;
}

/** The active filters as removable chips, in the panel's order. */
export function libraryChips(f: LibraryFilters, year: number): LibraryChip[] {
  const out: LibraryChip[] = [];
  const add = (kind: LibraryChipKind, value = '') => out.push({ key: value ? `${kind}:${value}` : kind, kind, value });
  if (f.library) add('library', f.library);
  if (f.played !== 'any') add('played', f.played);
  if (f.favorite) add('favorite');
  if (f.resumable) add('resumable');
  if (f.person) add('person', f.person);
  f.genres.forEach((g) => add('genre', g));
  if (f.minYear > LIBRARY_MIN_YEAR || f.maxYear < year) add('years');
  if (f.minRating > 0) add('minRating', String(f.minRating));
  f.ratings.forEach((r) => add('rating', r));
  f.audio.forEach((a) => add('audio', a));
  f.subtitles.forEach((s) => add('subtitles', s));
  f.studios.forEach((s) => add('studio', s));
  f.tags.forEach((s) => add('tag', s));
  if (f.type === 'series') f.seriesStatus.forEach((s) => add('seriesStatus', s));
  if (f.quality !== 'any') add('quality', f.quality);
  f.features.forEach((s) => add('feature', s));
  return out;
}

export const hasLibraryFilters = (f: LibraryFilters, year: number) => libraryChips(f, year).length > 0;

const without = <T,>(v: readonly T[], x: T) => v.filter((y) => y !== x);

/** The filters without one chip's. */
export function clearLibraryChip(f: LibraryFilters, chip: LibraryChip, year: number): LibraryFilters {
  switch (chip.kind) {
    case 'library': return { ...f, library: '' };
    case 'played': return { ...f, played: 'any' };
    case 'favorite': return { ...f, favorite: false };
    case 'resumable': return { ...f, resumable: false };
    case 'person': return { ...f, person: '', personName: '' };
    case 'genre': return { ...f, genres: without(f.genres, chip.value) };
    case 'years': return { ...f, minYear: LIBRARY_MIN_YEAR, maxYear: year };
    case 'minRating': return { ...f, minRating: 0 };
    case 'rating': return { ...f, ratings: without(f.ratings, chip.value) };
    case 'audio': return { ...f, audio: without(f.audio, chip.value) };
    case 'subtitles': return { ...f, subtitles: without(f.subtitles, chip.value) };
    case 'studio': return { ...f, studios: without(f.studios, chip.value) };
    case 'tag': return { ...f, tags: without(f.tags, chip.value) };
    case 'seriesStatus': return { ...f, seriesStatus: without(f.seriesStatus, chip.value as SeriesStatus) };
    case 'quality': return { ...f, quality: 'any' };
    case 'feature': return { ...f, features: without(f.features, chip.value as Feature) };
  }
}

/** Every filter off; the type and the sort stay (they are not filters). */
export const clearLibraryFilters = (f: LibraryFilters, year: number): LibraryFilters =>
  ({ ...defaultLibraryFilters(year), type: f.type, sort: f.sort, order: f.order });

/** Another type of title: what only series have goes. */
export const forLibraryType = (f: LibraryFilters, type: LibraryType): LibraryFilters =>
  ({ ...f, type, seriesStatus: type === 'series' ? f.seriesStatus : [] });

/** One value in or out of a list. */
export const toggle = <T,>(v: readonly T[], x: T): T[] => (v.includes(x) ? without(v, x) : [...v, x]);

/** Another sort: in its own first direction; the same again: the other way (a music app's ViewOptions). */
export function nextSort(f: Pick<LibraryFilters, 'sort' | 'order'>, key: LibrarySortKey): { sort: LibrarySortKey; order: SortDirection } {
  if (key === f.sort && key !== 'random') return { sort: key, order: f.order === 'asc' ? 'desc' : 'asc' };
  return { sort: key, order: naturalOrder(key) };
}
