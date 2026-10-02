// TMDB's JSON as JellyCrowd's catalog shows it: a port of JC/Services/TmdbResponseParser.cs
// (line references below) over the answers tmdb.ts caches. The objects keep the property order
// of JC/Models/*.cs, which is the order JellyCrowd's JSON has.

import { MERGED_TV_GENRES, STAND_UP_GENRE } from '../tmdb.js';
import { tmdbShelf, type MovieShelf } from './shelves.js';

type Json = Record<string, unknown>;

/** JC/Models/CastMember.cs */
export interface CastMember {
  Id: number;
  Name: string;
  Character: string;
  ProfilePath?: string | null;
}

/** JC/Models/CatalogItem.cs */
export interface CatalogItem {
  TmdbId: number;
  MediaType: string;
  Title: string;
  Overview?: string | null;
  PosterPath?: string | null;
  BackdropPath?: string | null;
  ReleaseDate?: string | null;
  VoteAverage: number;
  Available: boolean;
  JellyfinItemId?: string | null;
  Genres: string[];
  Cast: CastMember[];
  Directors: CastMember[];
  Writers: CastMember[];
  OriginalTitle?: string | null;
  OriginalLanguage?: string | null;
  Runtime?: number | null;
  ImdbId?: string | null;
  CollectionId?: number | null;
  SeasonNumber?: number | null;
  EpisodeNumber?: number | null;
  EpisodeName?: string | null;
  Requested: boolean;
  /** ViewLok's own (Details only): the title's trailer on YouTube. */
  TrailerUrl?: string | null;
  /** ViewLok's own (Search, 21/10/2026): one part of a saga of films TMDB lists as a series (sagas.ts)… */
  SagaPart?: boolean;
  /** …and its episode in the library, if there (JellyfinItemId stays the series'). */
  EpisodeItemId?: string | null;
  /** ViewLok's own (15/11/2026, shelves.ts): a film filed in Documentaires or Humoristes; null: a film's library. */
  Shelf?: MovieShelf | null;
}

/**
 * The trailer of a title's details (append_to_response=videos): a YouTube trailer, official first, in the reader's
 * language, else in English, else any; null when there is none.
 */
export function pickTrailer(json: unknown, language: string): string | null {
  const results = (json as { videos?: { results?: unknown } } | null)?.videos?.results;
  if (!Array.isArray(results)) return null;
  const lang = language.split('-')[0]!.toLowerCase();
  const trailers = results.filter((v): v is { key: string; site: string; type: string; official?: boolean; iso_639_1?: string | null } =>
    typeof v === 'object' && v !== null && (v as { site?: unknown }).site === 'YouTube' && (v as { type?: unknown }).type === 'Trailer'
    && typeof (v as { key?: unknown }).key === 'string' && /^[\w-]{6,20}$/.test((v as { key: string }).key));
  const rank = (v: (typeof trailers)[number]) => (v.iso_639_1 === lang ? 0 : v.iso_639_1 === 'en' ? 2 : 4) + (v.official ? 0 : 1);
  const best = [...trailers].sort((a, b) => rank(a) - rank(b))[0];
  return best ? `https://www.youtube.com/watch?v=${best.key}` : null;
}

/** JC/Models/Genre.cs, Season.cs, Episode.cs, WatchProvider.cs */
export interface Genre { Id: number; Name: string }
export interface Season {
  SeasonNumber: number;
  Name: string;
  EpisodeCount?: number | null;
  /** ViewLok only: the season's first air date ("yyyy-MM-dd"). */
  AirDate?: string | null;
  /** ViewLok only: its episodes out so far, from the show's last episode aired; null when TMDB does not say. */
  AiredEpisodes?: number | null;
  /** ViewLok only: its episodes in the library, as the member sees it (routes.ts). */
  PresentEpisodes?: number;
}
export interface Episode {
  SeasonNumber: number;
  EpisodeNumber: number;
  Name: string;
  AirDate?: string | null;
  StillPath?: string | null;
  /** ViewLok only: in the library, as the member sees it (routes.ts). */
  Available?: boolean;
}
export interface WatchProvider { Id: number; Name: string; LogoPath?: string | null; DisplayPriority: number }

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// GetString (:609-618): a JSON string, empty read as absent.
function str(e: unknown, p: string): string | null {
  const v = isObject(e) ? e[p] : undefined;
  return typeof v === 'string' && v.length > 0 ? v : null;
}

// GetInt (:620-628): a JSON number that is an Int32, else 0.
function int(e: unknown, p: string): number {
  const v = isObject(e) ? e[p] : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v >= -(2 ** 31) && v < 2 ** 31 ? v : 0;
}

// GetDouble (:630-638).
function dbl(e: unknown, p: string): number {
  const v = isObject(e) ? e[p] : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function newItem(fields: Partial<CatalogItem> & Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title'>): CatalogItem {
  return {
    TmdbId: fields.TmdbId, MediaType: fields.MediaType, Title: fields.Title, Overview: fields.Overview ?? null,
    PosterPath: fields.PosterPath ?? null, BackdropPath: fields.BackdropPath ?? null, ReleaseDate: fields.ReleaseDate ?? null,
    VoteAverage: fields.VoteAverage ?? 0, Available: fields.Available ?? false, JellyfinItemId: fields.JellyfinItemId ?? null,
    Genres: fields.Genres ?? [], Cast: fields.Cast ?? [], Directors: fields.Directors ?? [], Writers: fields.Writers ?? [],
    OriginalTitle: fields.OriginalTitle ?? null, OriginalLanguage: fields.OriginalLanguage ?? null, Runtime: fields.Runtime ?? null,
    ImdbId: fields.ImdbId ?? null, CollectionId: fields.CollectionId ?? null, SeasonNumber: fields.SeasonNumber ?? null,
    EpisodeNumber: fields.EpisodeNumber ?? null, EpisodeName: fields.EpisodeName ?? null, Requested: fields.Requested ?? false,
  };
}

// ParseElement (:209-243): people and anything not a movie or show are left out.
function element(e: unknown, defaultMediaType: string | null, names?: ReadonlyMap<number, string>): CatalogItem | null {
  const mediaType = str(e, 'media_type') ?? defaultMediaType;
  if (mediaType !== 'movie' && mediaType !== 'tv') return null;
  const isMovie = mediaType === 'movie';
  const item = newItem({
    TmdbId: int(e, 'id'),
    MediaType: mediaType,
    Title: str(e, isMovie ? 'title' : 'name') ?? str(e, 'title') ?? str(e, 'name') ?? '',
    Overview: str(e, 'overview'),
    PosterPath: str(e, 'poster_path'),
    BackdropPath: str(e, 'backdrop_path'),
    ReleaseDate: str(e, isMovie ? 'release_date' : 'first_air_date'),
    VoteAverage: dbl(e, 'vote_average'),
    Genres: genreNames(e, names),
    Cast: cast(e),
    Directors: directors(e, isMovie),
    Writers: writers(e),
    OriginalTitle: originalTitle(e, isMovie),
    OriginalLanguage: str(e, 'original_language'),
    Runtime: runtime(e, isMovie),
    ImdbId: imdbId(e),
    CollectionId: collectionId(e),
  });
  // TMDB's kind, which the catalogue keeps only when ViewLok files it so (service.ts, markAvailable).
  const shelf = isMovie ? tmdbShelf(e) : null;
  if (shelf) item.Shelf = shelf;
  return item;
}

// :245-253
function originalTitle(e: unknown, isMovie: boolean): string | null {
  const original = str(e, isMovie ? 'original_title' : 'original_name');
  const localized = str(e, isMovie ? 'title' : 'name');
  return original !== null && original.trim() !== '' && original !== localized ? original : null;
}

// :256-295: a show's creators, else (and for movies) the crew's directors; once per person id.
function directors(e: unknown, isMovie: boolean): CastMember[] {
  const result: CastMember[] = [];
  const seen = new Set<number>();
  const add = (person: unknown) => {
    const name = str(person, 'name');
    const id = int(person, 'id');
    if (name !== null && name.trim() !== '' && !seen.has(id)) {
      seen.add(id);
      result.push({ Id: id, Name: name, Character: '' });
    }
  };
  if (!isMovie && isObject(e) && Array.isArray(e.created_by)) for (const c of e.created_by) add(c);
  const credits = isObject(e) && isObject(e.credits) ? e.credits : null;
  if (result.length === 0 && credits && Array.isArray(credits.crew)) {
    for (const m of credits.crew) if (str(m, 'job') === 'Director') add(m);
  }
  return result;
}

// :299-337: crew of the Writing department or a writing job, once per person, three at most.
function writers(e: unknown): CastMember[] {
  const result: CastMember[] = [];
  const seen = new Set<number>();
  const credits = isObject(e) && isObject(e.credits) ? e.credits : null;
  if (!credits || !Array.isArray(credits.crew)) return result;
  for (const m of credits.crew) {
    const job = str(m, 'job');
    const isWriter = str(m, 'department') === 'Writing' || job === 'Writer' || job === 'Screenplay' || job === 'Story';
    if (!isWriter) continue;
    const name = str(m, 'name');
    const id = int(m, 'id');
    if (name !== null && name.trim() !== '' && !seen.has(id)) {
      seen.add(id);
      result.push({ Id: id, Name: name, Character: '' });
      if (result.length >= 3) break;
    }
  }
  return result;
}

// :341-381: the top 15 of the cast in TMDB's billing order (a stable sort).
function cast(e: unknown): CastMember[] {
  const credits = isObject(e) && isObject(e.credits) ? e.credits : null;
  if (!credits || !Array.isArray(credits.cast)) return [];
  const ordered: { order: number; member: CastMember }[] = [];
  for (const m of credits.cast) {
    const name = str(m, 'name');
    if (name === null || name.trim() === '') continue;
    ordered.push({ order: int(m, 'order'), member: { Id: int(m, 'id'), Name: name, Character: str(m, 'character') ?? '', ProfilePath: str(m, 'profile_path') } });
  }
  return ordered.sort((a, b) => a.order - b.order).slice(0, 15).map((x) => x.member);
}

// :412-422
function collectionId(e: unknown): number | null {
  const c = isObject(e) ? e.belongs_to_collection : null;
  if (!isObject(c)) return null;
  const id = int(c, 'id');
  return id > 0 ? id : null;
}

// :550-568
function genreNames(e: unknown, names?: ReadonlyMap<number, string>): string[] {
  const list = isObject(e) ? e.genres : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((g) => {
    const name = str(g, 'name');
    if (name === null) return [];
    const pair = MERGED_TV_GENRES.find((m) => m.merged === int(g, 'id'));
    return pair ? [halfName(pair, name, e, names)] : [name];
  });
}

/**
 * A show's merged genre as the catalogue's filters tell it apart (tmdb.ts, splitTvGenres): its second half with one of
 * that half's keywords, its first otherwise. Named as the films' genre in the reader's language (`names`), else the
 * merged name's half ("Science-Fiction & Fantastique"); a name that does not split stays whole.
 */
function halfName(pair: (typeof MERGED_TV_GENRES)[number], merged: string, show: unknown, names?: ReadonlyMap<number, string>): string {
  const keywords = isObject(show) && isObject(show.keywords) ? array(show.keywords.results) : [];
  const second = keywords.some((k) => pair.keywords.includes(int(k, 'id')));
  const own = names?.get(second ? pair.second : pair.first)?.trim();
  if (own) return own;
  const halves = merged.split(/\s+&\s+/);
  return halves.length === 2 ? halves[second ? 1 : 0]! : merged;
}

// :570-591
function runtime(e: unknown, isMovie: boolean): number | null {
  if (isMovie) {
    const r = int(e, 'runtime');
    return r > 0 ? r : null;
  }
  const list = isObject(e) ? e.episode_run_time : null;
  for (const v of array(list)) {
    if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 31) return v;
  }
  return null;
}

// :593-607
function imdbId(e: unknown): string | null {
  const direct = str(e, 'imdb_id');
  if (direct !== null) return direct;
  const external = isObject(e) ? e.external_ids : null;
  return isObject(external) ? str(external, 'imdb_id') : null;
}

/** ParseResults (:25-46): the `results` array. */
export function parseResults(json: Json, defaultMediaType: string | null = null): CatalogItem[] {
  return array(json.results).flatMap((e) => element(e, defaultMediaType) ?? []);
}

/** ParseTopPersonId (:54-74): the id of the first result when it is a person. */
export function parseTopPersonId(json: Json): number | null {
  const results = json.results;
  if (!Array.isArray(results) || results.length === 0) return null;
  const first = results[0];
  const id = int(first, 'id');
  return str(first, 'media_type') === 'person' && id > 0 ? id : null;
}

/** ParseCombinedCredits (:83-118): cast then crew, each title once, by popularity, `max` at most. */
export function parseCombinedCredits(json: Json, max: number): CatalogItem[] {
  const byKey = new Map<string, { item: CatalogItem; popularity: number }>();
  for (const section of ['cast', 'crew']) {
    for (const e of array(json[section])) {
      const item = element(e, null);
      if (!item) continue;
      const key = `${item.MediaType}:${item.TmdbId}`;
      if (!byKey.has(key)) byKey.set(key, { item, popularity: dbl(e, 'popularity') });
    }
  }
  return [...byKey.values()].sort((a, b) => b.popularity - a.popularity).slice(0, max > 0 ? max : undefined).map((v) => v.item);
}

/** ViewLok only (20/10/2026, catalog/people.ts): a person as TMDB has them (/person/{id}, external_ids appended). */
export interface Person {
  Id: number;
  Name: string;
  /** What they are known for: Acting, Directing, Writing… (TMDB's department). */
  KnownFor: string | null;
  /** TMDB's: 1 a woman, 2 a man, 3 non-binary, 0 not said (the page's « Actrice » or « Acteur », « née » or « né »). */
  Gender: number;
  Birthday: string | null;
  Deathday: string | null;
  PlaceOfBirth: string | null;
  ProfilePath: string | null;
  /** TMDB's biography in the language asked; null when it has none there. */
  Biography: string | null;
  /** Their Wikidata item ("Q80966"): the way to their Wikipédia article. */
  WikidataId: string | null;
}

export function parsePerson(json: Json): Person | null {
  const id = int(json, 'id');
  const name = str(json, 'name');
  if (id <= 0 || !name) return null;
  const wikidata = str(json.external_ids, 'wikidata_id');
  return {
    Id: id, Name: name, KnownFor: str(json, 'known_for_department'), Gender: int(json, 'gender'), Birthday: str(json, 'birthday'), Deathday: str(json, 'deathday'),
    PlaceOfBirth: str(json, 'place_of_birth'), ProfilePath: str(json, 'profile_path'), Biography: str(json, 'biography')?.trim() || null,
    WikidataId: wikidata && /^Q\d+$/.test(wikidata) ? wikidata : null,
  };
}

/** A person's credit on a title (ViewLok only, 20/10/2026): the title, and what they did on it. */
export interface PersonCredit extends CatalogItem {
  /** Their characters (as an actor). */
  Characters: string[];
  /** Their jobs behind the camera (Director, Screenplay…) and those jobs' departments (Directing, Writing…). */
  Jobs: string[];
  Departments: string[];
  /** TMDB's popularity of the title, and its number of votes: what makes it "known". */
  Popularity: number;
  VoteCount: number;
  /** A series: in how many of its episodes they play. */
  EpisodeCount: number | null;
  /** They appear as themselves (a talk show, a documentary, the news…): "Apparitions". */
  Appearance: boolean;
  /** A film under the short length (TMDB's runtime; people.ts). */
  Short: boolean;
}

/** Playing oneself: "Self", "Himself", "Herself – Host"… */
const SELF = /^(self|him ?self|her ?self|them ?selves|lui-même|elle-même|soi-même)\b/i;
/** TMDB's TV genres where people appear as themselves: News, Reality, Talk. */
const APPEARANCE_GENRES = new Set([10763, 10764, 10767]);

/** A person's combined credits, each title once with all they did on it; nothing left out (people.ts sorts them). */
export function parsePersonCredits(json: Json): PersonCredit[] {
  const byKey = new Map<string, PersonCredit>();
  for (const section of ['cast', 'crew'] as const) {
    for (const e of array(json[section])) {
      const item = element(e, null);
      // Adult titles left out, as the catalogue's lists do (include_adult=false).
      if (!item || item.TmdbId <= 0 || (isObject(e) && e.adult === true)) continue;
      const key = `${item.MediaType}:${item.TmdbId}`;
      let credit = byKey.get(key);
      if (!credit) {
        credit = { ...item, Characters: [], Jobs: [], Departments: [], Popularity: 0, VoteCount: 0, EpisodeCount: null, Appearance: false, Short: false };
        byKey.set(key, credit);
      }
      credit.Popularity = Math.max(credit.Popularity, dbl(e, 'popularity'));
      credit.VoteCount = Math.max(credit.VoteCount, int(e, 'vote_count'));
      const genreIds = array(isObject(e) ? e.genre_ids : null).filter((g): g is number => typeof g === 'number');
      if (section === 'cast') {
        const character = str(e, 'character')?.trim();
        if (character && !credit.Characters.includes(character)) credit.Characters.push(character);
        if (int(e, 'episode_count') > 0) credit.EpisodeCount = (credit.EpisodeCount ?? 0) + int(e, 'episode_count');
        if ((character && SELF.test(character)) || (item.MediaType === 'tv' && genreIds.some((g) => APPEARANCE_GENRES.has(g)))) credit.Appearance = true;
      } else {
        const job = str(e, 'job');
        const department = str(e, 'department');
        if (job && !credit.Jobs.includes(job)) credit.Jobs.push(job);
        if (department && !credit.Departments.includes(department)) credit.Departments.push(department);
      }
    }
  }
  return [...byKey.values()];
}

/** ParseDetails (:126-132). */
/** `names`: the films' genres in the reader's language, which name a show's merged genre's halves (genreNames). */
export function parseDetails(json: Json, mediaType: string, names?: ReadonlyMap<number, string>): CatalogItem | null {
  return element(json, mediaType, names);
}

/** ParseCertifications (:163-207): the ratings by country (upper case), duplicates and blanks left out. */
export function parseCertifications(json: Json, isMovie: boolean): Map<string, string[]> {
  const byCountry = new Map<string, string[]>();
  for (const entry of array(json.results)) {
    const country = str(entry, 'iso_3166_1');
    if (country === null || country.trim() === '') continue;
    const ratings: string[] = [];
    if (isMovie) {
      const releases = isObject(entry) ? entry.release_dates : null;
      for (const r of array(releases)) {
        const c = str(r, 'certification');
        if (c !== null) ratings.push(c);
      }
    } else {
      const rating = str(entry, 'rating');
      if (rating !== null) ratings.push(rating);
    }
    const kept: string[] = [];
    for (const r of ratings.map((x) => x.trim()).filter((x) => x.length > 0)) {
      if (!kept.some((k) => k.toLowerCase() === r.toLowerCase())) kept.push(r);
    }
    // The dictionary is case-insensitive on the country: a later spelling replaces the entry.
    if (kept.length > 0) byCountry.set(country.trim().toUpperCase(), kept);
  }
  return byCountry;
}

/** ParseCollectionParts (:388-409). */
export function parseCollectionParts(json: Json): CatalogItem[] {
  return array(json.parts).flatMap((e) => element(e, 'movie') ?? []);
}

/** ParseGenres (:429-450). */
export function parseGenres(json: Json): Genre[] {
  return array(json.genres).flatMap((e) => (str(e, 'name') !== null ? [{ Id: int(e, 'id'), Name: str(e, 'name')! }] : []));
}

/**
 * ParseSeasons (:457-479), with ViewLok's air date and episodes out so far: the seasons before the show's last
 * episode aired are out entirely, its own up to that episode, the later ones not yet (the specials: unknown).
 */
export function parseSeasons(json: Json): Season[] {
  const last = isObject(json.last_episode_to_air) ? { season: int(json.last_episode_to_air, 'season_number'), episode: int(json.last_episode_to_air, 'episode_number') } : null;
  return array(json.seasons).map((e) => {
    const n = int(e, 'season_number');
    const count = int(e, 'episode_count');
    const aired = !last || n === 0 ? null : n < last.season ? count : n === last.season ? Math.min(last.episode, count || last.episode) : 0;
    return { SeasonNumber: n, Name: str(e, 'name') ?? '', EpisodeCount: count, AirDate: str(e, 'air_date'), AiredEpisodes: aired };
  });
}

/** ParseEpisodes (:486-510). */
export function parseEpisodes(json: Json): Episode[] {
  return array(json.episodes).map((e) => ({
    SeasonNumber: int(e, 'season_number'), EpisodeNumber: int(e, 'episode_number'), Name: str(e, 'name') ?? '',
    AirDate: str(e, 'air_date'), StillPath: str(e, 'still_path'),
  }));
}

/** ParseWatchProviders (:518-548): by display priority (a stable sort). */
export function parseWatchProviders(json: Json): WatchProvider[] {
  const providers = array(json.results).flatMap((e) => {
    const name = str(e, 'provider_name');
    return name === null ? [] : [{ Id: int(e, 'provider_id'), Name: name, LogoPath: str(e, 'logo_path'), DisplayPriority: int(e, 'display_priority') }];
  });
  return providers.sort((a, b) => a.DisplayPriority - b.DisplayPriority);
}

// TvKeywordGenres.Merge (JC/Services/TvKeywordGenres.cs:31-56): Horror and Thriller, keyword-backed
// on shows, named from the movie list (English when it is missing), then the list by name.
const KEYWORD_GENRES = [{ id: 27, fallback: 'Horror' }, { id: 53, fallback: 'Thriller' }];
const byName = new Intl.Collator('und', { sensitivity: 'accent' });

/** ViewLok's « Spectacles » (tmdb.ts, STAND_UP_GENRE) in a genre list, in its place by name; French or English. */
export function withStandUp(genres: Genre[], language: string): Genre[] {
  if (genres.some((g) => g.Id === STAND_UP_GENRE)) return genres;
  const name = language.toLowerCase().startsWith('fr') ? 'Spectacles' : 'Stand-up';
  return [...genres, { Id: STAND_UP_GENRE, Name: name }].map((g, i) => ({ g, i })).sort((a, b) => byName.compare(a.g.Name, b.g.Name) || a.i - b.i).map((x) => x.g);
}

export function mergeTvGenres(tvGenres: Genre[], movieGenres: Genre[]): Genre[] {
  // The merged genres are two each here (tmdb.ts, splitTvGenres), under the films' ids and names.
  const merged = tvGenres.filter((g) => !MERGED_TV_GENRES.some((m) => m.merged === g.Id));
  for (const pair of MERGED_TV_GENRES) {
    const genre = tvGenres.find((g) => g.Id === pair.merged);
    if (!genre) continue;
    const halves = genre.Name.split(/\s+&\s+/);
    for (const [id, half] of [[pair.first, halves[0]], [pair.second, halves[1]]] as const) {
      if (merged.some((g) => g.Id === id)) continue;
      merged.push({ Id: id, Name: movieGenres.find((g) => g.Id === id)?.Name?.trim() || half?.trim() || genre.Name });
    }
  }
  for (const entry of KEYWORD_GENRES) {
    let name = movieGenres.find((g) => g.Id === entry.id)?.Name ?? '';
    if (!name.trim()) name = entry.fallback;
    const listed = merged.some((g) => g.Id === entry.id || g.Name.toLowerCase() === name.toLowerCase());
    if (!listed) merged.push({ Id: entry.id, Name: name });
  }
  return merged.map((g, i) => ({ g, i })).sort((a, b) => byName.compare(a.g.Name, b.g.Name) || a.i - b.i).map((x) => x.g);
}
