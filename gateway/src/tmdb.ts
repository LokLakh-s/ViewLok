// TMDB, as JellyCrowd calls it (JC/Services/TmdbClient.cs, commit 69d5fcb): the same v3 calls,
// the API key in the query string, 15 s per call (UpstreamTimeout.cs:28), and a cache with
// the same keys, durations and cap as CachingTmdbClient.cs.
//
// One difference by design: JellyCrowd caches the parsed result, ViewLok caches TMDB's JSON
// answer (under the same keys), parsed when read. Parsing is the catalog's job (step 2 of
// docs/sortie-jellycrowd/README.md); a cached answer is never modified by a reader.

export type MediaType = 'movie' | 'tv';
export type Json = Record<string, unknown>;

/** TMDB serves no page past 500 (it answers 400): past it, an empty page, as JellyCrowd 1.7's MaxResultPage. */
export const MAX_RESULT_PAGE = 500;
const pastTheLastPage = (page: number) => ({ page, results: [], total_pages: MAX_RESULT_PAGE, total_results: 0 });

export class TmdbError extends Error {
  /**
   * @param kind  not_configured: no API key (JellyCrowd: InvalidOperationException, TmdbClient.cs:350-354);
   *              unavailable: no answer in time, a network error, or a non-2xx status
   *              (HttpRequestException). Both are a 503 for the members (2-membres.md §1.1).
   */
  constructor(message: string, readonly kind: 'not_configured' | 'unavailable', readonly status: number | null = null) {
    super(message);
    this.name = 'TmdbError';
  }
}

/** Discover filters (JC/Models/DiscoverQuery.cs). */
export interface DiscoverQuery {
  genres?: string | null;
  minYear?: number | null;
  maxYear?: number | null;
  minRating?: number | null;
  maxRating?: number | null;
  sortBy?: string | null;
  page?: number | null;
  watchProviders?: string | null;
  watchRegion?: string | null;
  originalLanguage?: string | null;
  originCountry?: string | null;
  withPeople?: number | null;
  certificationCountry?: string | null;
  certificationLte?: string | null;
  /** ViewLok only (asked 15/10/2026): a film's length in minutes (TMDB's with_runtime), movies only. */
  minRuntime?: number | null;
  maxRuntime?: number | null;
  /** ViewLok only: TMDB's with_status for shows ("0|3", "|" for any of them). */
  withStatus?: string | null;
}

const BASE_URL = 'https://api.themoviedb.org/3';
const TIMEOUT_MS = 15_000;

/**
 * ViewLok's own genre « Spectacles » (27/10/2026: stand-up shows in the catalogue): TMDB has no such genre, only the
 * keywords "stand-up comedy" (9716) and "one-man show" (6656), asked as any of them. Its id is the first keyword's,
 * which no TMDB genre has. Few of these shows have many votes (the French ones least): asked alone, the threshold
 * falls to STAND_UP_MIN_VOTES.
 */
export const STAND_UP_GENRE = 9716;
const STAND_UP_KEYWORDS = '9716|6656';
const MIN_VOTES = 50;
const STAND_UP_MIN_VOTES = 5;

/** The genres asked without « Spectacles », and whether it was. */
export function takeStandUp(genres: string | null | undefined): { genres: string | null; standUp: boolean } {
  const ids = (genres ?? '').split(',').map((g) => g.trim()).filter(Boolean);
  const rest = ids.filter((g) => g !== String(STAND_UP_GENRE));
  return { genres: rest.length ? rest.join(',') : null, standUp: rest.length < ids.length };
}

// On shows, Horror and Thriller are keywords, not genres (JC/Services/TvKeywordGenres.cs:9-13).
const TV_KEYWORD_GENRES: readonly { genreId: string; keywordId: string }[] = [
  { genreId: '27', keywordId: '315058' },
  { genreId: '53', keywordId: '316362' },
];

/**
 * TMDB merges genres on shows that films have apart: "Sci-Fi & Fantasy" (10765) and "Action & Adventure" (10759). ViewLok's
 * catalogue has them apart (asked 20/10/2026, as its library since 0.37.0), under the films' ids: science fiction (878)
 * and fantasy (14), action (28) and adventure (12). The second of each pair is the merged genre with one of its keywords
 * (fantasy, magic, dragon…; adventure, quest, pirate…), the first the merged genre with none of them: TMDB's keywords are
 * too sparse on shows to ask for the first by its own (44 shows have "science fiction" of the 1 923 of the merged genre,
 * 20/10/2026), and this way no show of a merged genre is left out of both halves.
 */
export interface MergedTvGenre {
  merged: number;
  first: number;
  second: number;
  /** The keywords that make a show of the merged genre the second half. */
  keywords: readonly number[];
}

export const MERGED_TV_GENRES: readonly MergedTvGenre[] = [
  {
    merged: 10765, first: 878, second: 14,
    keywords: [
      293198, // fantasy
      2343, // magic
      12554, // dragon
      177912, // wizard
      616, // witch
      5147, // sorcery
      6152, // supernatural
      3133, // vampire
      3205, // fairy tale
      2035, // mythology
      15001, // demon
      162846, // ghost
      234213, // sword and sorcery
      211227, // high fantasy
      177895, // dark fantasy
      237451, // isekai
      170362, // fantasy world
      12564, // werewolf
      603, // elves
    ],
  },
  {
    merged: 10759, first: 28, second: 12,
    keywords: [
      322942, // adventure
      207372, // quest
      6956, // treasure hunt
      1454, // treasure
      189092, // journey
      4759, // exploration
      1963, // expedition
      12988, // pirate
      10349, // survival
      10787, // jungle
      2041, // island
      7312, // road trip
      9935, // travel
      157186, // swashbuckler
      175428, // adventurer
      320073, // adventures
      204975, // lost world
      208649, // sea adventure
      2580, // shipwreck
    ],
  },
];

/**
 * Splits genre ids into TMDB genres and the keywords that stand for them on shows (TvKeywordGenres.Split), the merged
 * genres' halves apart (above): `keywords` all wanted (a comma) or any of them (a pipe), `withoutKeywords` none. Both
 * halves asked: the merged genre itself. TMDB cannot ask for "all of" and "any of" together, nor for two "any of": a
 * second half that would need it (with Horror or Thriller, or with the other pair's second half) is then its merged
 * genre.
 */
export function splitTvGenres(genres: string | null | undefined): { genres: string | null; keywords: string | null; withoutKeywords: string | null } {
  if (!genres || !genres.trim()) return { genres: null, keywords: null, withoutKeywords: null };
  const genreIds: string[] = [];
  const keywordIds: string[] = [];
  const asked = new Set<number>();
  for (const raw of genres.split(',').map((g) => g.trim()).filter(Boolean)) {
    const pair = MERGED_TV_GENRES.find((m) => [m.merged, m.first, m.second].map(String).includes(raw));
    if (pair) {
      if (raw === String(pair.merged)) asked.add(pair.first).add(pair.second);
      else asked.add(Number(raw));
      continue;
    }
    const entry = TV_KEYWORD_GENRES.find((e) => e.genreId === raw);
    if (!entry) genreIds.push(raw);
    else if (!keywordIds.includes(entry.keywordId)) keywordIds.push(entry.keywordId);
  }
  let anyOf: readonly number[] | null = null;
  const without: number[] = [];
  for (const pair of MERGED_TV_GENRES) {
    const first = asked.has(pair.first);
    const second = asked.has(pair.second);
    if (!first && !second) continue;
    genreIds.push(String(pair.merged));
    if (first && !second) without.push(...pair.keywords);
    else if (second && !first && !keywordIds.length && !anyOf) anyOf = pair.keywords;
  }
  const keywords = keywordIds.length ? keywordIds.join(',') : anyOf ? anyOf.join('|') : null;
  return { genres: genreIds.length ? genreIds.join(',') : null, keywords, withoutKeywords: without.length ? without.join(',') : null };
}

// TmdbClient.SortBy (TmdbClient.cs:331-344).
function sortBy(sort: string | null | undefined, isMovie: boolean): string {
  if (sort === 'rating') return 'vote_average.desc';
  if (sort === 'release') return isMovie ? 'primary_release_date.desc' : 'first_air_date.desc';
  return 'popularity.desc';
}

const esc = (value: string | null | undefined) => encodeURIComponent(value ?? '');

// Uri.EscapeDataString leaves A-Z a-z 0-9 - _ . ~ alone and escapes the rest, as
// encodeURIComponent does except for ! ' ( ) *, which .NET escapes too.
const escape = (value: string | null | undefined) =>
  esc(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function ensureMediaType(mediaType: string): asserts mediaType is MediaType {
  if (mediaType !== 'movie' && mediaType !== 'tv') throw new TypeError("Media type must be 'movie' or 'tv'.");
}

export interface TmdbClientOptions {
  /** Read on every call, as JellyCrowd reads its configuration: a new key applies at once. */
  apiKey: () => string;
  baseUrl?: string;
  timeoutMs?: number;
}

/** The TMDB calls of JellyCrowd's TmdbClient, each answering TMDB's JSON. */
export class TmdbClient {
  private readonly base: string;
  private readonly timeoutMs: number;

  constructor(private readonly options: TmdbClientOptions) {
    this.base = (options.baseUrl ?? BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  }

  /** One GET; `path` holds the query string without the key (TmdbClient.GetAsync, :348-365). */
  async get(path: string): Promise<Json> {
    const key = this.options.apiKey() ?? '';
    if (!key.trim()) throw new TmdbError('TMDB API key is not configured.', 'not_configured');
    const separator = path.includes('?') ? '&' : '?';
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.base}${path}${separator}api_key=${escape(key)}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      text = await response.text();
    } catch (err) {
      const reason = (err as Error).name === 'TimeoutError' ? `no answer within ${this.timeoutMs / 1000} s` : 'network error';
      // Never the URL: it holds the key.
      throw new TmdbError(`TMDB is unreachable (${reason})`, 'unavailable');
    }
    if (!response.ok) throw new TmdbError(`TMDB answered HTTP ${response.status}`, 'unavailable', response.status);
    try {
      return JSON.parse(text) as Json;
    } catch {
      throw new TmdbError('TMDB answered something that is not JSON', 'unavailable', response.status);
    }
  }

  // :52-56
  trending(language: string) {
    return this.get(`/trending/all/week?language=${escape(language)}`);
  }

  // :59-68; an empty query is refused (ArgumentException.ThrowIfNullOrWhiteSpace).
  search(query: string, language: string, page: number) {
    if (!query.trim()) throw new TypeError('A search needs a query.');
    const p = page > 0 ? page : 1;
    if (p > MAX_RESULT_PAGE) return Promise.resolve(pastTheLastPage(p));
    return this.get(`/search/multi?query=${escape(query)}&language=${escape(language)}&include_adult=false&page=${p}`);
  }

  /** The first page of a search, whose first result tells whether the query names a person (:71-78). */
  searchFirstPage(query: string, language: string) {
    if (!query.trim()) throw new TypeError('A search needs a query.');
    return this.get(`/search/multi?query=${escape(query)}&language=${escape(language)}&include_adult=false&page=1`);
  }

  // :81-87
  personCombinedCredits(personId: number, language: string) {
    return this.get(`/person/${personId}/combined_credits?language=${escape(language)}`);
  }

  /** ViewLok only (20/10/2026): a person, with their ids elsewhere (Wikidata: their Wikipédia article; catalog/people.ts). */
  person(personId: number, language: string) {
    return this.get(`/person/${personId}?language=${escape(language)}&append_to_response=external_ids`);
  }

  // :90-97
  details(mediaType: string, tmdbId: number, language: string) {
    ensureMediaType(mediaType);
    // ViewLok's own: the videos too (the trailer: asked 02/10/2026), in the reader's language, English or none.
    // A show's keywords too: its "Sci-Fi & Fantasy" told apart (catalog/parse.ts, genreNames); a film's, a stand-up
    // show told apart (catalog/shelves.ts, 15/11/2026).
    const videoLanguages = `${language.split('-')[0]},en,null`;
    const extra = 'external_ids,credits,videos,keywords';
    return this.get(`/${mediaType}/${tmdbId}?language=${escape(language)}&append_to_response=${extra}&include_video_language=${escape(videoLanguages)}`);
  }

  // :100-104
  collection(collectionId: number, language: string) {
    return this.get(`/collection/${collectionId}?language=${escape(language)}`);
  }

  // :107-185
  discover(mediaType: string, q: DiscoverQuery, language: string) {
    ensureMediaType(mediaType);
    const isMovie = mediaType === 'movie';
    // « Spectacles » is keywords (STAND_UP_GENRE): they take the place of any other keyword asked.
    const asked = takeStandUp(q.genres);
    const votes = asked.standUp ? STAND_UP_MIN_VOTES : MIN_VOTES;
    let path = `/discover/${mediaType}?language=${escape(language)}&include_adult=false&vote_count.gte=${votes}&sort_by=${sortBy(q.sortBy, isMovie)}`;
    const split = isMovie ? { genres: asked.genres, keywords: null, withoutKeywords: null } : splitTvGenres(asked.genres);
    const { genres, withoutKeywords } = split;
    const keywords = asked.standUp ? STAND_UP_KEYWORDS : split.keywords;
    if (genres && genres.trim()) path += `&with_genres=${escape(genres)}`;
    if (keywords && keywords.trim()) path += `&with_keywords=${escape(keywords)}`;
    if (withoutKeywords) path += `&without_keywords=${escape(withoutKeywords)}`;
    if (q.minYear != null) path += `&${isMovie ? 'primary_release_date.gte' : 'first_air_date.gte'}=${q.minYear}-01-01`;
    if (q.maxYear != null) path += `&${isMovie ? 'primary_release_date.lte' : 'first_air_date.lte'}=${q.maxYear}-12-31`;
    if (q.minRating != null) path += `&vote_average.gte=${q.minRating}`;
    if (q.maxRating != null) path += `&vote_average.lte=${q.maxRating}`;
    if (q.page != null && q.page > MAX_RESULT_PAGE) return Promise.resolve(pastTheLastPage(q.page));
    path += `&page=${q.page != null && q.page > 0 ? q.page : 1}`;
    if (q.watchProviders?.trim() && q.watchRegion?.trim()) {
      path += `&with_watch_providers=${escape(q.watchProviders)}&watch_region=${escape(q.watchRegion)}`;
    }
    if (q.originalLanguage?.trim()) path += `&with_original_language=${escape(q.originalLanguage)}`;
    if (q.originCountry?.trim()) path += `&with_origin_country=${escape(q.originCountry)}`;
    if (q.withPeople != null && q.withPeople > 0) path += `&with_people=${q.withPeople}`;
    if (isMovie && q.minRuntime != null && q.minRuntime > 0) path += `&with_runtime.gte=${q.minRuntime}`;
    if (isMovie && q.maxRuntime != null && q.maxRuntime > 0) path += `&with_runtime.lte=${q.maxRuntime}`;
    if (!isMovie && q.withStatus?.trim()) path += `&with_status=${escape(q.withStatus)}`;
    // Child age filter, movies only (:176-182).
    if (isMovie && q.certificationCountry?.trim() && q.certificationLte?.trim()) {
      path += `&certification_country=${escape(q.certificationCountry)}&certification.lte=${escape(q.certificationLte)}`;
    }
    return this.get(path);
  }

  /**
   * The genre list (:188-214). For shows, the movie list too, which names the keyword-backed
   * genres; null when it fails (JellyCrowd then falls back to English names, :207-212).
   */
  async genres(mediaType: string, language: string): Promise<{ genres: Json; movieGenres: Json | null }> {
    ensureMediaType(mediaType);
    const genres = await this.get(`/genre/${mediaType}/list?language=${escape(language)}`);
    if (mediaType === 'movie') return { genres, movieGenres: null };
    try {
      return { genres, movieGenres: await this.get(`/genre/movie/list?language=${escape(language)}`) };
    } catch (err) {
      // Only an HTTP failure falls back (HttpRequestException); a missing key cannot happen here.
      if (err instanceof TmdbError && err.kind === 'unavailable') return { genres, movieGenres: null };
      throw err;
    }
  }

  // :217-225
  watchProviders(mediaType: string, region: string, language: string) {
    ensureMediaType(mediaType);
    return this.get(`/watch/providers/${mediaType}?watch_region=${escape(region)}&language=${escape(language)}`);
  }

  /** A show with its seasons (:228-233). */
  show(tmdbId: number, language: string) {
    return this.get(`/tv/${tmdbId}?language=${escape(language)}`);
  }

  /** A show's names, creators and TVDB id (JellyCrowd 1.8's GetShowLinksAsync): its family is looked for by them. */
  showLinks(tmdbId: number) {
    return this.get(`/tv/${tmdbId}?language=en-US&append_to_response=external_ids`);
  }

  /** Shows by name, the first page, in English (JellyCrowd 1.8's SearchShowsAsync). */
  searchShows(query: string) {
    if (!query.trim()) throw new TypeError('A search needs a query.');
    return this.get(`/search/tv?query=${escape(query)}&language=en-US&include_adult=false&page=1`);
  }

  /** A movie's status and its release dates in every country (JellyCrowd 1.7's GetMovieReleaseAsync). */
  movieRelease(tmdbId: number) {
    return this.get(`/movie/${tmdbId}?append_to_response=release_dates`);
  }

  /** The titles TMDB knows under another site's id (GET /find/{id}; source: imdb_id, tvdb_id): ViewLok's own, identity.ts. */
  findByExternalId(id: string, source: 'imdb_id' | 'tvdb_id') {
    return this.get(`/find/${escape(id)}?external_source=${source}`);
  }

  // :236-241
  tvExternalIds(tmdbId: number) {
    return this.get(`/tv/${tmdbId}/external_ids`);
  }

  // :244-251
  certifications(mediaType: string, tmdbId: number) {
    return this.get(mediaType === 'movie' ? `/movie/${tmdbId}/release_dates` : `/tv/${tmdbId}/content_ratings`);
  }

  // :254-263
  upcoming(mediaType: string, region: string, language: string) {
    ensureMediaType(mediaType);
    return this.get(mediaType === 'movie'
      ? `/movie/upcoming?language=${escape(language)}&region=${escape(region)}&page=1`
      : `/tv/on_the_air?language=${escape(language)}&page=1`);
  }

  // :266-301
  releases(mediaType: string, fromDate: string, toDate: string, region: string, language: string, originalLanguage: string | null, originCountry: string | null, page: number) {
    ensureMediaType(mediaType);
    const isMovie = mediaType === 'movie';
    const field = isMovie ? 'primary_release_date' : 'first_air_date';
    if (page > MAX_RESULT_PAGE) return Promise.resolve(pastTheLastPage(page));
    let path = `/discover/${mediaType}?language=${escape(language)}&include_adult=false&sort_by=popularity.desc`
      + `&${field}.gte=${escape(fromDate)}&${field}.lte=${escape(toDate)}&page=${page > 0 ? page : 1}`;
    if (isMovie && region.trim()) path += `&region=${escape(region)}`;
    if (originalLanguage?.trim()) path += `&with_original_language=${escape(originalLanguage)}`;
    if (originCountry?.trim()) path += `&with_origin_country=${escape(originCountry)}`;
    return this.get(path);
  }

  // :304-310
  seasonEpisodes(tmdbId: number, seasonNumber: number, language: string) {
    return this.get(`/tv/${tmdbId}/season/${seasonNumber}?language=${escape(language)}`);
  }

  /** A show's pictures in some languages ("fr,en,null"): ViewLok's own, library/mapped-cards.ts. */
  tvImages(tmdbId: number, languages: string) {
    return this.get(`/tv/${tmdbId}/images?include_image_language=${escape(languages)}`);
  }

  // :313-320
  recommendations(mediaType: string, tmdbId: number, language: string) {
    ensureMediaType(mediaType);
    return this.get(`/${mediaType}/${tmdbId}/recommendations?language=${escape(language)}&page=1`);
  }
}

// CachingTmdbClient.cs:19-25.
export const CACHE_MAX_ENTRIES = 1000;
export const SHORT_TTL_MS = 12 * 3600_000; // catalog lists and details
export const LONG_TTL_MS = 24 * 3600_000;  // genres, platforms, collections, TVDB ids, certifications

/** CachingTmdbClient.Key: the parts joined by "|", null as empty. */
const key = (...parts: unknown[]) => parts.map((p) => (p === null || p === undefined ? '' : String(p))).join('|');

/**
 * The TMDB client behind JellyCrowd's cache (CachingTmdbClient.cs): in memory, at most 1 000
 * entries; when full, expired entries are purged, and if it is still full the answer is not
 * kept (:130-151). Failures are never cached. Concurrent misses each call TMDB, as there.
 */
export class CachingTmdbClient {
  private readonly cache = new Map<string, { expiry: number; value: unknown }>();

  constructor(readonly inner: TmdbClient, private readonly now: () => number = Date.now) {}

  get size(): number {
    return this.cache.size;
  }

  private async getOrAdd<T>(cacheKey: string, ttlMs: number, factory: () => Promise<T>): Promise<T> {
    const entry = this.cache.get(cacheKey);
    if (entry && entry.expiry > this.now()) return entry.value as T;
    const value = await factory();
    this.store(cacheKey, { expiry: this.now() + ttlMs, value });
    return value;
  }

  private store(cacheKey: string, entry: { expiry: number; value: unknown }): void {
    if (this.cache.size >= CACHE_MAX_ENTRIES) {
      const now = this.now();
      for (const [k, v] of this.cache) if (v.expiry <= now) this.cache.delete(k);
      if (this.cache.size >= CACHE_MAX_ENTRIES) return;
    }
    this.cache.set(cacheKey, entry);
  }

  trending(language: string) {
    return this.getOrAdd(`trending|${language}`, SHORT_TTL_MS, () => this.inner.trending(language));
  }

  search(query: string, language: string, page: number) {
    return this.getOrAdd(key('search', query, language, page), SHORT_TTL_MS, () => this.inner.search(query, language, page));
  }

  searchFirstPage(query: string, language: string) {
    return this.getOrAdd(key('topperson', query, language), SHORT_TTL_MS, () => this.inner.searchFirstPage(query, language));
  }

  personCombinedCredits(personId: number, language: string) {
    return this.getOrAdd(key('filmography', personId, language), SHORT_TTL_MS, () => this.inner.personCombinedCredits(personId, language));
  }

  person(personId: number, language: string) {
    return this.getOrAdd(key('person', personId, language), LONG_TTL_MS, () => this.inner.person(personId, language));
  }

  showLinks(tmdbId: number) {
    return this.getOrAdd(key('showlinks', tmdbId), SHORT_TTL_MS, () => this.inner.showLinks(tmdbId));
  }

  searchShows(query: string) {
    return this.getOrAdd(key('searchtv', query), SHORT_TTL_MS, () => this.inner.searchShows(query));
  }

  movieRelease(tmdbId: number) {
    return this.getOrAdd(key('movierelease', tmdbId), SHORT_TTL_MS, () => this.inner.movieRelease(tmdbId));
  }

  details(mediaType: string, tmdbId: number, language: string) {
    return this.getOrAdd(key('details', mediaType, tmdbId, language), SHORT_TTL_MS, () => this.inner.details(mediaType, tmdbId, language));
  }

  tvImages(tmdbId: number, languages: string) {
    return this.getOrAdd(key('tvimages', tmdbId, languages), SHORT_TTL_MS, () => this.inner.tvImages(tmdbId, languages));
  }

  collection(collectionId: number, language: string) {
    return this.getOrAdd(key('collection', collectionId, language), LONG_TTL_MS, () => this.inner.collection(collectionId, language));
  }

  /** Every filter that changes the results is in the key, WithPeople included (CachingTmdbClient.cs:53-58). */
  discover(mediaType: string, q: DiscoverQuery, language: string) {
    const cacheKey = key('discover', mediaType, language, q.genres ?? '-', q.minYear, q.maxYear, q.minRating, q.maxRating, q.sortBy ?? '-', q.page,
      q.watchProviders ?? '-', q.watchRegion ?? '-', q.originalLanguage ?? '-', q.originCountry ?? '-', q.withPeople, q.certificationCountry ?? '-', q.certificationLte ?? '-',
      q.minRuntime, q.maxRuntime, q.withStatus ?? '-');
    return this.getOrAdd(cacheKey, SHORT_TTL_MS, () => this.inner.discover(mediaType, q, language));
  }

  genres(mediaType: string, language: string) {
    return this.getOrAdd(key('genres', mediaType, language), LONG_TTL_MS, () => this.inner.genres(mediaType, language));
  }

  watchProviders(mediaType: string, region: string, language: string) {
    return this.getOrAdd(key('providers', mediaType, region, language), LONG_TTL_MS, () => this.inner.watchProviders(mediaType, region, language));
  }

  show(tmdbId: number, language: string) {
    return this.getOrAdd(key('seasons', tmdbId, language), SHORT_TTL_MS, () => this.inner.show(tmdbId, language));
  }

  tvExternalIds(tmdbId: number) {
    return this.getOrAdd(key('tvdb', tmdbId), LONG_TTL_MS, () => this.inner.tvExternalIds(tmdbId));
  }

  findByExternalId(id: string, source: 'imdb_id' | 'tvdb_id') {
    return this.getOrAdd(key('find', source, id), LONG_TTL_MS, () => this.inner.findByExternalId(id, source));
  }

  certifications(mediaType: string, tmdbId: number) {
    return this.getOrAdd(key('certs', mediaType, tmdbId), LONG_TTL_MS, () => this.inner.certifications(mediaType, tmdbId));
  }

  upcoming(mediaType: string, region: string, language: string) {
    return this.getOrAdd(key('upcoming', mediaType, region, language), SHORT_TTL_MS, () => this.inner.upcoming(mediaType, region, language));
  }

  releases(mediaType: string, fromDate: string, toDate: string, region: string, language: string, originalLanguage: string | null, originCountry: string | null, page: number) {
    const cacheKey = key('releases', mediaType, fromDate, toDate, region, language, originalLanguage ?? '-', originCountry ?? '-', page);
    return this.getOrAdd(cacheKey, SHORT_TTL_MS, () => this.inner.releases(mediaType, fromDate, toDate, region, language, originalLanguage, originCountry, page));
  }

  seasonEpisodes(tmdbId: number, seasonNumber: number, language: string) {
    return this.getOrAdd(key('episodes', tmdbId, seasonNumber, language), SHORT_TTL_MS, () => this.inner.seasonEpisodes(tmdbId, seasonNumber, language));
  }

  recommendations(mediaType: string, tmdbId: number, language: string) {
    return this.getOrAdd(key('recommend', mediaType, tmdbId, language), SHORT_TTL_MS, () => this.inner.recommendations(mediaType, tmdbId, language));
  }
}
