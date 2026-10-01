// The parts of JellyCrowd's HTTP API (plugin 1.4.3.0, under /JellyCrowd/ on the Jellyfin
// server) that ViewLok's member pages read. Mirrored from the C# models of
// LokLakh-s/JellyCrowd (Jellyfin.Plugin.JellyCrowd/Models/*.cs), as Jellyfin's JSON
// settings write them: PascalCase names, enums as their names, Guids as 32 hex characters
// without dashes, dates as ISO 8601 in UTC, null values left out. So every C# nullable is
// optional here, and every other property is always there (a C# default included: an
// empty list is [], not missing). The code still copes with a missing one.

// ---- settings

/** GET /JellyCrowd/Settings/Language, anonymous (Models/LanguageSettingDto.cs; Api/SettingsController.cs). */
export interface LanguageSettingDto {
  /** "auto" or a 2-letter code: JellyCrowd's own interface language. */
  Language: string;
  /** "Config mode": hidden from non-administrators, unless a per-user or group override says otherwise. */
  Hidden: boolean;
  CommentsEnabled: boolean;
  AllowUserRetrySearch: boolean;
  /** ViewLok's own (21/10/2026): playlists and collections in the app, the administrator's choice (absent: off). */
  PlaylistsEnabled?: boolean;
  CollectionsEnabled?: boolean;
  AnnouncementText: string;
  AnnouncementLevel: string;
  DiscordInviteUrl: string;
  SupportLinkUrl: string;
  /** ViewLok's own (09/12/2026): the account menu's « Donner mon avis », when the administrator set one (absent: none). */
  FeedbackLinkUrl?: string;
  GuideLinkUrl: string;
  GuideEnabled: boolean;
  SkipOutroEnabled: boolean;
  HideNativeDrawer: boolean;
  /** Films offered (catalogue and requests); true by default. */
  MoviesEnabled: boolean;
  /** Series offered (catalogue and requests); true by default. */
  SeriesEnabled: boolean;
  /** A whole series may be requested. */
  AllowSeriesRequests: boolean;
  /** A single season may be requested. */
  AllowSeasonRequests: boolean;
  /** A single episode may be requested. */
  AllowEpisodeRequests: boolean;
  /** ViewLok's own (19/10/2026): when the announcement ends (ISO); absent: never. */
  AnnouncementEndsAt?: string | null;
}

/** GET /JellyCrowd/Settings/Visibility, signed in (Models/VisibilitySettingDto.cs). */
export interface VisibilitySettingDto {
  /** Whether JellyCrowd is shown to this member: config mode and the overrides, decided by the server. */
  Visible: boolean;
  IsAdmin: boolean;
  AnnouncementText: string;
  AnnouncementLevel: string;
  /** A "child" account: age-filtered catalogue, no free-text search. */
  IsChild: boolean;
  /** ViewLok's own (19/10/2026): when the announcement ends (ISO); absent: never. */
  AnnouncementEndsAt?: string | null;
  /** ViewLok's own (12/11/2026): « Mauvais média » on a movie or an episode, Réglages › Médias signalés. */
  BadMedia?: boolean | null;
}

// ---- catalogue (Api/CatalogController.cs)

export type CatalogMediaType = 'movie' | 'tv';

/** A billed cast member or a director / writer (Models/CastMember.cs). */
export interface CastMember {
  Id: number;
  Name: string;
  /** May be empty. */
  Character: string;
  ProfilePath?: string;
}

/** One film or series from TMDB (Models/CatalogItem.cs). */
export interface CatalogItem {
  TmdbId: number;
  MediaType: CatalogMediaType | string;
  Title: string;
  Overview?: string;
  /** TMDB relative path ("/abc.jpg"). */
  PosterPath?: string;
  BackdropPath?: string;
  /** Release (film) or first air (series) date, "yyyy-MM-dd" as TMDB gives it. */
  ReleaseDate?: string;
  /** TMDB average, 0–10. */
  VoteAverage: number;
  /** In the Jellyfin library already. */
  Available: boolean;
  /** The Jellyfin item (32 hex) when available: its ViewLok page is /item/{id}. */
  JellyfinItemId?: string;
  /** Filled on details only (else empty). */
  Genres: string[];
  Cast: CastMember[];
  /** Directors (a film) or creators (a series). */
  Directors: CastMember[];
  Writers: CastMember[];
  OriginalTitle?: string;
  /** Minutes (a film, or a typical episode). */
  Runtime?: number;
  ImdbId?: string;
  /** ViewLok's server only: the title's trailer on YouTube, from TMDB. */
  TrailerUrl?: string | null;
  /** The TMDB collection (saga) a film belongs to. */
  CollectionId?: number;
  /** Calendar entries, and a saga's parts. */
  SeasonNumber?: number;
  EpisodeNumber?: number;
  EpisodeName?: string;
  /**
   * ViewLok's server only (search, 21/10/2026): one part of a saga of films TMDB lists as a series (a film and a
   * series of the same name and year; gateway/src/catalog/sagas.ts), shown after the series' own card…
   */
  SagaPart?: boolean;
  /** …and its episode in the library, when there (JellyfinItemId stays the series'). */
  EpisodeItemId?: string | null;
  /** Requested by ANY member (Popular and the calendar fill it): not this member's own request. */
  Requested: boolean;
  /** ViewLok's server only (15/11/2026, gateway/src/catalog/shelves.ts): a film filed in Documentaires or Humoristes. */
  Shelf?: MovieShelf | null;
}

/** Where ViewLok files a film that is not a plain one: Documentaires, Humoristes, Courts-métrages (11/12/2026). */
export type MovieShelf = 'documentary' | 'standup' | 'short';

/** A TMDB genre (Models/Genre.cs). */
export interface Genre {
  Id: number;
  Name: string;
}

/** A streaming platform of a region (Models/WatchProvider.cs; GET Catalog/Providers/{movie|tv}). */
export interface WatchProvider {
  /** TMDB's provider id (Discover's `watchProviders`). */
  Id: number;
  Name: string;
  /** TMDB relative path of its logo. */
  LogoPath?: string;
  /** Lower is more prominent in the region. */
  DisplayPriority: number;
}

/** A season as offered in the catalogue (Models/Season.cs); 0 is the specials. */
export interface Season {
  SeasonNumber: number;
  /** Empty when the source has none: shown as "Saison N". */
  Name: string;
  /** Unknown (absent) is not zero. */
  EpisodeCount?: number;
  /** ViewLok's server only: its first air date, "yyyy-MM-dd". */
  AirDate?: string;
  /** ViewLok's server only: its episodes out so far, when TMDB says. */
  AiredEpisodes?: number;
  /** ViewLok's server only: its episodes in the library, as this member sees it. */
  PresentEpisodes?: number;
}

/** A TMDB episode (Models/Episode.cs). */
export interface Episode {
  SeasonNumber: number;
  EpisodeNumber: number;
  Name: string;
  /** "yyyy-MM-dd", when known. */
  AirDate?: string;
  StillPath?: string;
  /** ViewLok's server only: in the library, as this member sees it. */
  Available?: boolean;
}

// ---- requests (Api/RequestsController.cs)

/** Models/RequestStatus.cs. */
export type RequestStatus = 'Pending' | 'Approved' | 'Denied' | 'Available';

/** A member's request (Models/RequestRecord.cs). Dates: ISO 8601, UTC. */
export interface RequestRecord {
  Id: string;
  UserId: string;
  TmdbId: number;
  MediaType: CatalogMediaType | string;
  Title: string;
  PosterPath?: string;
  ReleaseDate?: string;
  /** Null: a film or a whole series. */
  Season?: number;
  /** Null: a whole season (or film, or series). */
  Episode?: number;
  EstimatedEpisodes?: number;
  PresentEpisodes: number;
  ProgressAt?: string;
  /** Its name on the wire (status.ts also takes the enum's number, as JellyCrowd's own pages do). */
  Status: RequestStatus;
  /** Pending only because the member's quota is full: resumes by itself once space frees up. */
  HeldForQuota: boolean;
  /** ViewLok's own (09/12/2026): held because the server is short of room (HeldForQuota too); resumes by itself. */
  HeldForSpace?: boolean;
  RequestedAt: string;
  /** When it should be fetched (a release date in the future: scheduled). */
  DesiredAt?: string;
  DecidedAt?: string;
  DecidedBy?: string;
  /** The Jellyfin item once available. */
  JellyfinItemId?: string;
  AvailableAt?: string;
  DeletionRequestedAt?: string;
  DispatchedAt?: string;
  /** The last failure sending it to the download backend (English, for the admin). */
  DispatchError?: string;
  DispatchAttemptedAt?: string;
  NotFoundNotifiedAt?: string;
  /** A movie with no release date known yet: it waits for one (JellyCrowd 1.7). */
  AwaitingReleaseDate?: boolean;
  /** ViewLok's server only (15/11/2026): a film filed in Documentaires or Humoristes. */
  Shelf?: MovieShelf;
}

/** POST /JellyCrowd/Requests (Models/CreateRequestDto.cs). */
export interface CreateRequestDto {
  TmdbId: number;
  MediaType: CatalogMediaType;
  Title: string;
  PosterPath?: string | null;
  ReleaseDate?: string | null;
  Season?: number | null;
  Episode?: number | null;
  /** Null: now. */
  DesiredAt?: string | null;
}

/** The live state of a download (Services/ServarrQueueParser.cs, Services/ServarrItemState.cs). */
export type DownloadState = 'queued' | 'downloading' | 'importing' | 'completed' | 'warning' | 'missing' | 'unreleased';

/** GET /JellyCrowd/Requests/Mine/DownloadStatus (Models/DownloadStatusDto.cs): approved requests only. */
export interface DownloadStatusDto {
  RequestId: string;
  State: DownloadState | string;
  /** 0–100. */
  Percent: number;
  /** As Radarr / Sonarr word it ("00:12:34"). */
  TimeLeft?: string;
  /** 0 when unknown. */
  SizeBytes: number;
}

// ---- quota (Api/QuotaController.cs)

/** GET /JellyCrowd/Quota/Me (Models/QuotaInfo.cs). */
export interface QuotaInfo {
  /** Real size on disk of what the member owns. */
  UsedBytes: number;
  /** Upper bound of what requests in flight reserve; the server sends 0 to non-administrators. */
  ReservedBytes: number;
  /** 0 when unlimited. */
  QuotaBytes: number;
  Unlimited: boolean;
}
