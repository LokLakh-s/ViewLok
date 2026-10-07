// Recherche's library ("Sur ViewLok") as Jellyfin 12.1 serves it, for the e2e tests: the
// member's films and series, filtered, sorted and paged in memory by the same parameters as
// GET /Items (Jellyfin.Api/Controllers/ItemsController.cs, GetItems; the filters' meaning from
// Jellyfin.Server.Implementations/Item/BaseItemRepository.TranslateQuery.cs: a list matches any
// of its values, a series answers on its episodes for languages and resolution), and the values
// to choose from as FilterController.cs returns them: GET /Items/Filters (QueryFiltersLegacy:
// Genres, Tags, OfficialRatings, Years, each sorted ascending as BaseItemRepository.Querying.cs
// does), GET /Items/Filters2 (QueryFilters: Genres as NameGuidPair, Tags, AudioLanguages and
// SubtitleLanguages as NameValuePair "French (fre)" / "fre", sorted by name) and GET /Studios
// (StudiosController.cs: QueryResult<BaseItemDto> of Studio items). Bodies are shaped as those DTOs.
// A person's titles (personIds: any part, BaseItemRepository.TranslateQuery) and the people found by
// name (GET /Persons?searchTerm=: PersonsController.GetPersons, BaseItemDto of Person items); the
// member's liked episode (filters=IsFavorite, includeItemTypes=Episode: "J'aime").

import type { BaseItem } from '../src/lib/jellyfin/types';
import { SERVER_ID, bear, episodes, movies, severance } from './fixtures';

const MINUTE = 60 * 10_000_000;

/** What the server knows of a title beyond its DTO: where it is, and what its files and extras hold. */
interface Facts {
  library: string;
  genres: string[];
  tags: string[];
  studios: string[];
  audio: string[];
  subtitles: string[];
  /** The best version's width. */
  width: number;
  favorite?: boolean;
  trailer?: boolean;
  extras?: boolean;
  themeSong?: boolean;
  datePlayed?: string;
  /** The people credited, any part (ids of PEOPLE). */
  people?: string[];
}

export interface LibraryTitle {
  dto: BaseItem;
  facts: Facts;
}

export const STUDIOS: Record<string, string> = {
  'studio-legendary': 'Legendary Pictures', 'studio-warner': 'Warner Bros. Pictures', 'studio-ugc': 'UGC', 'studio-gaumont': 'Gaumont',
  'studio-cj': 'CJ Entertainment', 'studio-ghibli': 'Studio Ghibli', 'studio-fox': '20th Century Fox', 'studio-lilies': 'Lilies Films',
  'studio-apple': 'Apple TV+', 'studio-fx': 'FX', 'studio-netflix': 'Netflix', 'studio-canal': 'Canal+', 'studio-galatee': 'Galatée Films',
};

/** The people the server knows, by id (Person items). */
export const PEOPLE: Record<string, string> = {
  'person-kassovitz': 'Mathieu Kassovitz', 'person-tautou': 'Audrey Tautou', 'person-chalamet': 'Timothée Chalamet', 'person-villeneuve': 'Denis Villeneuve',
  'person-reeves': 'Keanu Reeves', 'person-sciamma': 'Céline Sciamma', 'person-stiller': 'Ben Stiller',
};

/** Their TMDB ids, as Jellyfin keeps them (ProviderIds.Tmdb); Ben Stiller has none here. */
export const PEOPLE_TMDB: Record<string, string> = {
  'person-kassovitz': '2406', 'person-tautou': '2405', 'person-chalamet': '1190668', 'person-villeneuve': '137427', 'person-reeves': '6384',
  'person-sciamma': '1022456',
};
const personDto = (id: string, name: string) => ({
  Name: name, ServerId: SERVER_ID, Id: id, Type: 'Person', IsFolder: false, ImageTags: { Primary: `${id}-p` }, BackdropImageTags: [],
  ProviderIds: PEOPLE_TMDB[id] ? { Tmdb: PEOPLE_TMDB[id] } : {},
});

/** Jellyfin's English culture names (LocalizationManager.FindLanguageInfo), as Filters2 shows them. */
const LANGUAGE_NAMES: Record<string, string> = { fre: 'French', eng: 'English', jpn: 'Japanese', kor: 'Korean', ger: 'German' };

const film = (dto: Partial<BaseItem> & { Id: string; Name: string }, facts: Partial<Facts>): LibraryTitle => ({
  dto: {
    Type: 'Movie', MediaType: 'Video', IsFolder: false, ServerId: SERVER_ID, ImageTags: { Primary: `${dto.Id}-p` }, BackdropImageTags: [],
    UserData: { PlaybackPositionTicks: 0, Played: false, IsFavorite: facts.favorite === true }, ...dto,
  },
  facts: { library: 'lib-films', genres: [], tags: [], studios: [], audio: ['fre'], subtitles: [], width: 1920, ...facts },
});

const show = (dto: Partial<BaseItem> & { Id: string; Name: string }, facts: Partial<Facts>): LibraryTitle => ({
  dto: {
    Type: 'Series', IsFolder: true, ServerId: SERVER_ID, ImageTags: { Primary: `${dto.Id}-p` }, BackdropImageTags: [],
    UserData: { UnplayedItemCount: 6, Played: false, IsFavorite: facts.favorite === true }, ...dto,
  },
  facts: { library: 'lib-series', genres: [], tags: [], studios: [], audio: ['eng'], subtitles: ['fre'], width: 1920, ...facts },
});

/** The member's sixteen titles: ten films (one a documentary), six series; and an episode they liked. */
export function libraryTitles(): LibraryTitle[] {
  const [dune, madmax, amelie, intouchables] = movies;
  const base = (m: BaseItem): BaseItem & { Name: string } => ({ ...m, Name: m.Name ?? m.Id, MediaSources: undefined, Overview: undefined });
  return [
    film({ ...base(dune!), PremiereDate: '2024-02-28T00:00:00Z', OfficialRating: '12' },
      { genres: ['Science-Fiction', 'Aventure'], studios: ['studio-legendary', 'studio-warner'], audio: ['fre', 'eng'], subtitles: ['fre'], width: 3840, trailer: true, datePlayed: '2026-09-30T20:00:00Z',
        people: ['person-chalamet', 'person-villeneuve'] }),
    film({ ...base(madmax!), PremiereDate: '2015-05-14T00:00:00Z', OfficialRating: '16' },
      { genres: ['Action', 'Aventure', 'Science-Fiction'], studios: ['studio-warner'], audio: ['eng', 'fre'], subtitles: ['fre'], tags: ['culte'] }),
    film({ ...base(amelie!), PremiereDate: '2001-04-25T00:00:00Z', OfficialRating: 'Tous publics', UserData: { Played: true, IsFavorite: true, PlaybackPositionTicks: 0 } },
      { genres: ['Comédie', 'Romance'], studios: ['studio-ugc'], subtitles: ['eng'], favorite: true, width: 1280, datePlayed: '2026-09-12T20:00:00Z',
        people: ['person-tautou', 'person-kassovitz'] }),
    film({ ...base(intouchables!), PremiereDate: '2011-11-02T00:00:00Z', OfficialRating: 'Tous publics' },
      { genres: ['Comédie', 'Drame'], studios: ['studio-gaumont'], extras: true }),
    film({ Id: 'movie-parasite', Name: 'Parasite', ProductionYear: 2019, PremiereDate: '2019-06-05T00:00:00Z', CommunityRating: 8.5, OfficialRating: '12',
      RunTimeTicks: 132 * MINUTE, DateCreated: '2026-07-14T20:00:00Z', UserData: { Played: false, IsFavorite: true, PlaybackPositionTicks: 0 } },
    { genres: ['Comédie', 'Drame', 'Thriller'], studios: ['studio-cj'], audio: ['kor'], subtitles: ['fre', 'eng'], favorite: true, extras: true }),
    film({ Id: 'movie-chihiro', Name: 'Le Voyage de Chihiro', ProductionYear: 2001, PremiereDate: '2002-04-10T00:00:00Z', CommunityRating: 8.5, OfficialRating: 'Tous publics',
      RunTimeTicks: 125 * MINUTE, DateCreated: '2026-06-01T20:00:00Z' },
    { genres: ['Animation', 'Familial', 'Fantastique'], studios: ['studio-ghibli'], audio: ['jpn', 'fre'], subtitles: ['fre'], tags: ['culte'], themeSong: true }),
    film({ Id: 'movie-alien', Name: 'Alien', ProductionYear: 1979, PremiereDate: '1979-09-12T00:00:00Z', CommunityRating: 8.1, OfficialRating: '16',
      RunTimeTicks: 117 * MINUTE, DateCreated: '2026-05-20T20:00:00Z', UserData: { Played: true, PlaybackPositionTicks: 0 } },
    { genres: ['Horreur', 'Science-Fiction'], studios: ['studio-fox'], audio: ['eng'], subtitles: ['fre'], tags: ['culte'], datePlayed: '2026-08-02T20:00:00Z' }),
    film({ Id: 'movie-portrait', Name: 'Portrait de la jeune fille en feu', ProductionYear: 2019, PremiereDate: '2019-09-18T00:00:00Z', CommunityRating: 7.9,
      RunTimeTicks: 122 * MINUTE, DateCreated: '2026-09-25T20:00:00Z' },
    { genres: ['Drame', 'Romance'], studios: ['studio-lilies'], subtitles: ['eng'], width: 3840, people: ['person-sciamma'] }),
    film({ Id: 'movie-matrix', Name: 'Matrix', ProductionYear: 1999, PremiereDate: '1999-06-23T00:00:00Z', CommunityRating: 8.2, OfficialRating: '12',
      RunTimeTicks: 136 * MINUTE, DateCreated: '2026-04-11T20:00:00Z', UserData: { Played: false, PlaybackPositionTicks: 41 * MINUTE, PlayedPercentage: 30 } },
    { genres: ['Action', 'Science-Fiction'], studios: ['studio-warner'], audio: ['eng', 'fre'], subtitles: ['fre'], tags: ['culte'], trailer: true, people: ['person-reeves'] }),
    film({ Id: 'movie-microcosmos', Name: 'Microcosmos', ProductionYear: 1996, PremiereDate: '1996-10-20T00:00:00Z', CommunityRating: 7.2, OfficialRating: 'Tous publics',
      RunTimeTicks: 80 * MINUTE, DateCreated: '2026-03-03T20:00:00Z' },
    { library: 'lib-docs', genres: ['Documentaire'], studios: ['studio-galatee'], width: 720 }),
    show({ ...base(severance), MediaSources: undefined, EndDate: undefined, DateCreated: '2026-09-27T20:00:00Z', PremiereDate: '2022-02-18T00:00:00Z', RunTimeTicks: 55 * MINUTE },
      { genres: ['Drame', 'Mystère', 'Thriller'], studios: ['studio-apple'], audio: ['eng', 'fre'], width: 3840, extras: true, datePlayed: '2026-09-29T20:00:00Z', people: ['person-stiller'] }),
    show({ ...base(bear), OfficialRating: 'TV-MA', CommunityRating: 8.5, DateCreated: '2026-08-15T20:00:00Z', PremiereDate: '2022-06-23T00:00:00Z', RunTimeTicks: 30 * MINUTE },
      { genres: ['Comédie', 'Drame'], studios: ['studio-fx'] }),
    show({ Id: 'series-dark', Name: 'Dark', ProductionYear: 2017, Status: 'Ended', EndDate: '2020-06-27T00:00:00Z', OfficialRating: '16', CommunityRating: 8.7,
      DateCreated: '2026-02-01T20:00:00Z', PremiereDate: '2017-12-01T00:00:00Z', RunTimeTicks: 55 * MINUTE, UserData: { Played: true, UnplayedItemCount: 0 } },
    { genres: ['Drame', 'Mystère', 'Science-Fiction'], studios: ['studio-netflix'], audio: ['ger', 'fre'], tags: ['culte'] }),
    show({ Id: 'series-bureau', Name: 'Le Bureau des légendes', ProductionYear: 2015, Status: 'Ended', EndDate: '2020-05-11T00:00:00Z', OfficialRating: '12', CommunityRating: 8.6,
      DateCreated: '2026-01-10T20:00:00Z', PremiereDate: '2015-04-27T00:00:00Z', RunTimeTicks: 52 * MINUTE },
    { genres: ['Drame', 'Thriller'], studios: ['studio-canal'], audio: ['fre'], subtitles: ['eng'], people: ['person-kassovitz'] }),
    show({ Id: 'series-arcane', Name: 'Arcane', ProductionYear: 2021, Status: 'Ended', EndDate: '2024-11-23T00:00:00Z', OfficialRating: '12', CommunityRating: 9.0,
      DateCreated: '2026-09-02T20:00:00Z', PremiereDate: '2021-11-06T00:00:00Z', RunTimeTicks: 40 * MINUTE },
    { genres: ['Action', 'Animation', 'Science-Fiction'], studios: ['studio-netflix'], audio: ['eng', 'fre'], width: 3840, favorite: true }),
    show({ Id: 'series-shogun', Name: 'Shōgun', ProductionYear: 2024, Status: 'Continuing', OfficialRating: '16', CommunityRating: 8.6,
      DateCreated: '2026-09-15T20:00:00Z', PremiereDate: '2024-02-27T00:00:00Z', RunTimeTicks: 60 * MINUTE },
    { genres: ['Drame', 'Guerre'], studios: ['studio-fx'], audio: ['eng', 'jpn'], width: 3840 }),
    // An episode liked in the player: "J'aime" shows it apart (no film or series query asks for episodes).
    { dto: { ...episodes['season-s1']![1]!, MediaSources: undefined, UserData: { Played: true, IsFavorite: true, PlaybackPositionTicks: 0 } },
      facts: { library: 'lib-series', genres: [], tags: [], studios: [], audio: ['eng'], subtitles: [], width: 1920, favorite: true } },
  ];
}

/** `count` films more, to page through ("Film n°1"…), in the films library. */
export function fillerTitles(count: number): LibraryTitle[] {
  return Array.from({ length: count }, (_, i) => film({
    Id: `movie-filler-${i + 1}`, Name: `Film n°${String(i + 1).padStart(3, '0')}`, ProductionYear: 1980 + (i % 40), CommunityRating: 5 + (i % 40) / 10,
    RunTimeTicks: (85 + (i % 50)) * MINUTE, DateCreated: `2025-${String((i % 12) + 1).padStart(2, '0')}-10T20:00:00Z`,
  }, { genres: ['Drame'] }));
}

/** A library title's name, for its mocked poster. */
export const libraryTitleName = (id: string): string | undefined =>
  libraryTitles().find((x) => x.dto.Id === id)?.dto.Name ?? (id.startsWith('movie-filler-') ? `Film n°${id.slice('movie-filler-'.length).padStart(3, '0')}` : undefined);

export interface LibraryMock {
  titles: LibraryTitle[];
}

export const libraryMock = (o: { filler?: number } = {}): LibraryMock => ({ titles: [...libraryTitles(), ...fillerTitles(o.filler ?? 0)] });

const list = (v: string | null, sep: string) => (v ? v.split(sep).map((s) => s.trim()).filter(Boolean) : []);
const clean = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const anyOf = (have: readonly string[], want: readonly string[]) => want.some((w) => have.some((h) => clean(h) === clean(w)));

/** The titles a query scopes to: its types and its library (the filter values' scope too), less those left out (excludeItemIds). */
function scoped(m: LibraryMock, q: URLSearchParams): LibraryTitle[] {
  const types = list(q.get('includeItemTypes'), ',');
  const parent = q.get('parentId');
  const excluded = list(q.get('excludeItemIds'), ',');
  return m.titles.filter((x) => (!types.length || types.includes(String(x.dto.Type))) && (!parent || x.facts.library === parent) && !excluded.includes(x.dto.Id));
}

const SD = 1200;
const UHD = 3800;

/** GET /Items with Recherche's filters, as the server applies them. */
function items(m: LibraryMock, q: URLSearchParams) {
  let out = scoped(m, q);
  const filters = list(q.get('filters'), ',');
  if (filters.includes('IsPlayed') && filters.includes('IsUnplayed')) return { status: 400, body: 'Conflicting filters' };
  out = out.filter((x) => {
    const u = x.dto.UserData ?? {};
    if (filters.includes('IsPlayed') && !u.Played) return false;
    if (filters.includes('IsUnplayed') && u.Played) return false;
    if (filters.includes('IsFavorite') && !x.facts.favorite) return false;
    if (filters.includes('IsResumable') && !(u.PlaybackPositionTicks || (u.PlayedPercentage ?? 0) > 0)) return false;
    const genres = list(q.get('genres'), '|');
    if (genres.length && !anyOf(x.facts.genres, genres)) return false;
    const years = list(q.get('years'), ',').map(Number);
    if (years.length && !years.includes(x.dto.ProductionYear ?? 0)) return false;
    const ratings = list(q.get('officialRatings'), '|');
    if (ratings.length && !ratings.includes(x.dto.OfficialRating ?? '')) return false;
    const minRating = q.get('minCommunityRating');
    if (minRating && (x.dto.CommunityRating ?? 0) < Number(minRating)) return false;
    const audio = list(q.get('audioLanguages'), ',');
    if (audio.length && !audio.some((a) => x.facts.audio.includes(a))) return false;
    const subs = list(q.get('subtitleLanguages'), ',');
    if (subs.length && !subs.some((a) => x.facts.subtitles.includes(a))) return false;
    const studios = list(q.get('studioIds'), ',');
    if (studios.length && !studios.some((s) => x.facts.studios.includes(s))) return false;
    const tags = list(q.get('tags'), '|');
    if (tags.length && !anyOf(x.facts.tags, tags)) return false;
    const people = list(q.get('personIds'), ',');
    if (people.length && !people.some((id) => x.facts.people?.includes(id))) return false;
    const status = list(q.get('seriesStatus'), ',');
    if (status.length && !status.includes(x.dto.Status ?? '')) return false;
    // The resolution buckets (TranslateQuery: SD below 1200, HD below 4K, 4K).
    const isHd = q.get('isHd');
    const is4K = q.get('is4K') === 'true';
    if (isHd !== null || is4K) {
      const w = x.facts.width;
      const bucket = w >= UHD ? '4k' : w >= SD ? 'hd' : 'sd';
      const wanted = [...(isHd === 'false' ? ['sd'] : []), ...(isHd === 'true' ? ['hd'] : []), ...(is4K ? ['4k'] : [])];
      if (!wanted.includes(bucket)) return false;
    }
    if (q.get('hasTrailer') === 'true' && !x.facts.trailer) return false;
    if (q.get('hasSpecialFeature') === 'true' && !x.facts.extras) return false;
    if (q.get('hasThemeSong') === 'true' && !x.facts.themeSong) return false;
    if (q.get('hasThemeVideo') === 'true') return false;
    if (q.get('hasSubtitles') === 'true' && !x.facts.subtitles.length) return false;
    return true;
  });
  const by = list(q.get('sortBy'), ',')[0] ?? 'SortName';
  const desc = list(q.get('sortOrder'), ',')[0] === 'Descending';
  const value = (x: LibraryTitle): string | number => {
    switch (by) {
      case 'DateCreated': return x.dto.DateCreated ?? '';
      case 'PremiereDate': return x.dto.PremiereDate ?? '';
      case 'SeriesSortName': return `${x.dto.SeriesName ?? ''}|${x.dto.ParentIndexNumber ?? 0}|${String(x.dto.IndexNumber ?? 0).padStart(3, '0')}`;
      case 'CommunityRating': return x.dto.CommunityRating ?? 0;
      case 'Runtime': return x.dto.RunTimeTicks ?? 0;
      case 'DatePlayed': return x.facts.datePlayed ?? '';
      default: return x.dto.Name ?? '';
    }
  };
  const byName = (a: LibraryTitle, b: LibraryTitle) => (a.dto.Name ?? '').localeCompare(b.dto.Name ?? '', 'fr');
  if (by === 'Random') {
    // A draw: another order each time (rotated by the number of draws so far).
    draws += 1;
    const sorted = [...out].sort(byName);
    const k = draws % Math.max(1, sorted.length);
    out = [...sorted.slice(k), ...sorted.slice(0, k)];
  } else {
    out = [...out].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'fr');
      return (desc ? -c : c) || byName(a, b);
    });
  }
  const start = Number(q.get('startIndex') ?? 0);
  const limit = Number(q.get('limit') ?? out.length);
  return { status: 200, body: { Items: out.slice(start, start + limit).map((x) => x.dto), TotalRecordCount: out.length, StartIndex: start } };
}

let draws = 0;

const sortedUnique = <T,>(v: T[]) => [...new Set(v)].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'fr')));
const guid = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(4);
};
const languages = (codes: string[]) => sortedUnique(codes)
  .map((code) => ({ Name: LANGUAGE_NAMES[code] ? `${LANGUAGE_NAMES[code]} (${code})` : code, Value: code }))
  .sort((a, b) => a.Name.localeCompare(b.Name));

/**
 * Recherche's library calls; undefined for anything else. `/Items` is taken only for
 * Recherche's own grid (it alone sends collapseBoxSetItems=false), so the library page and
 * the search keep their mocks.
 */
export function libraryRoute(url: URL, m: LibraryMock): { status: number; body: unknown } | undefined {
  const q = url.searchParams;
  const p = url.pathname;
  if (p === '/Items' && q.get('collapseBoxSetItems') === 'false' && !q.get('searchTerm')) return items(m, q);
  // A person, by their id (GET /Items/{id}: every field, ProviderIds among them).
  const person = /^\/Items\/(person-[a-z]+)$/.exec(p)?.[1];
  if (person && PEOPLE[person]) return { status: 200, body: personDto(person, PEOPLE[person]!) };
  if (p === '/Items/Filters') {
    const s = scoped(m, q);
    return { status: 200, body: {
      Genres: sortedUnique(s.flatMap((x) => x.facts.genres)),
      Tags: sortedUnique(s.flatMap((x) => x.facts.tags)),
      OfficialRatings: sortedUnique(s.map((x) => x.dto.OfficialRating ?? '').filter(Boolean)),
      Years: sortedUnique(s.map((x) => x.dto.ProductionYear ?? 0).filter((y) => y > 0)),
    } };
  }
  if (p === '/Items/Filters2') {
    const s = scoped(m, q);
    return { status: 200, body: {
      Genres: sortedUnique(s.flatMap((x) => x.facts.genres)).map((g) => ({ Name: g, Id: guid(`genre:${g}`) })),
      Tags: sortedUnique(s.flatMap((x) => x.facts.tags)),
      AudioLanguages: languages(s.flatMap((x) => x.facts.audio)),
      SubtitleLanguages: languages(s.flatMap((x) => x.facts.subtitles)),
    } };
  }
  if (p === '/Persons') {
    const term = clean(q.get('searchTerm') ?? '');
    const found = Object.entries(PEOPLE).filter(([, name]) => term && clean(name).includes(term)).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
      .slice(0, Number(q.get('limit') ?? 50));
    return { status: 200, body: {
      Items: found.map(([id, name]) => personDto(id, name)),
      TotalRecordCount: found.length, StartIndex: 0,
    } };
  }
  if (p === '/Studios') {
    const ids = sortedUnique(scoped(m, q).flatMap((x) => x.facts.studios)).sort((a, b) => STUDIOS[a]!.localeCompare(STUDIOS[b]!));
    return { status: 200, body: {
      Items: ids.map((id) => ({ Name: STUDIOS[id], ServerId: SERVER_ID, Id: id, Type: 'Studio', IsFolder: false, ImageTags: {}, BackdropImageTags: [] })),
      TotalRecordCount: ids.length, StartIndex: 0,
    } };
  }
  return undefined;
}
