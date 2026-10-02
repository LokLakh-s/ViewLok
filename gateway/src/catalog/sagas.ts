// Sagas of films that TMDB lists as a series (asked 21/10/2026: « La Révolution française », two films of 1989 that TMDB
// keeps both as one film, its two parts together, and as a series of two episodes; a search showed the series' one
// poster, its parts behind a click). Decided with the administrator: a series is a saga when TMDB has a film of the same
// name and the same year (the film cut in parts for television). No source says it otherwise: TMDB's series type is set
// by hand (this one says « Scripted », as Sherlock), its collections hold films only, and IMDb lists the same pair.
// In a search's results, each part the words concern gets a card of its own, after the series' card (kept: it opens
// the whole saga), or after the film's when the words found the film alone, by one of its parts' titles (« Les Années
// terribles »): the series is then looked up by the film's name. A film not on ViewLok itself whose series is there with
// every part reads as on ViewLok and leads to it (its page too, for a film of 3 hours or more: TWIN_MIN_RUNTIME).
//
// The twin must also be long enough for its parts (12/11/2026: « YAGA », a series of eight half-hour episodes still
// airing, read as a saga, its episodes among the films): TMDB had a film of the same name and day, a copy of the series
// with its whole length (240 minutes). The lengths agreeing, only a part's own length tells them apart: a film cut for
// television runs an hour or more a part (« La Révolution française »: 335 minutes in two), a series' episode less.

import { newItem, type CatalogItem, type Episode } from './parse.js';
import { withoutPart } from './queries.js';

/** More episodes than this: a series, whatever its twin. */
export const MAX_PARTS = 12;
/** The films of a page whose series is looked up (the words found them by another of their titles): the first ones. */
export const TWIN_LOOKUPS = 3;
/** A film this long or longer (minutes) is looked for a twin series on its page (one cut in parts runs long). */
export const TWIN_MIN_RUNTIME = 180;
/** A part of a film cut for television runs this long at least, on average (minutes): shorter, a series' episodes. */
export const PART_MIN_RUNTIME = 60;

/** Whether a twin film of this length (TMDB's, minutes) makes these many parts a saga: long, and long a part. */
export function cutInParts(filmRuntime: number | null | undefined, parts: number): boolean {
  const runtime = filmRuntime ?? 0;
  return parts > 0 && parts <= MAX_PARTS && runtime >= TWIN_MIN_RUNTIME && runtime / parts >= PART_MIN_RUNTIME;
}

/** A name as compared: no accents, no case, words only. */
export const normalize = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const wordsOf = (s: string | null | undefined) => normalize(s).split(' ').filter(Boolean);
const yearOf = (i: CatalogItem) => (/^\d{4}/.test(i.ReleaseDate ?? '') ? i.ReleaseDate!.slice(0, 4) : null);
const titlesOf = (i: CatalogItem) => [i.Title, i.OriginalTitle].map(normalize).filter(Boolean);

/** A film and a series of the same name (or original name) and the same year: the film cut in parts. */
export function twins(film: CatalogItem, show: CatalogItem): boolean {
  if (film.MediaType !== 'movie' || show.MediaType !== 'tv') return false;
  const year = yearOf(film);
  if (!year || year !== yearOf(show)) return false;
  const names = new Set(titlesOf(film));
  return titlesOf(show).some((t) => names.has(t));
}

/** Whether every searched word (a part's number left aside) is in these names. */
export function concerns(query: string, names: readonly (string | null | undefined)[]): boolean {
  const asked = wordsOf(withoutPart(query));
  if (!asked.length) return false;
  const have = new Set(names.flatMap(wordsOf));
  return asked.every((w) => have.has(w));
}

/** The parts the words concern: all of them when the words name the saga, else those whose name completes them. */
export function partsConcerned(query: string, show: CatalogItem, film: CatalogItem, parts: readonly Episode[]): Episode[] {
  const saga = [show.Title, show.OriginalTitle, film.Title, film.OriginalTitle];
  if (concerns(query, saga)) return [...parts];
  return parts.filter((p) => concerns(query, [...saga, p.Name]));
}

/** A part's card: the series' title, the part's name, number and picture (the series' poster when it has none). */
export function partItem(show: CatalogItem, part: Episode): CatalogItem {
  return {
    ...newItem({
      TmdbId: show.TmdbId, MediaType: 'tv', Title: show.Title, OriginalTitle: show.OriginalTitle, Overview: show.Overview,
      PosterPath: part.StillPath ?? show.PosterPath, BackdropPath: part.StillPath ?? show.BackdropPath, ReleaseDate: part.AirDate ?? show.ReleaseDate,
      VoteAverage: show.VoteAverage, Genres: show.Genres, OriginalLanguage: show.OriginalLanguage,
      SeasonNumber: part.SeasonNumber, EpisodeNumber: part.EpisodeNumber, EpisodeName: part.Name || null,
    }),
    SagaPart: true,
  };
}
