// A saga's parts among the films of a grid (lib/sagas.ts, 22/10/2026): Jellyfin keeps them as a series' episodes, so the
// server's grid of films (filtered, sorted and paged by GET /Items: lib/search/libraryFilters.ts) never holds them. They
// are asked apart, the filters a film has applied to them: the member's own (seen, liked, started), the years, the
// languages, the quality and the subtitles on the parts themselves; the rest (genres, ratings, studios, tags, a person,
// a trailer…) on their series, as Jellyfin keeps those there. Then each takes its place in the pages as they come: before
// the first film it sorts before, the last ones once the last page is in. Their own names sort them (the cards'), as
// Jellyfin's sort names sort the films; random: anywhere in the first page.
//
// The series of the sagas leave the grids of series (excludeItemIds).
//
// Pure, tested in test/sagas.test.ts.

import type { BaseItem } from './jellyfin/types';
import type { Query } from './jellyfin/urls';
import { FEATURE_PARAMS, itemFilters, yearsOf, type LibraryFilters, type LibrarySortKey, type SortDirection } from './search/libraryFilters';
import { idKey, partOf, sagaOf, showsParts, type Sagas } from './sagas';

/** What the parts are placed by, asked of the films too. */
export const SAGA_SORT_FIELDS = ['SortName', 'DateCreated'] as const;

/** The grid's kinds of items: those of a library page, else the type's. */
const kinds = (f: Pick<LibraryFilters, 'type'>, types?: readonly string[]) =>
  types?.length ? types : f.type === 'movie' ? ['Movie'] : f.type === 'series' ? ['Series'] : ['Movie', 'Series'];

/** The series a grid leaves out: the sagas', when it holds series. */
export function excludedSeries(f: Pick<LibraryFilters, 'type'>, types: readonly string[] | undefined, s: Sagas): string[] {
  return kinds(f, types).includes('Series') ? [...s.bySeries.values()].map((saga) => saga.SeriesId) : [];
}

/** Whether a grid holds the parts: it holds films, in the films' library (or every library). */
export function holdsParts(f: Pick<LibraryFilters, 'type' | 'library'>, types: readonly string[] | undefined, s: Sagas): boolean {
  return s.byPart.size > 0 && kinds(f, types).includes('Movie') && showsParts(f.library, s);
}

/** GET /Items for the parts, with the filters that are theirs. */
export function partsQuery(f: LibraryFilters, s: Sagas, year: number): Query {
  const q: Query = {
    ids: [...s.byPart.values()].map((p) => p.part.ItemId),
    includeItemTypes: ['Episode'],
    recursive: true,
    fields: ['PrimaryImageAspectRatio', ...SAGA_SORT_FIELDS],
    enableImageTypes: ['Primary'],
    imageTypeLimit: 1,
    enableUserData: true,
    enableTotalRecordCount: false,
  };
  const filters = itemFilters(f);
  if (filters.length) q.filters = filters;
  const years = yearsOf(f, year);
  if (years.length) q.years = years;
  if (f.audio.length) q.audioLanguages = f.audio;
  if (f.subtitles.length) q.subtitleLanguages = f.subtitles;
  if (f.quality === 'sd') q.isHd = false;
  if (f.quality === 'hd') q.isHd = true;
  if (f.quality === '4k') q.is4K = true;
  if (f.features.includes('subtitles')) q.hasSubtitles = true;
  return q;
}

/** GET /Items for the sagas' series that pass the filters kept on a series; null when none is on (all pass). */
export function sagaSeriesQuery(f: LibraryFilters, s: Sagas): Query | null {
  const q: Query = {
    ids: [...s.bySeries.values()].map((saga) => saga.SeriesId),
    includeItemTypes: ['Series'],
    recursive: true,
    enableImages: false,
    enableUserData: false,
    enableTotalRecordCount: false,
  };
  let any = false;
  const set = (k: string, v: Query[string]) => { q[k] = v; any = true; };
  if (f.genres.length) set('genres', f.genres.join('|'));
  if (f.ratings.length) set('officialRatings', f.ratings.join('|'));
  if (f.minRating > 0) set('minCommunityRating', f.minRating);
  if (f.studios.length) set('studioIds', f.studios);
  if (f.tags.length) set('tags', f.tags.join('|'));
  if (f.person) set('personIds', [f.person]);
  for (const feature of f.features) if (feature !== 'subtitles') set(FEATURE_PARAMS[feature], true);
  return any ? q : null;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nameOf = (i: BaseItem, isPart: boolean) => norm(isPart ? i.Name ?? '' : i.SortName ?? i.Name ?? '');
const time = (s: string | null | undefined) => (s ? Date.parse(s) || 0 : 0);

/** What a sort compares; missing values first, as the server's (SQL's) nulls. */
function value(i: BaseItem, sort: LibrarySortKey): number | null {
  switch (sort) {
    case 'added': return i.DateCreated ? time(i.DateCreated) : null;
    case 'released': return i.PremiereDate ? time(i.PremiereDate) : i.ProductionYear ? Date.UTC(i.ProductionYear, 0, 1) : null;
    case 'rating': return i.CommunityRating ?? null;
    case 'runtime': return i.RunTimeTicks ?? null;
    case 'played': return i.UserData?.LastPlayedDate ? time(i.UserData.LastPlayedDate) : null;
    default: return null;
  }
}

/** A part against a film of the grid: below 0, the part comes first. Ties go by name, A→Z (sortQuery's). */
export function comparePart(part: BaseItem, film: BaseItem, sort: LibrarySortKey, order: SortDirection): number {
  const byName = nameOf(part, true).localeCompare(nameOf(film, false), 'fr', { numeric: true });
  if (sort === 'title') return order === 'asc' ? byName : -byName;
  const a = value(part, sort);
  const b = value(film, sort);
  const diff = a === b ? 0 : a === null ? -1 : b === null ? 1 : a - b;
  return (order === 'asc' ? diff : -diff) || byName;
}

/** The parts in the order of the grid. */
export function sortParts(parts: readonly BaseItem[], sort: LibrarySortKey, order: SortDirection): BaseItem[] {
  return [...parts].sort((x, y) => comparePart(x, { ...y, SortName: y.Name }, sort, order));
}

/**
 * The films with the parts in their places: each before the first film it sorts before; those after the last film
 * once `done` (the last page in). Random: the parts spread over the first page.
 */
export function mergeParts(films: readonly BaseItem[], parts: readonly BaseItem[], sort: LibrarySortKey, order: SortDirection, done: boolean): BaseItem[] {
  if (!parts.length) return [...films];
  if (sort === 'random') {
    if (!films.length) return done ? [...parts] : [];
    const out = [...films];
    parts.forEach((p, i) => out.splice(Math.min(out.length, Math.round(((i + 1) * films.length) / (parts.length + 1)) + i), 0, p));
    return out;
  }
  const sorted = sortParts(parts, sort, order);
  const out: BaseItem[] = [];
  let next = 0;
  for (const film of films) {
    while (next < sorted.length && comparePart(sorted[next]!, film, sort, order) < 0) out.push(sorted[next++]!);
    out.push(film);
  }
  if (done) out.push(...sorted.slice(next));
  return out;
}

type Found = { Movie: BaseItem[]; Series: BaseItem[]; Episode: BaseItem[] };

/**
 * A word search of the library (app/(app)/search.tsx) with the sagas as films: their series leave the series, the
 * parts found leave the episodes, and both go with the films; `missing`: the parts of a series found, to ask for.
 */
export function sagaSearch(found: Found, s: Sagas): { found: Found; parts: BaseItem[]; missing: string[] } {
  const parts = found.Episode.filter((i) => partOf(i, s));
  const have = new Set(parts.map((p) => idKey(p.Id)));
  const missing = found.Series.flatMap((i) => sagaOf(i, s)?.Parts.map((p) => p.ItemId) ?? []).filter((id) => !have.has(idKey(id)));
  return {
    found: { Movie: found.Movie, Series: found.Series.filter((i) => !sagaOf(i, s)), Episode: found.Episode.filter((i) => !partOf(i, s)) },
    parts,
    missing,
  };
}

/** Parts in their sagas' order: by saga, then by number. */
export function partsInOrder(parts: readonly BaseItem[], s: Sagas): BaseItem[] {
  const place = (i: BaseItem) => partOf(i, s)?.part.Number ?? 0;
  return [...parts].sort((a, b) => (a.SeriesId ?? '').localeCompare(b.SeriesId ?? '') || place(a) - place(b));
}

/** GET /Items for the parts' cards, with the dates that place them (« Ajouts récents »). */
export function partCardsQuery(s: Sagas): Query {
  return {
    ids: [...s.byPart.values()].map((p) => p.part.ItemId),
    fields: ['PrimaryImageAspectRatio', 'DateCreated'],
    enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
    imageTypeLimit: 1,
    enableUserData: true,
    enableTotalRecordCount: false,
  };
}

/**
 * A library's « Ajouts récents » (GET /Items/Latest, newest first) with the sagas as films: their series, seasons and
 * episodes left out; in the films' library, the parts among the films by the day they came, `limit` kept.
 */
export function latestWithSagas(items: readonly BaseItem[], libraryId: string, parts: readonly BaseItem[], s: Sagas, limit: number): BaseItem[] {
  const kept = items.filter((i) => !sagaOf(i, s));
  if (!parts.length || s.filmsLibraryId === null || idKey(libraryId) !== s.filmsLibraryId) return kept;
  return mergeParts(kept, parts, 'added', 'desc', true).slice(0, limit);
}
