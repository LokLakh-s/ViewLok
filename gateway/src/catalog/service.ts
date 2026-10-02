// The TMDB catalogue as JellyCrowd's members see it (JC/Api/CatalogController.cs, line references
// below): lists filtered by the member's parental control, each title marked "already on the
// server" from the library index (LibraryMatcher.FindItemId), and "requested" from the requests
// in the database where JellyCrowd marks it (Calendar and Popular only).
//
// Not here, for step 3: Sonarr's season numbering, which JellyCrowd prefers to TMDB's when
// Radarr/Sonarr is the download backend (JC/Services/SeriesStructureProvider.cs): seasons and
// episodes go through `SeriesStructure`, TMDB's until step 3 plugs Sonarr in.

import type { Db } from '../db.js';
import type { LibraryIndex } from '../library/index.js';
import { takeStandUp, type CachingTmdbClient, type DiscoverQuery } from '../tmdb.js';
import {
  mergeTvGenres, newItem, withStandUp, parseCollectionParts, parseCombinedCredits, parseDetails, parseEpisodes, parseGenres, parsePerson, parsePersonCredits, parseResults,
  parseSeasons, parseTopPersonId, parseWatchProviders, pickTrailer, type CatalogItem, type Episode, type Genre, type Person, type PersonCredit, type Season,
  type WatchProvider,
} from './parse.js';
import { searchQueries } from './queries.js';
import { concerns, cutInParts, MAX_PARTS, partItem, partsConcerned, TWIN_LOOKUPS, TWIN_MIN_RUNTIME, twins } from './sagas.js';
import type { MovieShelf } from './shelves.js';
import {
  allowedGenres, certificationFor, isChild, isRestricted, visibleGenres, type ContentRestriction, type ContentRestrictionService,
} from './restriction.js';

const DEFAULT_LANGUAGE = 'en-US'; // :29
const MAX_FOLLOWED_SHOWS = 40; // :31
const MAX_RECOMMENDATION_SEEDS = 12; // :32 says 8; ViewLok's likes are a third source (15/10/2026)
const MAX_RECOMMENDATIONS = 20; // :33
const EXTRA_CALENDAR_REGIONS = ['FR', 'ES', 'IT', 'GB', 'US']; // :36
const PERSON_FILMOGRAPHY_MAX = 80; // TmdbClient.cs:24
/** A person's page (ViewLok only, 20/10/2026): a film this long or shorter, by TMDB's runtime, is a short. */
export const SHORT_MAX_MINUTES = 40;
const SHORT_PAGES = 5;

/** Normalize (:940-941). */
export const languageOr = (language: string | undefined) => (language === undefined || !language.trim() ? DEFAULT_LANGUAGE : language);

/** Where seasons and episodes come from (SeriesStructureProvider); TMDB's until step 3. */
export interface SeriesStructure {
  seasons(tmdbId: number, language: string): Promise<Season[]>;
  episodes(tmdbId: number, season: number, language: string): Promise<Episode[]>;
}

/** SeriesStructureProvider without Sonarr (:46-53, 90-96): announced seasons without episodes left out (:165-166). */
export function tmdbSeriesStructure(tmdb: CachingTmdbClient): SeriesStructure {
  return {
    seasons: async (tmdbId, language) => parseSeasons(await tmdb.show(tmdbId, language)).filter((s) => s.EpisodeCount !== 0),
    episodes: async (tmdbId, season, language) => parseEpisodes(await tmdb.seasonEpisodes(tmdbId, season, language)),
  };
}

/** RequestScheduling.ParseReleaseDate (JC/Services/RequestScheduling.cs:77-91): a date read as UTC, or null. */
export function parseReleaseDate(value: string | null | undefined): Date | null {
  if (!value || !value.trim()) return null;
  const v = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t);
}

const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const isoDay = (d: Date) => new Date(utcDay(d)).toISOString().slice(0, 10);

/** CalendarPlanner.OrderUpcoming (JC/Services/CalendarPlanner.cs:21-32): dated today or later, by date. */
export function orderUpcoming(items: CatalogItem[], now: Date): CatalogItem[] {
  const today = utcDay(now);
  return items
    .map((item, i) => ({ item, i, date: parseReleaseDate(item.ReleaseDate) }))
    .filter((x) => x.date !== null && utcDay(x.date) >= today)
    .sort((a, b) => a.date!.getTime() - b.date!.getTime() || a.i - b.i)
    .map((x) => x.item);
}

/** CalendarPlanner.OrderByDate (:40-65): dated, once per (type, id, season, episode), by date. */
export function orderByDate(items: CatalogItem[]): CatalogItem[] {
  const seen = new Set<string>();
  const dated: { item: CatalogItem; date: Date; i: number }[] = [];
  items.forEach((item, i) => {
    const date = parseReleaseDate(item.ReleaseDate);
    if (!date) return;
    const key = `${item.MediaType}:${item.TmdbId}:${item.SeasonNumber ?? '-'}:${item.EpisodeNumber ?? '-'}`;
    if (seen.has(key)) return;
    seen.add(key);
    dated.push({ item, date, i });
  });
  return dated.sort((a, b) => a.date.getTime() - b.date.getTime() || a.i - b.i).map((x) => x.item);
}

/** RecommendationAggregator.Aggregate (JC/Services/RecommendationAggregator.cs:32-67). */
export function aggregateRecommendations(candidates: CatalogItem[], exclude: Set<string>, max: number): CatalogItem[] {
  const byKey = new Map<string, { item: CatalogItem; count: number; i: number }>();
  candidates.forEach((c, i) => {
    if (!c.MediaType || c.TmdbId <= 0) return;
    const key = `${c.MediaType}:${c.TmdbId}`;
    if (exclude.has(key)) return;
    const existing = byKey.get(key);
    byKey.set(key, existing ? { ...existing, count: existing.count + 1 } : { item: c, count: 1, i });
  });
  if (max <= 0) return [];
  return [...byKey.values()]
    .sort((a, b) => b.count - a.count || b.item.VoteAverage - a.item.VoteAverage || a.i - b.i)
    .slice(0, max)
    .map((v) => v.item);
}

/** SeasonRangeFilter (JC/Services/SeasonRangeFilter.cs:28-60). */
export const seasonRangeActive = (min?: number, max?: number) => min !== undefined || max !== undefined;
export const seasonRangeValid = (min?: number, max?: number) =>
  (min === undefined || min >= 1) && (max === undefined || max >= 1) && !(min !== undefined && max !== undefined && min > max);

export interface DiscoverParams extends DiscoverQuery {
  mediaType?: string;
  minSeasons?: number;
  maxSeasons?: number;
  language?: string;
  region?: string;
}

export class CatalogService {
  constructor(
    private readonly tmdb: CachingTmdbClient,
    private readonly index: LibraryIndex,
    private readonly db: Db,
    private readonly restrictions: ContentRestrictionService,
    private readonly structure: SeriesStructure,
    private readonly now: () => Date = () => new Date(),
    /** The shelf a film is filed on (Hooks.routedShelf): none without a brick that files it. */
    private readonly filed: (shelf: MovieShelf) => MovieShelf | null = () => null,
  ) {}

  // ExecuteAsync (:943-967) and the loops after it: filtered, then marked available.
  private async finish(r: ContentRestriction, items: CatalogItem[]): Promise<CatalogItem[]> {
    const kept = isRestricted(r) ? await this.restrictions.filter(r, items) : items;
    for (const item of kept) this.markAvailable(item);
    return kept;
  }

  private markAvailable(item: CatalogItem): void {
    if (item.Shelf) item.Shelf = this.filed(item.Shelf);
    item.JellyfinItemId = this.index.findItemId(item.MediaType, item.TmdbId);
    if (item.SagaPart) {
      // A saga's part: the series' item (the one the member's libraries are checked against), and the episode itself.
      item.EpisodeItemId = item.JellyfinItemId ? this.index.findEpisodeItemId(item.TmdbId, item.SeasonNumber ?? null, item.EpisodeNumber ?? null) : null;
      item.Available = item.EpisodeItemId !== null;
      return;
    }
    item.Available = item.JellyfinItemId !== null;
  }

  /** Trending (:88-110): a child gets a certified movie discovery instead. */
  async trending(r: ContentRestriction, language: string | undefined, region: string | undefined): Promise<CatalogItem[]> {
    const lang = languageOr(language);
    if (r.childMaxAge !== null) {
      const q: DiscoverQuery = { sortBy: 'popularity', page: 1 };
      this.applyChild(q, r.childMaxAge, region);
      return this.finish(r, parseResults(await this.tmdb.discover('movie', q, lang), 'movie'));
    }
    return this.finish(r, parseResults(await this.tmdb.trending(lang)));
  }

  // ApplyChildFilter (:134-142).
  private applyChild(q: DiscoverQuery, maxAge: number, region: string | null | undefined): void {
    const cert = certificationFor(region, maxAge);
    q.certificationCountry = cert.country;
    q.certificationLte = cert.certification;
  }

  /**
   * Search (:155-197): a person at the top gives their filmography (page 1 only); a child gets nothing. ViewLok's since
   * 21/10/2026: words TMDB knows nothing of are tried again in pieces (queries.ts), each page from the same ones.
   */
  async search(r: ContentRestriction, query: string, language: string | undefined, page: number | undefined): Promise<CatalogItem[]> {
    if (isChild(r)) return [];
    const lang = languageOr(language);
    const pageNumber = page ?? 1;
    for (const words of searchQueries(query)) {
      const first = await this.tmdb.searchFirstPage(words, lang);
      if (!Array.isArray(first.results) || first.results.length === 0) continue;
      const personId = parseTopPersonId(first);
      if (personId !== null) {
        return this.finish(r, pageNumber <= 1 ? parseCombinedCredits(await this.tmdb.personCombinedCredits(personId, lang), PERSON_FILMOGRAPHY_MAX) : []);
      }
      const { items, sagas } = await this.withSagaParts(parseResults(await this.tmdb.search(words, lang, pageNumber)), words, lang);
      const kept = await this.finish(r, items);
      for (const saga of sagas) this.markTwin(saga.film, this.completeSeries(saga.show.TmdbId, saga.parts));
      return kept;
    }
    return [];
  }

  /**
   * ViewLok only (21/10/2026, sagas.ts): each part of a saga of films the words concern, a card after the series'; after
   * the film's when the words found the film alone, its series then looked up by its name (TWIN_LOOKUPS films at most);
   * the twin long enough for the parts (cutInParts, its details asked). A lookup that fails leaves the page as it was.
   * The sagas found are given too, each with its parts.
   */
  private async withSagaParts(items: CatalogItem[], words: string, lang: string): Promise<{ items: CatalogItem[]; sagas: { film: CatalogItem; show: CatalogItem; parts: Episode[] }[] }> {
    const films = items.filter((i) => i.MediaType === 'movie');
    const sagas = new Map<number, { show: CatalogItem; film: CatalogItem; after: CatalogItem }>();
    for (const show of items) {
      const film = show.MediaType === 'tv' ? films.find((f) => twins(f, show)) : undefined;
      if (film) sagas.set(show.TmdbId, { show, film, after: show });
    }
    const paired = new Set([...sagas.values()].map((s) => s.film));
    const alone = films.filter((f) => !paired.has(f) && !concerns(words, [f.Title, f.OriginalTitle])).slice(0, TWIN_LOOKUPS);
    await Promise.all(alone.map(async (film) => {
      try {
        const show = parseResults(await this.tmdb.searchFirstPage(film.Title, lang)).find((s) => twins(film, s));
        if (show && !sagas.has(show.TmdbId)) sagas.set(show.TmdbId, { show, film, after: film });
      } catch {
        // No series found: the film alone.
      }
    }));
    if (sagas.size === 0) return { items, sagas: [] };
    const after = new Map<CatalogItem, CatalogItem[]>();
    const found: { film: CatalogItem; show: CatalogItem; parts: Episode[] }[] = [];
    await Promise.all([...sagas.values()].map(async (saga) => {
      try {
        const parts = await this.sagaParts(saga.show.TmdbId, lang);
        if (!parts || !cutInParts(await this.filmRuntime(saga.film.TmdbId), parts.length)) return;
        found.push({ film: saga.film, show: saga.show, parts });
        const cards = partsConcerned(words, saga.show, saga.film, parts).map((p) => partItem(saga.show, p));
        if (cards.length) after.set(saga.after, [...(after.get(saga.after) ?? []), ...cards]);
      } catch {
        // Its episodes unknown: the series' card alone.
      }
    }));
    return { items: items.flatMap((i) => [i, ...(after.get(i) ?? [])]), sagas: found };
  }

  /** The series' item when the library holds it with every one of these parts; null else. */
  private completeSeries(showId: number, parts: readonly Episode[]): string | null {
    const id = this.index.findItemId('tv', showId);
    if (!id || parts.length === 0) return null;
    const present = new Set(this.index.listEpisodeKeys(showId).map((k) => `${k.season}:${k.episode}`));
    return parts.every((p) => present.has(`${p.SeasonNumber}:${p.EpisodeNumber}`)) ? id : null;
  }

  /**
   * ViewLok only (21/10/2026, sagas.ts): a film not on ViewLok itself whose twin series is there whole (« La Révolution
   * française », kept as the series' two parts) reads as on ViewLok, and leads to the series.
   */
  private markTwin(film: CatalogItem, seriesItemId: string | null): void {
    if (film.Available || !seriesItemId) return;
    film.Available = true;
    film.JellyfinItemId = seriesItemId;
  }

  /** A long film's twin series (sagas.ts), looked up by its name: its item when the library holds all its parts. */
  private async twinSeriesItem(film: CatalogItem, lang: string): Promise<string | null> {
    if ((film.Runtime ?? 0) < TWIN_MIN_RUNTIME) return null;
    try {
      const show = parseResults(await this.tmdb.searchFirstPage(film.Title, lang)).find((s) => twins(film, s));
      if (!show || !this.index.findItemId('tv', show.TmdbId)) return null;
      const parts = await this.sagaParts(show.TmdbId, lang);
      return parts && cutInParts(film.Runtime, parts.length) ? this.completeSeries(show.TmdbId, parts) : null;
    } catch {
      return null;
    }
  }

  /**
   * ViewLok only (22/10/2026, saga-registry.ts): whether a series is a saga of films - its twin film (sagas.ts), looked up
   * by the series' name then its original one, long enough for its parts (cutInParts) - and its parts; null when it is not.
   */
  async sagaOf(showId: number): Promise<{ film: number; parts: { season: number; episode: number }[] } | null> {
    const show = parseDetails(await this.tmdb.details('tv', showId, DEFAULT_LANGUAGE), 'tv');
    if (!show) return null;
    const parts = await this.sagaParts(showId, DEFAULT_LANGUAGE);
    if (!parts) return null;
    for (const name of new Set([show.Title, show.OriginalTitle].filter((n): n is string => !!n))) {
      const film = parseResults(await this.tmdb.searchFirstPage(name, DEFAULT_LANGUAGE)).find((f) => twins(f, show));
      if (!film) continue;
      if (!cutInParts(await this.filmRuntime(film.TmdbId), parts.length)) return null;
      return { film: film.TmdbId, parts: parts.map((p) => ({ season: p.SeasonNumber, episode: p.EpisodeNumber })) };
    }
    return null;
  }

  /** A film's length (TMDB's, minutes), from its details as the registry asks them (cached alike); null unknown. */
  private async filmRuntime(filmId: number): Promise<number | null> {
    return parseDetails(await this.tmdb.details('movie', filmId, DEFAULT_LANGUAGE), 'movie')?.Runtime ?? null;
  }

  /** A saga's parts, its seasons' episodes in order (specials left out); null past MAX_PARTS: a series. */
  private async sagaParts(showId: number, lang: string): Promise<Episode[] | null> {
    const seasons = (await this.structure.seasons(showId, lang)).filter((s) => s.SeasonNumber > 0);
    if (seasons.reduce((n, s) => n + (s.EpisodeCount ?? 0), 0) > MAX_PARTS) return null;
    const parts = (await Promise.all(seasons.map((s) => this.structure.episodes(showId, s.SeasonNumber, lang)))).flat();
    return parts.length > 0 && parts.length <= MAX_PARTS ? parts : null;
  }

  /**
   * ViewLok only (20/10/2026): a person's page - who they are, and every title of theirs the member may see (a child:
   * those of its age), each with what they did on it; their shorts found by TMDB's Discover (with_people, a runtime of
   * 1 to SHORT_MAX_MINUTES minutes; one call, a failure leaves none marked). Null: TMDB has no such person.
   */
  async person(r: ContentRestriction, personId: number, language: string | undefined): Promise<{ person: Person; credits: PersonCredit[] } | null> {
    const lang = languageOr(language);
    const [json, credits, shortIds] = await Promise.all([this.tmdb.person(personId, lang), this.tmdb.personCombinedCredits(personId, lang), this.shorts(personId, lang)]);
    const person = parsePerson(json);
    if (!person) return null;
    const all = parsePersonCredits(credits).map((c) => (c.MediaType === 'movie' && shortIds.has(c.TmdbId) ? { ...c, Short: true } : c));
    return { person, credits: (await this.finish(r, all)) as PersonCredit[] };
  }

  /** A person's shorts (TMDB's Discover: 20 a page, SHORT_PAGES pages at most); a failure: none known. */
  private async shorts(personId: number, lang: string): Promise<Set<number>> {
    const page = (n: number) => this.tmdb.discover('movie', { withPeople: personId, minRuntime: 1, maxRuntime: SHORT_MAX_MINUTES, sortBy: 'popularity', page: n }, lang);
    try {
      const first = await page(1);
      const pages = Math.min(SHORT_PAGES, Number((first as { total_pages?: unknown }).total_pages) || 1);
      const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2).catch(() => ({}))));
      return new Set([first, ...rest].flatMap((j) => parseResults(j as Record<string, unknown>, 'movie').map((i) => i.TmdbId)));
    } catch {
      return new Set();
    }
  }

  /** Details (:211-255): null when the title is above the member's parental control (404). */
  async details(r: ContentRestriction, mediaType: string, tmdbId: number, language: string | undefined): Promise<CatalogItem | null> {
    const json = await this.tmdb.details(mediaType, tmdbId, languageOr(language));
    const item = parseDetails(json, mediaType, mediaType === 'tv' ? await this.movieGenreNames(languageOr(language)) : undefined);
    if (!item) return null;
    item.TrailerUrl = pickTrailer(json, languageOr(language));
    if (!(await this.restrictions.isAllowed(r, mediaType, tmdbId))) return null;
    this.markAvailable(item);
    if (mediaType === 'movie' && !item.Available) this.markTwin(item, await this.twinSeriesItem(item, languageOr(language)));
    return item;
  }

  /** The films' genres in a language: they name the halves of a show's merged genres (parse.ts, genreNames); none when TMDB cannot say. */
  private async movieGenreNames(language: string): Promise<Map<number, string> | undefined> {
    try {
      return new Map(parseGenres((await this.tmdb.genres('movie', language)).genres).map((g) => [g.Id, g.Name]));
    } catch {
      return undefined;
    }
  }

  /** Collection (:266-276). */
  async collection(r: ContentRestriction, collectionId: number, language: string | undefined): Promise<CatalogItem[]> {
    return this.finish(r, parseCollectionParts(await this.tmdb.collection(collectionId, languageOr(language))));
  }

  /** Related (:290-308): TMDB's recommendations for one title. */
  async related(r: ContentRestriction, mediaType: string, tmdbId: number, language: string | undefined): Promise<CatalogItem[]> {
    return this.finish(r, parseResults(await this.tmdb.recommendations(mediaType, tmdbId, languageOr(language)), mediaType));
  }

  /** Discover (:335-409); the season range is checked by the route (400). */
  async discover(r: ContentRestriction, p: DiscoverParams): Promise<CatalogItem[]> {
    const type = p.mediaType === 'tv' ? 'tv' : 'movie';
    const bySeasons = type === 'tv' && seasonRangeActive(p.minSeasons, p.maxSeasons);
    const q: DiscoverQuery = {
      genres: p.genres, minYear: p.minYear, maxYear: p.maxYear, minRating: p.minRating, maxRating: p.maxRating, sortBy: p.sortBy, page: p.page,
      watchProviders: p.watchProviders, watchRegion: p.watchRegion, originalLanguage: p.originalLanguage, originCountry: p.originCountry, withPeople: p.withPeople,
      minRuntime: p.minRuntime, maxRuntime: p.maxRuntime, withStatus: p.withStatus,
    };
    if (r.childMaxAge !== null) {
      this.applyChild(q, r.childMaxAge, p.region ?? p.watchRegion);
      q.genres = allowedGenres(q.genres);
    }
    const lang = languageOr(p.language);
    const items = parseResults(await this.tmdb.discover(type, q, lang), type);
    // « Spectacles » asked (tmdb.ts, STAND_UP_GENRE: TMDB's stand-up keywords): its films are stand-up shows, which a
    // list cannot tell otherwise.
    if (type === 'movie' && takeStandUp(q.genres).standUp) {
      for (const item of items) item.Shelf = 'standup';
    }
    if (!bySeasons) return this.finish(r, items);
    return this.finish(r, await this.seasonRange(items, p.minSeasons, p.maxSeasons, lang));
  }

  // SeasonRangeFilter.ApplyAsync (:73-106): four lookups at a time, a failed one leaves the show out.
  private async seasonRange(items: CatalogItem[], min: number | undefined, max: number | undefined, lang: string): Promise<CatalogItem[]> {
    if (items.length === 0) return items;
    const keep = new Array<boolean>(items.length).fill(false);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        try {
          const count = parseSeasons(await this.tmdb.show(items[i]!.TmdbId, lang)).filter((s) => s.SeasonNumber > 0).length;
          keep[i] = (min === undefined || count >= min) && (max === undefined || count <= max);
        } catch {
          keep[i] = false;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
    return items.filter((_, i) => keep[i]);
  }

  /** Genres (:421-454): a child does not see Horror. ViewLok's « Spectacles » among them (tmdb.ts, STAND_UP_GENRE). */
  async genres(r: ContentRestriction, mediaType: string, language: string | undefined): Promise<Genre[]> {
    const { genres, movieGenres } = await this.tmdb.genres(mediaType, languageOr(language));
    let list = parseGenres(genres);
    if (mediaType === 'tv') list = mergeTvGenres(list, movieGenres ? parseGenres(movieGenres) : []);
    list = withStandUp(list, languageOr(language));
    return isChild(r) ? visibleGenres(list) : list;
  }

  /** Seasons (:465-486). */
  seasons(tmdbId: number, language: string | undefined): Promise<Season[]> {
    return this.structure.seasons(tmdbId, languageOr(language));
  }

  /** Episodes (:498-520). */
  episodes(tmdbId: number, season: number, language: string | undefined): Promise<Episode[]> {
    return this.structure.episodes(tmdbId, season, languageOr(language));
  }

  /** ViewLok only: the series' item in the library (the one "Disponible" points to), if any. */
  seriesItemId(tmdbId: number): string | null {
    return this.index.findItemId('tv', tmdbId);
  }

  /** ViewLok only: the series' episodes in the library, as (season, episode); one season's, or all. */
  episodesPresent(tmdbId: number, season: number | null = null): { season: number; episode: number }[] {
    return this.index.listEpisodeKeys(tmdbId, season);
  }

  /** Providers (:533-564): the region's platforms, US by default. */
  async providers(mediaType: string, region: string | undefined, language: string | undefined): Promise<WatchProvider[]> {
    const watchRegion = region === undefined || !region.trim() ? 'US' : region;
    return parseWatchProviders(await this.tmdb.watchProviders(mediaType, watchRegion, languageOr(language)));
  }

  /**
   * Calendar (:581-649): with from and to, movie releases in the member's region and five more,
   * plus the episodes of the shows they follow (unless a language or country filter is set);
   * without, what TMDB lists as upcoming and on the air from today.
   */
  async calendar(r: ContentRestriction, userId: string, p: { language?: string; region?: string; from?: string; to?: string; originalLanguage?: string; originCountry?: string }): Promise<CatalogItem[]> {
    const lang = languageOr(p.language);
    const watchRegion = p.region === undefined || !p.region.trim() ? 'US' : p.region;
    const useRange = !!p.from?.trim() && !!p.to?.trim();
    const hasFilter = !!p.originalLanguage?.trim() || !!p.originCountry?.trim();
    let ordered: CatalogItem[];
    if (useRange) {
      const items: CatalogItem[] = [];
      for (const regionCode of calendarRegions(watchRegion)) {
        items.push(...parseResults(await this.tmdb.releases('movie', p.from!, p.to!, regionCode, lang, p.originalLanguage ?? null, p.originCountry ?? null, 1), 'movie'));
      }
      if (!hasFilter) items.push(...(await this.followedEpisodes(userId, p.from!, p.to!, lang)));
      ordered = orderByDate(items);
    } else {
      const movies = parseResults(await this.tmdb.upcoming('movie', watchRegion, lang), 'movie');
      const shows = parseResults(await this.tmdb.upcoming('tv', watchRegion, lang), 'tv');
      ordered = orderUpcoming([...movies, ...shows], this.now());
    }
    ordered = this.requestedMarkers(ordered, useRange ? p.from! : null, useRange ? p.to! : null);
    ordered = isRestricted(r) ? await this.restrictions.filter(r, ordered) : ordered;
    for (const item of ordered) this.markAvailable(item);
    return ordered;
  }

  // BuildFollowedEpisodesAsync (:853-920): requested and watch-listed shows, 40 at most, latest season.
  private async followedEpisodes(userId: string, from: string, to: string, lang: string): Promise<CatalogItem[]> {
    const fromDate = parseReleaseDate(from);
    const toDate = parseReleaseDate(to);
    if (!fromDate || !toDate) return [];
    const requested = this.db.prepare("SELECT tmdb_id, title, poster_path FROM requests WHERE user_id = ? AND media_type = 'tv' ORDER BY requested_at DESC, rowid").all(userId) as { tmdb_id: number; title: string; poster_path: string | null }[];
    const listed = this.db.prepare("SELECT tmdb_id, title, poster_path FROM watchlist WHERE user_id = ? AND media_type = 'tv' ORDER BY added_at DESC, rowid").all(userId) as { tmdb_id: number; title: string; poster_path: string | null }[];
    const shows: { tmdb_id: number; title: string; poster_path: string | null }[] = [];
    for (const s of [...requested, ...listed]) if (!shows.some((x) => x.tmdb_id === s.tmdb_id)) shows.push(s);

    const result: CatalogItem[] = [];
    for (const show of shows.slice(0, MAX_FOLLOWED_SHOWS)) {
      try {
        const seasons = parseSeasons(await this.tmdb.show(show.tmdb_id, lang));
        const latest = seasons.filter((s) => s.SeasonNumber > 0).sort((a, b) => b.SeasonNumber - a.SeasonNumber)[0];
        if (!latest) continue;
        for (const ep of parseEpisodes(await this.tmdb.seasonEpisodes(show.tmdb_id, latest.SeasonNumber, lang))) {
          const air = parseReleaseDate(ep.AirDate);
          if (!air || utcDay(air) < utcDay(fromDate) || utcDay(air) > utcDay(toDate)) continue;
          result.push(newItem({
            TmdbId: show.tmdb_id, MediaType: 'tv', Title: show.title, PosterPath: show.poster_path, ReleaseDate: ep.AirDate,
            SeasonNumber: ep.SeasonNumber, EpisodeNumber: ep.EpisodeNumber, EpisodeName: ep.Name,
          }));
        }
      } catch (err) {
        // Only TMDB's HTTP failures are skipped (:913-916); a missing key fails the calendar.
        if ((err as { kind?: string }).kind !== 'unavailable') throw err;
      }
    }
    return result;
  }

  /**
   * ApplyRequestedMarkersAsync (:786-848): Requested when anyone's request is pending or approved;
   * with a period, an entry for each such request whose desired date falls after today within it.
   */
  requestedMarkers(items: CatalogItem[], from: string | null, to: string | null): CatalogItem[] {
    const active = this.db.prepare("SELECT media_type, tmdb_id, title, poster_path, desired_at FROM requests WHERE status IN ('Pending', 'Approved') ORDER BY requested_at DESC, rowid").all() as {
      media_type: string; tmdb_id: number; title: string; poster_path: string | null; desired_at: string | null;
    }[];
    const keys = new Set(active.map((r) => `${r.media_type}:${r.tmdb_id}`));
    const list = [...items];
    for (const item of list) item.Requested = keys.has(`${item.MediaType}:${item.TmdbId}`);

    const fromDate = from === null ? null : parseReleaseDate(from);
    const toDate = to === null ? null : parseReleaseDate(to);
    if (!fromDate || !toDate) return list;
    const existing = new Set(list.map((i) => `${i.MediaType}:${i.TmdbId}:${i.ReleaseDate ?? ''}`));
    const today = utcDay(this.now());
    let added = false;
    for (const r of active) {
      if (!r.desired_at) continue;
      const day = utcDay(new Date(r.desired_at));
      if (day <= today || day < utcDay(fromDate) || day > utcDay(toDate)) continue;
      const iso = isoDay(new Date(day));
      const key = `${r.media_type}:${r.tmdb_id}:${iso}`;
      if (existing.has(key)) continue;
      existing.add(key);
      list.push(newItem({ TmdbId: r.tmdb_id, MediaType: r.media_type, Title: r.title, PosterPath: r.poster_path, ReleaseDate: iso, Requested: true }));
      added = true;
    }
    return added ? orderByDate(list) : list;
  }

  /**
   * Recommendations (:660-717): seeded by the member's watchlist then requests (any status) and, ViewLok's since
   * 15/10/2026, by their likes (social/likes.ts), taken in turn with those (a like, then the watchlist's or a
   * request's, …), twelve at most; never the seeds themselves nor anything else liked, listed or requested.
   */
  async recommendations(r: ContentRestriction, userId: string, language: string | undefined, liked: readonly { mediaType: string; tmdbId: number }[] = []): Promise<CatalogItem[]> {
    const lang = languageOr(language);
    const listed = this.db.prepare('SELECT media_type, tmdb_id FROM watchlist WHERE user_id = ? ORDER BY added_at DESC, rowid').all(userId) as { media_type: string; tmdb_id: number }[];
    const requested = this.db.prepare('SELECT media_type, tmdb_id FROM requests WHERE user_id = ? ORDER BY requested_at DESC, rowid').all(userId) as { media_type: string; tmdb_id: number }[];
    const exclude = new Set<string>();
    // Each source once per title, in its order: the likes, and JellyCrowd's (the watchlist, then the requests).
    const distinct = (list: { mediaType: string; tmdbId: number }[]) => {
      const out: { mediaType: string; tmdbId: number }[] = [];
      for (const k of list) {
        if (k.mediaType !== 'movie' && k.mediaType !== 'tv') continue;
        const key = `${k.mediaType}:${k.tmdbId}`;
        if (exclude.has(key)) continue;
        exclude.add(key);
        out.push(k);
      }
      return out;
    };
    const likes = distinct([...liked]);
    const crowd = distinct([...listed, ...requested].map((k) => ({ mediaType: k.media_type, tmdbId: k.tmdb_id })));
    const seeds: { mediaType: string; tmdbId: number }[] = [];
    for (let i = 0; i < Math.max(likes.length, crowd.length); i++) {
      if (likes[i]) seeds.push(likes[i]!);
      if (crowd[i]) seeds.push(crowd[i]!);
    }
    const candidates: CatalogItem[] = [];
    for (const seed of seeds.slice(0, MAX_RECOMMENDATION_SEEDS)) {
      candidates.push(...parseResults(await this.tmdb.recommendations(seed.mediaType, seed.tmdbId, lang), seed.mediaType));
    }
    return this.finish(r, aggregateRecommendations(candidates, exclude, MAX_RECOMMENDATIONS));
  }

  /**
   * Popular (:729-777): the titles the most distinct members asked for, then by TMDB id; `limit` from 1
   * to 30 (12 by default). Refused requests no longer count (decided 02/10/2026; JellyCrowd counted them).
   */
  async popular(r: ContentRestriction, language: string | undefined, limit: number | undefined): Promise<CatalogItem[]> {
    const take = Math.min(30, Math.max(1, limit ?? 12));
    const lang = languageOr(language);
    const all = this.db.prepare("SELECT media_type, tmdb_id, user_id FROM requests WHERE status <> 'Denied' ORDER BY requested_at DESC, rowid").all() as { media_type: string; tmdb_id: number; user_id: string }[];
    const groups = new Map<string, { tmdbId: number; mediaType: string; users: Set<string>; i: number }>();
    for (const row of all) {
      const key = `${row.tmdb_id}|${row.media_type}`;
      const g = groups.get(key) ?? { tmdbId: row.tmdb_id, mediaType: row.media_type, users: new Set<string>(), i: groups.size };
      g.users.add(row.user_id);
      groups.set(key, g);
    }
    const ranked = [...groups.values()].sort((a, b) => b.users.size - a.users.size || b.tmdbId - a.tmdbId || a.i - b.i).slice(0, take);
    const items: CatalogItem[] = [];
    for (const entry of ranked) {
      const mediaType = entry.mediaType === 'tv' ? 'tv' : 'movie';
      const item = parseDetails(await this.tmdb.details(mediaType, entry.tmdbId, lang), mediaType);
      if (!item) continue;
      this.markAvailable(item);
      items.push(item);
    }
    const marked = this.requestedMarkers(items, null, null);
    return isRestricted(r) ? this.restrictions.filter(r, marked) : marked;
  }
}

// CalendarRegions (:923-938): the member's region first, then FR, ES, IT, GB, US, once each.
function calendarRegions(primary: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const region of [primary, ...EXTRA_CALENDAR_REGIONS]) {
    if (!region.trim() || seen.has(region.toUpperCase())) continue;
    seen.add(region.toUpperCase());
    out.push(region);
  }
  return out;
}
