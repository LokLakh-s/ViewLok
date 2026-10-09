// The JellyCrowd admin DTOs ViewLok reads and sends, mirrored from the plugin's C#
// (LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/Models/*.cs, checked against v1.5.0.0,
// whose admin API is the same as 1.4.3.0's).
//
// On the wire (Jellyfin's JsonDefaults, used by every plugin controller):
//   - property names in PascalCase;
//   - enums as their names ("Pending");
//   - Guids as 32 lower-case hex characters, no dashes ("N" format);
//   - nulls left out (WhenWritingNull): a C# nullable is an optional field here;
//   - DateTime as ISO 8601, with a "Z" when the value is UTC (see dates.ts for the
//     one case without an offset);
//   - collections are initialised in C#, so they are always present (maybe empty).

/** Models/RequestStatus.cs */
export type RequestStatus = 'Pending' | 'Approved' | 'Denied' | 'Available';

/** "movie" or "tv" (RequestRecord.MediaType and the other DTOs). */
export type MediaType = 'movie' | 'tv';

/** Models/RequestRecord.cs: a member's request, as GET /JellyCrowd/Requests lists them. */
export interface RequestRecord {
  Id: string;
  UserId: string;
  TmdbId: number;
  MediaType: MediaType | string;
  Title: string;
  PosterPath?: string;
  /** ISO date string captured from TMDB ("2021-10-22"), not a DateTime. */
  ReleaseDate?: string;
  Season?: number;
  Episode?: number;
  EstimatedEpisodes?: number;
  PresentEpisodes: number;
  ProgressAt?: string;
  Status: RequestStatus;
  /** Pending only because of the requester's disk quota (not waiting on an admin). */
  HeldForQuota: boolean;
  /** ViewLok's own (09/12/2026): held because the server is short of room (HeldForQuota too). */
  HeldForSpace?: boolean;
  RequestedAt: string;
  DesiredAt?: string;
  DecidedAt?: string;
  DecidedBy?: string;
  JellyfinItemId?: string;
  AvailableAt?: string;
  DeletionRequestedAt?: string;
  DispatchedAt?: string;
  /** The last dispatch failure (Radarr/Sonarr, webhook…), cleared on success. */
  DispatchError?: string;
  DispatchAttemptedAt?: string;
  NotFoundNotifiedAt?: string;
  /** A movie with no release date known yet: it waits for one (JellyCrowd 1.7). */
  AwaitingReleaseDate?: boolean;
  /** ViewLok's server only (15/11/2026, gateway/src/catalog/shelves.ts): a film filed in Documentaires, Humoristes or Courts-métrages. */
  Shelf?: 'documentary' | 'standup' | 'short';
}

/**
 * Models/DownloadStatusDto.cs: the live Radarr/Sonarr state of one request.
 * State: queued, downloading, importing, completed or warning (Web/catalog.lib.js also
 * knows missing and unreleased).
 */
export interface DownloadStatusDto {
  RequestId: string;
  State: string;
  Percent: number;
  TimeLeft?: string;
  SizeBytes: number;
}

/**
 * POST Requests/{id}/Torrent (ViewLok's own, 28/10/2026, gateway/src/servarr/pack-fallback.ts): what became of an
 * administrator's torrent for a show request. Outcome: sent, not-configured, not-a-series, not-in-sonarr, nothing-needed,
 * bad-source, not-found, no-torrent-file, busy, not-covering, rejected or failed.
 */
/** GET Torrents (ViewLok's own, 29/10/2026): ViewLok's torrents at the torrent client, each step apart, tied to their *arr and request. */
export interface TorrentDto {
  Hash: string;
  Name: string;
  Category: string;
  Phase: 'queued' | 'remote' | 'local' | 'done' | 'error';
  Stopped: boolean;
  Stalled: boolean;
  /** The client tells the copy of its files to the storage apart, a second step (Local*). */
  Copy: boolean;
  RemoteProgress: number;
  RemoteSpeed: number;
  Seeds: number;
  LocalProgress: number;
  LocalSpeed: number;
  EtaSeconds: number | null;
  SizeBytes: number;
  Files: number;
  FilesTotal: number;
  AddedAt: string;
  Error: string | null;
  RetryAt: string | null;
  Arr: 'sonarr' | 'radarr' | null;
  Title: string | null;
  Episodes: string | null;
  Request: { Id: string; Title: string; Season: number | null; Episode: number | null; UserName: string } | null;
}

export interface TorrentsDto {
  Configured: boolean;
  Reachable: boolean;
  Items: TorrentDto[];
}

export interface GiveTorrentResultDto {
  Outcome: string;
  Season?: number;
  Episode?: number | null;
  Files?: number;
  SizeBytes?: number;
  Release?: string;
  /** not-covering: the episodes of Season the torrent lacks. */
  Lacking?: number[];
  /** rejected: Sonarr's reasons, as it writes them. */
  Reasons?: string[];
  Reason?: string;
}

/** Models/RetryAllResultDto.cs */
export interface RetryAllResultDto {
  Retried: number;
  Failed: number;
  Total: number;
}

/** Models/OwnerDto.cs */
export interface OwnerDto {
  Name: string;
  SinceUtc?: string;
}

/** Models/MediaOwnershipDto.cs: a title (or a season / an episode) and who owns it. */
export interface MediaOwnershipDto {
  MediaType: MediaType | string;
  TmdbId: number;
  Title: string;
  PosterPath?: string;
  Season?: number;
  Episode?: number;
  Owners: OwnerDto[];
}

/** Models/MediaHolderDto.cs (JellyCrowd 1.9): a member owning a media, and how. */
export interface MediaHolderDto {
  UserId: string;
  Name: string;
  SinceUtc?: string;
  /** Owned through the whole show. */
  WholeShow?: boolean;
  /** Only these episodes of the season. */
  Episodes?: number[];
  /** They asked for its deletion (theirs until it is done). */
  Leaving?: boolean;
}

/** Models/OwnedMediaDto.cs (JellyCrowd 1.9, GET Ownership): a movie or a season of the library and its owners. */
export interface OwnedMediaDto {
  JellyfinItemId: string;
  MediaType: MediaType | string;
  TmdbId: number;
  Title: string;
  PosterPath?: string;
  Season?: number;
  SizeBytes: number;
  Owners: MediaHolderDto[];
  /** ViewLok's own (16/10/2026): the show a season belongs to, to delete it whole (absent from JellyCrowd). */
  SeriesItemId?: string;
  /** ViewLok's own (20/10/2026): when anyone last watched it (ISO); null: never in ViewLok's history; absent: JellyCrowd. */
  LastPlayedAt?: string | null;
  /** ViewLok's own (20/10/2026): its library (a season, its show's); absent or null: not known. */
  LibraryId?: string | null;
  LibraryName?: string | null;
}

/** ViewLok's own (19/10/2026, GET Maintenance/Duplicates): a movie or an episode in more than one file. */
export interface DuplicateDto {
  /** The version Jellyfin lists. */
  ItemId: string;
  Type: 'Movie' | 'Episode';
  Name: string;
  SeriesName?: string;
  SeasonNumber?: number;
  EpisodeNumber?: number;
  /** Who files this kind of title: Sonarr (an episode) or Radarr (a movie). */
  Backend: 'Sonarr' | 'Radarr';
  Files: DuplicateFileDto[];
}

/** ViewLok's own (20/10/2026, GET Maintenance/Tasks): one of ViewLok's tasks on the dashboard; a null is left out. */
export interface ViewLokTaskDto {
  Id: 'dispatch' | 'deletion' | 'genres' | 'livetv';
  LastRunAt?: string | null;
  /** None while ViewLok may not act (or the task is stopped). */
  NextRunAt?: string | null;
  Running: boolean;
  LastError?: string | null;
}

/** One file of a DuplicateDto, by the id of its version. */
export interface DuplicateFileDto {
  ItemId: string;
  Path: string;
  Size?: number;
  DateCreated?: string;
  /** Whether Sonarr or Radarr knows this file; absent when it could not be asked. */
  KnownByBackend?: boolean;
  /** An episode's copy that Sonarr does not know (POST Maintenance/Duplicates/{ItemId}/Delete). */
  Deletable: boolean;
}

/** Models/OwnershipChangeDto.cs: the body of POST Ownership/Give and Ownership/Remove. */
export interface OwnershipChangeDto {
  UserIds: string[];
  Media: { MediaType: string; TmdbId: number; Title: string; PosterPath: string | null; Season: number | null }[];
}

/** Models/OwnershipChangeResult.cs: what a Give or a Remove did, per member and media. */
export interface OwnershipChangeResult {
  Given: number;
  AlreadyOwned: number;
  Removed: number;
  NotOwned: number;
  Failed: number;
}

/** Models/AdminCreateRequestDto.cs: the body of POST /JellyCrowd/Requests/AssignOwner. */
export interface AdminCreateRequestDto {
  UserId: string;
  TmdbId: number;
  MediaType: MediaType | string;
  Title: string;
  PosterPath?: string;
  ReleaseDate?: string;
  Season?: number;
  Episode?: number;
  Status?: RequestStatus;
}

/**
 * Models/AdminEditRequestDto.cs (the same in v1.4.3.0): the body of POST /JellyCrowd/Requests/{id}/Edit. The server
 * replaces all four fields (JsonRequestStore.AdminUpdateAsync), so each one is always sent:
 * a missing Season would turn a season request into a whole series.
 */
export interface AdminEditRequestDto {
  /** RequestStatus as its number, as JellyCrowd's own page sends it (Web/admin.js adminEdit). */
  Status: number;
  Season: number | null;
  Episode: number | null;
  /** A day ("2026-10-15", what a date field gives), the server's own value when unchanged, or null. */
  DesiredAt: string | null;
}

/** Models/ModeratedReviewDto.cs: a member's review (rating and text), for moderation. */
export interface ModeratedReviewDto {
  Id: string;
  MediaType: MediaType | string;
  TmdbId: number;
  /** May be empty for old reviews. */
  Title: string;
  UserName: string;
  /** 1–10, or 0 for an old text-only review. */
  Rating: number;
  Text: string;
  CreatedAt: string;
  Hidden: boolean;
}

/**
 * Models/MediaReport.cs: a member's problem report. A general one (not about a title)
 * has TmdbId 0 and an empty MediaType and Title.
 */
export interface MediaReport {
  Id: string;
  MediaType: MediaType | '' | string;
  TmdbId: number;
  Title: string;
  /** JellyCrowd 1.11: the season a series report is about (absent: the whole title). */
  Season?: number;
  /** The episode within Season (absent: the whole season or title). */
  Episode?: number;
  /** The library item of the page it was filed from ('' or absent: none). */
  ItemId?: string;
  UserId: string;
  UserName: string;
  Message: string;
  /** bug, subtitles, audio, quality, account or other (ReportsController.KnownTypes). */
  Type: string;
  CreatedAt: string;
  Resolved: boolean;
  AdminResponse: string;
}

/** Models/ResolveReportDto.cs: the body of POST /JellyCrowd/Reports/{id}/Resolve. */
export interface ResolveReportDto {
  Response?: string;
}

/** Models/PollOptionViewDto.cs (as the admin sees it: tally and voter names). */
export interface PollOptionViewDto {
  Id: string;
  Text: string;
  Votes: number;
  /** Share of voters, so a multi-choice poll can add up to more than 100. */
  Percent: number;
  Voters: string[];
}

/** Models/PollAdminDto.cs */
export interface PollAdminDto {
  Id: string;
  Question: string;
  Options: PollOptionViewDto[];
  MultiChoice: boolean;
  ShowResults: boolean;
  CreatedAt: string;
  ClosesAt?: string;
  /** Still accepting votes (not closed by hand, deadline not passed). */
  Open: boolean;
  /** Closed by hand. */
  Closed: boolean;
  /** Empty: everyone. */
  GroupIds: string[];
  TotalVotes: number;
  NotVoted: string[];
  /** Only before the first vote. */
  Editable: boolean;
}

/** Models/PollDto.cs: the body of POST /JellyCrowd/Polls and POST /JellyCrowd/Polls/{id}. */
export interface PollDto {
  Question: string;
  Options: string[];
  MultiChoice: boolean;
  ShowResults: boolean;
  /** UTC; null: open until closed by hand. */
  ClosesAt: string | null;
  GroupIds: string[];
}

/** Models/GroupSummaryDto.cs */
export interface GroupSummaryDto {
  Id: string;
  Name: string;
  MemberCount: number;
}

/** Models/GroupsAdminDto.cs: GET /JellyCrowd/Groups (read only here: groups stay in Jellyfin's dashboard). */
export interface GroupsAdminDto {
  Groups: GroupSummaryDto[];
  /** The groups the announcement targets; empty: everyone. */
  AnnouncementGroupIds: string[];
}

/** Models/UserQuotaInfoDto.cs: one member's disk quota (GET /JellyCrowd/Quota/All). */
export interface UserQuotaInfoDto {
  UserId: string;
  /** Available media, at their real size on disk. */
  UsedBytes: number;
  /**
   * What in-flight requests reserve: a configured estimate per episode, sized for the
   * worst case. An upper bound, never a median (QuotaService.ReservationBytes).
   */
  ReservedBytes: number;
  /** 0 when unlimited. */
  QuotaBytes: number;
  Unlimited: boolean;
}

/** Models/StatsItemDto.cs */
export interface StatsItemDto {
  ItemId: string;
  Name: string;
  Plays: number;
  Minutes: number;
}

/** Models/StatsUserDto.cs */
export interface StatsUserDto {
  UserId: string;
  Name: string;
  Plays: number;
  Minutes: number;
}

/** Models/StatsRecentDto.cs */
export interface StatsRecentDto {
  UserName: string;
  Label: string;
  Type: string;
  PlayedAtUtc: string;
  Minutes: number;
}

/** Models/StatsDayDto.cs: Date is a UTC day, "yyyy-MM-dd". */
export interface StatsDayDto {
  Date: string;
  Plays: number;
  Minutes: number;
}

/** Models/StatsOverviewDto.cs: GET /JellyCrowd/Stats/Overview?windowDays= */
export interface StatsOverviewDto {
  /** 0: all time. */
  WindowDays: number;
  TotalPlays: number;
  TotalMinutes: number;
  UniqueUsers: number;
  LibraryMovies: number;
  LibraryShows: number;
  LibraryEpisodes: number;
  TopMovies: StatsItemDto[];
  TopShows: StatsItemDto[];
  TopUsers: StatsUserDto[];
  Recent: StatsRecentDto[];
  Daily: StatsDayDto[];
  DataSinceUtc?: string;
}

/** Models/UserDashboardDto.cs: GET /JellyCrowd/Stats/User/{userId}?windowDays= */
export interface UserDashboardDto {
  WindowDays: number;
  TotalPlays: number;
  TotalMinutes: number;
  TopMovies: StatsItemDto[];
  TopShows: StatsItemDto[];
  Recent: StatsRecentDto[];
  RequestsTotal: number;
  RequestsPending: number;
  RequestsApproved: number;
  RequestsAvailable: number;
  RequestsDenied: number;
  QuotaUsedBytes: number;
  QuotaTotalBytes: number;
  QuotaUnlimited: boolean;
  DataSinceUtc?: string;
  RankByMinutes: number;
  RankedUsers: number;
  Daily: StatsDayDto[];
  ByLibrary: StatsItemDto[];
}

/** Models/StatsSessionDto.cs: who is watching right now. */
export interface StatsSessionDto {
  UserName: string;
  Label: string;
  Type: string;
  Client: string;
  PositionPercent: number;
  Paused: boolean;
}

/** Models/ImportResultDto.cs */
export interface ImportResultDto {
  Found: boolean;
  Scanned: number;
  Imported: number;
}

/** A request « Supprimer partout » removes or leaves (ViewLok's own: GET Maintenance/Items/{id}/Removal). */
export interface RemovalRequestDto {
  Id: string;
  UserId: string;
  UserName: string;
  Status: string;
  Season?: number;
  Episode?: number;
}

/** What « Supprimer partout » would delete (ViewLok's server; nulls are left out of the answer). */
export interface RemovalPlanDto {
  ItemId: string;
  Kind: 'movie' | 'series' | 'season' | 'episode' | 'other';
  Name: string;
  SeriesName?: string;
  MediaType?: MediaType;
  TmdbId?: number;
  Season?: number;
  Episode?: number;
  /** The backend the title leaves, none when none acts. */
  Backend?: 'radarr' | 'sonarr';
  /** ViewLok acts (LOKVIEW_ACTIVE): the deletion can be made. */
  Active: boolean;
  /** The requests within the scope, deleted with it. */
  Removed: RemovalRequestDto[];
  /** The broader ones, kept (their owners keep the rest). */
  Kept: RemovalRequestDto[];
}

/** What the unowned cleanup would delete now (ViewLok's server: GET Maintenance/Unowned). */
export interface UnownedPlanDto {
  Libraries: { Id: string; Name: string }[];
  Considered: number;
  Titles: number;
  Limit: number;
  /** Titles ViewLok did not release itself (an expiry, a deletion, a removal): the guard counts these (21/12/2026). */
  Unexplained?: number;
  Candidates: { ItemId: string; Kind: RemovalPlanDto['Kind']; Name: string; SeriesName?: string; Season?: number; Episode?: number; Library: string; SizeBytes: number; AddedAt?: string }[];
  Skipped: { ItemId: string; Name: string; Library: string; Reason: 'no-tmdb' | 'recent' | 'misidentified' }[];
}

/** Models/LibraryMediaItem.cs: GET /JellyCrowd/Maintenance/Media (orphans first, then largest). */
export interface LibraryMediaItem {
  JellyfinItemId: string;
  TmdbId: number;
  MediaType: MediaType | string;
  /** A series is listed per season. */
  Season?: number;
  Title: string;
  SizeBytes: number;
  /** 0: an orphan (owned by nobody). */
  OwnerCount: number;
}

/** Models/VisibilitySettingDto.cs: GET /JellyCrowd/Settings/Visibility */
export interface VisibilitySettingDto {
  Visible: boolean;
  IsAdmin: boolean;
  /** An admin always gets the current announcement, whatever its audience. */
  AnnouncementText: string;
  AnnouncementLevel: string;
  /** ViewLok's own (19/10/2026): when the announcement ends (ISO); absent: never. */
  AnnouncementEndsAt?: string | null;
  IsChild: boolean;
}

/** Models/AnnouncementDto.cs: the body of POST /JellyCrowd/Settings/Announcement. */
export interface AnnouncementDto {
  /** Empty clears the announcement. */
  Text: string;
  /** green, yellow or red (anything else is stored as green). */
  Level: string;
  /** Empty: everyone. The server REPLACES the audience with this list. */
  GroupIds: string[];
  /** ViewLok's own (19/10/2026): when it ends (ISO, to come); absent or null: never. Replaced too. */
  EndsAt?: string | null;
}

// ---- Utilisateurs › Stockage (ViewLok's server, 09/12/2026: gateway/src/requests/storage-routes.ts)

/** The storage guard: the space on the media's disk, the free share kept, whether new downloads wait. */
export interface StorageSpaceDto {
  Enabled: boolean;
  Readable: boolean;
  TotalBytes: number;
  FreeBytes: number;
  /** What the downloads on their way will take. */
  ReservedBytes: number;
  FreePercent: number;
  ThresholdBytes: number;
  Holding: boolean;
}

/** Where a member's quota comes from: the general one, or what comes before it. */
export type QuotaSource = 'Default' | 'Override' | 'Group' | 'Child';

export interface StorageMemberDto {
  UserId: string;
  Name: string;
  Source: QuotaSource;
  UsedBytes: number;
  ReservedBytes: number;
  QuotaBytes: number;
  Unlimited: boolean;
}

/** A brick's server may add to it (bricks/types.ts, StorageSection). */
export interface StorageDto {
  Space: StorageSpaceDto;
  Members: StorageMemberDto[];
}
