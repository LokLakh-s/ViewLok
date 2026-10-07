// JellyCrowd's answers for the smoke test, shaped as the plugin's C# models serialize
// through Jellyfin's JSON settings (LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/
// Models/*.cs): PascalCase, enums as names, Guids as 32 hex characters without dashes,
// UTC dates as "O" ("2026-09-30T18:04:11.0000000Z"), nulls left out, and every
// non-nullable property present (an empty list is []).
//
// One exception: JellyfinItemId points at the mocked Jellyfin library (e2e/fixtures.ts),
// whose ids are readable ("movie-dune") where a real server's are 32 hex characters.

import type {
  CatalogItem, DownloadStatusDto, Episode, Genre, LanguageSettingDto, QuotaInfo, RequestRecord, Season, VisibilitySettingDto,
} from '../src/lib/jellycrowd/types';

const DAY = 86_400_000;
const GiB = 1024 ** 3;

/** An instant, as Jellyfin writes a UTC DateTime. */
export const instant = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, '.0000000Z');
/** A day, as TMDB gives it ("yyyy-MM-dd"). */
export const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const NOW = Date.now();

/** A fixed Guid ("N" format) per name. */
export function guid(name: string): string {
  let h = 0x811c9dc5;
  let out = '';
  for (let round = 0; out.length < 32; round++) {
    for (const c of `${name}#${round}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out.slice(0, 32);
}

/** The member (Alice) as JellyCrowd knows her: her Jellyfin user id. */
export const ALICE = guid('alice');

// ---- Models/LanguageSettingDto.cs, Models/VisibilitySettingDto.cs (Api/SettingsController.cs)

export const languageSettings = (o: Partial<LanguageSettingDto> = {}): LanguageSettingDto => ({
  Language: 'auto', Hidden: false, CommentsEnabled: false, AllowUserRetrySearch: false,
  AnnouncementText: '', AnnouncementLevel: 'green', DiscordInviteUrl: '', SupportLinkUrl: '', GuideLinkUrl: '',
  GuideEnabled: false, SkipOutroEnabled: false, HideNativeDrawer: false,
  MoviesEnabled: true, SeriesEnabled: true, AllowSeriesRequests: true, AllowSeasonRequests: true, AllowEpisodeRequests: true,
  ...o,
});

/** The core's fields, and a brick's own (a brick's, the audiobooks'…) beside them. */
export const visibilitySettings = (o: Partial<VisibilitySettingDto> & Record<string, unknown> = {}): VisibilitySettingDto => ({
  Visible: true, IsAdmin: false, AnnouncementText: '', AnnouncementLevel: 'green', IsChild: false, ...o,
});

// ---- Models/CatalogItem.cs (Api/CatalogController.cs)

const item = (o: Partial<CatalogItem> & Pick<CatalogItem, 'TmdbId' | 'MediaType' | 'Title'>): CatalogItem => ({
  PosterPath: `/poster-${o.TmdbId}.jpg`, BackdropPath: `/backdrop-${o.TmdbId}.jpg`,
  VoteAverage: 7.4, Available: false, Genres: [], Cast: [], Directors: [], Writers: [], Requested: false,
  ...o,
});

export const dune = item({
  TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', ReleaseDate: '2024-02-27', VoteAverage: 8.1,
  Overview: 'Paul Atréides s’unit à Chani et aux Fremen pour mener la révolte.', Available: true, JellyfinItemId: 'movie-dune',
});
export const monteCristo = item({
  TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo', ReleaseDate: '2024-06-28', VoteAverage: 8.2,
  Overview: 'Victime d’un complot, le jeune Edmond Dantès est arrêté le jour de son mariage pour un crime qu’il n’a pas commis.',
});
export const anatomie = item({ TmdbId: 915935, MediaType: 'movie', Title: 'Anatomie d’une chute', ReleaseDate: '2023-08-23', VoteAverage: 7.7 });
export const gladiator2 = item({ TmdbId: 558449, MediaType: 'movie', Title: 'Gladiator II', ReleaseDate: '2024-11-05', VoteAverage: 6.8 });
export const gladiator = item({ TmdbId: 98, MediaType: 'movie', Title: 'Gladiator', ReleaseDate: '2000-05-01', VoteAverage: 8.2 });
export const dune1984 = item({ TmdbId: 841, MediaType: 'movie', Title: 'Dune', ReleaseDate: '1984-12-14', VoteAverage: 6.3, PosterPath: undefined });
export const shogun = item({
  TmdbId: 126308, MediaType: 'tv', Title: 'Shōgun', ReleaseDate: '2024-02-27', VoteAverage: 8.6,
  Overview: 'En 1600, au Japon, le seigneur Yoshii Toranaga lutte pour sa vie face à ses ennemis du Conseil des régents.',
});
export const bear = item({ TmdbId: 136315, MediaType: 'tv', Title: 'The Bear', ReleaseDate: '2022-06-23', VoteAverage: 8.2, Available: true, JellyfinItemId: 'series-bear' });
export const simpsons = item({ TmdbId: 456, MediaType: 'tv', Title: 'Les Simpson', ReleaseDate: '1989-12-17', VoteAverage: 8.0 });
export const arcane = item({ TmdbId: 94605, MediaType: 'tv', Title: 'Arcane', ReleaseDate: '2021-11-06', VoteAverage: 8.7 });

export const catalog: CatalogItem[] = [dune, monteCristo, anatomie, gladiator2, gladiator, dune1984, shogun, bear, simpsons, arcane];

/**
 * A saga of films TMDB lists as a series (ViewLok's server, gateway/src/catalog/sagas.ts, 21/10/2026): the series' card,
 * then each part's, then the film of the same name and year; the second part in the library.
 */
const revolutionSeries = item({ TmdbId: 292496, MediaType: 'tv', Title: 'La Révolution Française', ReleaseDate: '1989-10-25', VoteAverage: 7.6 });
const revolutionPart = (n: number, name: string, o: Partial<CatalogItem> = {}) => item({
  ...revolutionSeries, PosterPath: `/still-292496-${n}.jpg`, SeasonNumber: 1, EpisodeNumber: n, EpisodeName: name, SagaPart: true, ...o,
});
export const revolutionSaga: CatalogItem[] = [
  revolutionSeries,
  revolutionPart(1, 'Les Années Lumière'),
  revolutionPart(2, 'Les Années Terribles', { Available: true, JellyfinItemId: 'series-revolution', EpisodeItemId: 'episode-terribles' }),
  item({ TmdbId: 4228, MediaType: 'movie', Title: 'La Révolution française', ReleaseDate: '1989-05-10', VoteAverage: 7.3, Available: true, JellyfinItemId: 'movie-revolution' }),
];

/** GET Catalog/Details: the list fields filled. */
export function details(mediaType: string, tmdbId: number): CatalogItem | null {
  const found = catalog.find((i) => i.MediaType === mediaType && i.TmdbId === tmdbId);
  if (!found) return null;
  const film = mediaType === 'movie';
  return {
    ...found,
    Genres: film ? ['Aventure', 'Drame'] : ['Drame', 'Action & Adventure'],
    Directors: [{ Id: 1000 + tmdbId, Name: film ? 'Matthieu Delaporte' : 'Rachel Kondo', Character: '' }],
    Writers: [],
    Cast: [{ Id: 2000 + tmdbId, Name: 'Pierre Niney', Character: 'Edmond Dantès', ProfilePath: '/cast.jpg' }],
    OriginalTitle: found.TmdbId === shogun.TmdbId ? 'Shōgun' : found.Title,
    Runtime: film ? 178 : 58,
    ImdbId: `tt${tmdbId}`,
    CollectionId: found.TmdbId === gladiator2.TmdbId ? 1069584 : undefined,
  };
}

export const trending: CatalogItem[] = [monteCristo, dune, shogun, anatomie, gladiator2, bear, arcane];
/** Popular: requested by someone here (Requested: true, any member's). */
export const popular: CatalogItem[] = [anatomie, arcane, simpsons].map((i) => ({ ...i, Requested: true }));
export const collections: Record<number, CatalogItem[]> = { 1069584: [gladiator, gladiator2] };

// ---- Models/Genre.cs

export const genres: Record<string, Genre[]> = {
  movie: [{ Id: 28, Name: 'Action' }, { Id: 18, Name: 'Drame' }, { Id: 878, Name: 'Science-Fiction' }, { Id: 35, Name: 'Comédie' }],
  tv: [{ Id: 18, Name: 'Drame' }, { Id: 14, Name: 'Fantastique' }, { Id: 878, Name: 'Science-Fiction' }, { Id: 16, Name: 'Animation' }],
};

/** GET Catalog/Discover: 45 titles per genre (or set of genres: "Drame + Comédie") and type, by pages of 20 (the last one short). */
export function discoverPage(mediaType: string, genreIds: number | number[], page: number): CatalogItem[] {
  const total = 45;
  const ids = Array.isArray(genreIds) ? genreIds : genreIds ? [genreIds] : [];
  const genre = ids.reduce((a, b) => a + b, 0);
  const names = ids.map((id) => genres[mediaType]?.find((g) => g.Id === id)?.Name).filter(Boolean);
  const name = names.length === ids.length && names.length ? names.join(' + ') : (mediaType === 'tv' ? 'Série' : 'Film');
  const out: CatalogItem[] = [];
  for (let n = (page - 1) * 20 + 1; n <= Math.min(total, page * 20); n++) {
    out.push(item({ TmdbId: 500_000 + genre * 1000 + n + (mediaType === 'tv' ? 100_000 : 0), MediaType: mediaType, Title: `${name} n°${n}`, ReleaseDate: `${2000 + (n % 25)}-01-15` }));
  }
  return out;
}

// ---- Models/Season.cs, Models/Episode.cs

export const seasons: Record<number, Season[]> = {
  [shogun.TmdbId]: [
    { SeasonNumber: 0, Name: 'Épisodes spéciaux', EpisodeCount: 2 },
    { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 3 },
    // A season still airing: its episodes go one by one.
    { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 3 },
  ],
  [bear.TmdbId]: [
    { SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 8 },
    { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 10 },
    { SeasonNumber: 3, Name: '', EpisodeCount: 10 },
  ],
  [simpsons.TmdbId]: Array.from({ length: 3 }, (_, i) => ({ SeasonNumber: i + 1, Name: `Saison ${i + 1}`, EpisodeCount: 22 })),
  [arcane.TmdbId]: [{ SeasonNumber: 1, Name: 'Saison 1', EpisodeCount: 9 }, { SeasonNumber: 2, Name: 'Saison 2', EpisodeCount: 9 }],
};

export function episodes(tmdbId: number, season: number): Episode[] {
  const count = seasons[tmdbId]?.find((s) => s.SeasonNumber === season)?.EpisodeCount ?? 0;
  const upcoming = tmdbId === shogun.TmdbId && season === 2;
  return Array.from({ length: count }, (_, i) => ({
    SeasonNumber: season,
    EpisodeNumber: i + 1,
    Name: `Épisode ${i + 1}`,
    // Season 2 of Shōgun: one aired, two to come (next week, the week after).
    AirDate: upcoming ? day(NOW + (i === 0 ? -10 : i * 7) * DAY) : day(Date.UTC(2024, 1, 27) + i * 7 * DAY),
    StillPath: `/still-${tmdbId}-${season}-${i + 1}.jpg`,
  }));
}

// ---- Models/QuotaInfo.cs (Api/QuotaController.cs; ReservedBytes is 0 for a member)

export const quota = (o: Partial<QuotaInfo> = {}): QuotaInfo => ({
  UsedBytes: Math.round(120.5 * GiB), ReservedBytes: 0, QuotaBytes: 500 * GiB, Unlimited: false, ...o,
});

// ---- Models/RequestRecord.cs (Api/RequestsController.cs)

export function record(o: Partial<RequestRecord> & Pick<RequestRecord, 'TmdbId' | 'MediaType' | 'Title' | 'Status'>): RequestRecord {
  return {
    Id: guid(`req-${o.TmdbId}-${o.Season ?? ''}-${o.Episode ?? ''}-${o.Status}`),
    UserId: ALICE,
    PosterPath: `/poster-${o.TmdbId}.jpg`,
    PresentEpisodes: 0,
    HeldForQuota: false,
    RequestedAt: instant(NOW - 5 * DAY),
    DesiredAt: instant(NOW - 5 * DAY),
    ...o,
  };
}

/** What Alice asked for, as most scenarios find it: a film waiting, a season of The Bear on its way. */
export const defaultMine = (): RequestRecord[] => [
  record({ TmdbId: anatomie.TmdbId, MediaType: 'movie', Title: anatomie.Title, ReleaseDate: anatomie.ReleaseDate, Status: 'Pending', EstimatedEpisodes: 1 }),
  record({ TmdbId: bear.TmdbId, MediaType: 'tv', Title: bear.Title, ReleaseDate: bear.ReleaseDate, Season: 3, Status: 'Approved', EstimatedEpisodes: 10,
    DecidedAt: instant(NOW - 4 * DAY), DispatchedAt: instant(NOW - 4 * DAY), DispatchAttemptedAt: instant(NOW - 4 * DAY) }),
];

/** "Mes demandes" with every status, a season asked episode by episode, and the live downloads. */
export function everyStatus(): { mine: RequestRecord[]; statuses: DownloadStatusDto[] } {
  // Read again for each test: late in a long run, the module's clock would make "tried a minute ago" ten minutes old (blocked).
  const NOW = Date.now();
  const ep = (n: number, status: RequestRecord['Status'], extra: Partial<RequestRecord> = {}) => record({
    TmdbId: arcane.TmdbId, MediaType: 'tv', Title: arcane.Title, ReleaseDate: day(NOW - 30 * DAY + n * 7 * DAY), Season: 2, Episode: n, Status: status,
    EstimatedEpisodes: 1, ...extra,
  });
  const mine: RequestRecord[] = [
    // Newest first, as the server lists them.
    record({ TmdbId: 11, MediaType: 'movie', Title: 'La Guerre des étoiles', ReleaseDate: '1977-05-25', Status: 'Denied', DecidedAt: instant(NOW - DAY) }),
    record({ TmdbId: 12, MediaType: 'movie', Title: 'Le Monde de Nemo', ReleaseDate: '2003-05-30', Status: 'Available',
      JellyfinItemId: 'movie-madmax', AvailableAt: instant(NOW - 2 * DAY), DecidedAt: instant(NOW - 3 * DAY) }),
    record({ TmdbId: 13, MediaType: 'movie', Title: 'Zootopie 2', ReleaseDate: day(NOW + 40 * DAY), Status: 'Approved',
      DesiredAt: instant(NOW + 40 * DAY), DecidedAt: instant(NOW - DAY) }),
    record({ TmdbId: 14, MediaType: 'movie', Title: 'Inception', ReleaseDate: '2010-07-16', Status: 'Available',
      JellyfinItemId: 'movie-amelie', AvailableAt: instant(NOW - 20 * DAY), DeletionRequestedAt: instant(NOW - DAY) }),
    record({ TmdbId: 15, MediaType: 'movie', Title: 'Matrix', ReleaseDate: '1999-03-31', Status: 'Approved',
      DispatchError: 'Radarr: movie not found', DispatchAttemptedAt: instant(NOW - 2 * 3_600_000), DecidedAt: instant(NOW - DAY) }),
    record({ TmdbId: 16, MediaType: 'movie', Title: 'Toy Story', ReleaseDate: '1995-11-22', Status: 'Approved',
      DispatchError: 'Radarr: timeout', DispatchAttemptedAt: instant(NOW - 60_000), DecidedAt: instant(NOW - DAY) }),
    record({ TmdbId: 17, MediaType: 'movie', Title: 'Interstellar', ReleaseDate: '2014-11-05', Status: 'Approved',
      DispatchedAt: instant(NOW - 3_600_000), DecidedAt: instant(NOW - DAY) }),
    record({ TmdbId: 18, MediaType: 'movie', Title: 'Joker', ReleaseDate: '2019-10-04', Status: 'Pending', HeldForQuota: true }),
    record({ TmdbId: 19, MediaType: 'movie', Title: 'Shang-Chi', ReleaseDate: '2021-09-15', Status: 'Approved', DecidedAt: instant(NOW - DAY) }),
    ep(1, 'Available', { JellyfinItemId: 'ep-s2e1', AvailableAt: instant(NOW - 10 * DAY) }),
    ep(2, 'Available', { JellyfinItemId: 'ep-s2e2', AvailableAt: instant(NOW - 3 * DAY) }),
    ep(3, 'Approved'),
    ep(4, 'Approved', { DesiredAt: instant(NOW + 5 * DAY), ReleaseDate: day(NOW + 5 * DAY) }),
    record({ TmdbId: 20, MediaType: 'movie', Title: 'The Batman', ReleaseDate: '2022-03-02', Status: 'Pending' }),
  ];
  const id = (tmdbId: number, episode?: number) => mine.find((r) => r.TmdbId === tmdbId && (episode === undefined || r.Episode === episode))!.Id;
  const statuses: DownloadStatusDto[] = [
    { RequestId: id(17), State: 'downloading', Percent: 42.4, TimeLeft: '00:12:00', SizeBytes: 4_200_000_000 },
    { RequestId: id(15), State: 'missing', Percent: 0, SizeBytes: 0 },
    { RequestId: id(13), State: 'unreleased', Percent: 0, SizeBytes: 0 },
    { RequestId: id(arcane.TmdbId, 3), State: 'importing', Percent: 100, SizeBytes: 1_100_000_000 },
  ];
  return { mine, statuses };
}

// ---- ViewLok's GET Catalog/Person/{id} (gateway/src/catalog/people.ts, 20/10/2026)

/** A person's credit on a catalogue title. */
const credit = (base: CatalogItem, o: Record<string, unknown> = {}) => ({
  ...base, Characters: ['Un rôle'], Jobs: [] as string[], Departments: [] as string[], Popularity: 10, VoteCount: 1000, EpisodeCount: null,
  Appearance: false, Short: false, ...o,
});

/** The people ViewLok's server knows: Timothée Chalamet (the library's, TMDB 1190668), Pierre Niney (the catalogue's cast). */
export function personPage(id: number): Record<string, unknown> | null {
  if (id === 1190668) {
    // More films than a row shows (20): "Voir plus…".
    const films = Array.from({ length: 22 }, (_, i) => credit(item({ TmdbId: 800000 + i, MediaType: 'movie', Title: `Film ${i + 1}`, ReleaseDate: `${2000 + i}-01-01` }),
      { VoteCount: 10 + i }));
    return {
      Id: 1190668, Name: 'Timothée Chalamet', KnownFor: 'Acting', Gender: 2, Birthday: '1995-12-27', Deathday: null,
      PlaceOfBirth: 'New York City, New York, USA', ProfilePath: '/chalamet.jpg',
      Biography: {
        Text: `Timothée Chalamet est un acteur franco-américain, né le 27 décembre 1995 à New York.\n\n${'Il se fait connaître du grand public avec Call Me by Your Name. '.repeat(8)}`,
        Source: 'wikipedia', Url: 'https://fr.wikipedia.org/wiki/Timoth%C3%A9e_Chalamet',
      },
      Credits: [
        credit(dune, { Characters: ['Paul Atréides'], VoteCount: 6000 }),
        credit(dune1984, { Characters: ['Figurant'], VoteCount: 1500 }),
        ...films,
        credit(bear, { Characters: ['Invité'], EpisodeCount: 1, VoteCount: 800 }),
        credit(item({ TmdbId: 700001, MediaType: 'movie', Title: 'Court métrage', ReleaseDate: '2012-05-01' }), { Short: true, VoteCount: 3 }),
        credit(item({ TmdbId: 700002, MediaType: 'tv', Title: 'Le Late Show', ReleaseDate: '2015-09-08' }), { Characters: ['Self'], Appearance: true, VoteCount: 5000 }),
      ],
    };
  }
  if (id === 2000 + monteCristo.TmdbId) {
    return {
      Id: id, Name: 'Pierre Niney', KnownFor: 'Acting', Gender: 2, Birthday: '1989-03-13', Deathday: null, PlaceOfBirth: 'Boulogne-Billancourt, France',
      ProfilePath: null, Biography: { Text: 'Pierre Niney est un acteur français.', Source: 'tmdb', Url: null },
      Credits: [credit(monteCristo, { Characters: ['Edmond Dantès'], VoteCount: 2000 })],
    };
  }
  return null;
}
