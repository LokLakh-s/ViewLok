// JellyCrowd's admin API, answered inside the browser for the e2e tests (hooked into
// e2e/mocks.ts). Bodies are shaped exactly like the plugin's C# DTOs once Jellyfin's
// JsonDefaults have serialised them (LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/
// Models/*.cs): PascalCase, enums by name, Guids as 32 hex characters, nulls left out,
// UTC dates with a Z. Each test gets its own copy of the data, so actions stick within it.
//
// Every admin endpoint answers 403 to a non-administrator, as RequiresElevation does.

import type { Request, Route } from '@playwright/test';
import { brand } from '../src/brand';
import type {
  AdminEditRequestDto, DownloadStatusDto, GroupsAdminDto, LibraryMediaItem, MediaOwnershipDto, MediaReport, ModeratedReviewDto, OwnedMediaDto, PollAdminDto, PollDto,
  RequestRecord, StatsOverviewDto, StatsSessionDto, UserDashboardDto, UserQuotaInfoDto, TorrentDto,
} from '../src/lib/jellycrowd/admin/types';
import type { Account } from '../src/lib/jellyfin/accounts';
import { user } from './fixtures';

const GIB = 1024 ** 3;

/** Member ids, as Jellyfin writes Guids ("N" format). */
export const MEMBERS = {
  bob: 'b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0',
  chloe: 'c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4',
  djamel: 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1',
  emma: 'e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5',
} as const;

const ADMIN_ID = 'a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0';
const hex = (seed: string) => seed.repeat(32).slice(0, 32);

/** "Now" for the server's own timestamps (DecidedAt, DeletionRequestedAt…). */
const NOW = '2026-10-01T10:00:00.0000000Z';

/** Models/RequestStatus.cs, by number (AdminEditRequestDto.Status is read as either). */
const STATUS_NAMES: RequestRecord['Status'][] = ['Pending', 'Approved', 'Denied', 'Available'];

/**
 * A DateTime the server read from a body, as it writes it back: a bare day ("2026-10-15")
 * becomes midnight, written with Jellyfin's JsonDateTimeConverter (no milliseconds: seven
 * zeros and a Z, see src/lib/jellycrowd/admin/dates.ts); a full timestamp stays as sent.
 */
const asServerDate = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.0000000Z` : value);

/** A policy as Jellyfin 12.1 writes one (Models/Users/UserPolicy.cs), the fields the account page reads. */
export const accountPolicy = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  IsAdministrator: false, IsHidden: true, IsDisabled: false, EnableRemoteAccess: true, EnableCollectionManagement: false, EnableSubtitleManagement: false,
  EnableLyricManagement: false, EnableLiveTvAccess: true, EnableLiveTvManagement: false, EnableMediaPlayback: true, EnableAudioPlaybackTranscoding: true,
  EnableVideoPlaybackTranscoding: true, EnablePlaybackRemuxing: true, ForceRemoteSourceTranscoding: false, EnableContentDeletion: false,
  EnableContentDeletionFromFolders: [], EnableContentDownloading: true, EnableRemoteControlOfOtherUsers: false, EnableSharedDeviceControl: true,
  EnableAllFolders: true, EnabledFolders: [], EnableAllChannels: true, EnabledChannels: [], EnableAllDevices: true, EnabledDevices: [],
  RemoteClientBitrateLimit: 0, LoginAttemptsBeforeLockout: -1, MaxActiveSessions: 0, SyncPlayAccess: 'CreateAndJoinGroups',
  AuthenticationProviderId: 'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider',
  PasswordResetProviderId: 'Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider',
  MaxParentalRating: null, BlockUnratedItems: [], AllowedTags: [], BlockedTags: [], AccessSchedules: [], EnableUserPreferenceAccess: true,
  ...o,
});

/** GET /Users (Jellyfin UserDto, the fields read). */
export const users: Account[] = [
  { Id: user.Id, Name: user.Name, Policy: accountPolicy({ IsAdministrator: true }), HasConfiguredPassword: true, LastActivityDate: '2026-10-01T09:58:00.0000000Z' },
  { Id: MEMBERS.bob, Name: 'Bob', Policy: accountPolicy(), HasConfiguredPassword: true, LastActivityDate: '2026-09-30T21:14:00.0000000Z' },
  { Id: MEMBERS.chloe, Name: 'Chloé', Policy: accountPolicy({ IsDisabled: true }), HasConfiguredPassword: true, LastActivityDate: '2026-08-12T18:02:00.0000000Z' },
  { Id: MEMBERS.djamel, Name: 'Djamel', Policy: accountPolicy({ EnableAllFolders: false, EnabledFolders: ['F1F1F1F1-F1F1-F1F1-F1F1-F1F1F1F1F1F1'] }), HasConfiguredPassword: true },
  { Id: MEMBERS.emma, Name: 'Emma', Policy: accountPolicy(), HasConfiguredPassword: false, LastActivityDate: '2026-10-01T08:30:00.0000000Z' },
];

/** A call to Jellyfin's account routes (Dashboard → Utilisateurs), with its body. */
export interface AccountCall { method: string; path: string; query: URLSearchParams; body: unknown }

/** Models/RequestRecord.cs, newest first (JsonRequestStore.GetAllAsync). */
function requests(): RequestRecord[] {
  return [
    { Id: hex('11'), UserId: MEMBERS.bob, TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', PosterPath: '/dune2.jpg',
      ReleaseDate: '2024-02-27', EstimatedEpisodes: 1, PresentEpisodes: 0, Status: 'Pending', HeldForQuota: false,
      RequestedAt: '2026-09-30T18:12:00.0000000Z', DesiredAt: '2026-09-30T18:12:00.0000000Z' },
    { Id: hex('22'), UserId: MEMBERS.chloe, TmdbId: 872585, MediaType: 'movie', Title: 'Oppenheimer', ReleaseDate: '2023-07-19',
      EstimatedEpisodes: 1, PresentEpisodes: 0, Status: 'Pending', HeldForQuota: true, RequestedAt: '2026-09-29T09:40:00.0000000Z' },
    { Id: hex('33'), UserId: MEMBERS.djamel, TmdbId: 136315, MediaType: 'tv', Title: 'The Bear', ReleaseDate: '2022-06-23', Season: 3,
      EstimatedEpisodes: 10, PresentEpisodes: 2, ProgressAt: '2026-09-28T03:00:00.0000000Z', Status: 'Approved', HeldForQuota: false,
      RequestedAt: '2026-09-27T21:05:00.0000000Z', DecidedAt: '2026-09-27T22:00:00.0000000Z', DecidedBy: ADMIN_ID,
      DispatchedAt: '2026-09-27T22:00:01.0000000Z', DispatchError: 'Sonarr: no release found for S03E05', DispatchAttemptedAt: '2026-09-30T06:00:00.0000000Z' },
    { Id: hex('44'), UserId: MEMBERS.emma, TmdbId: 95396, MediaType: 'tv', Title: 'Severance', ReleaseDate: '2022-02-17', Season: 2,
      EstimatedEpisodes: 10, PresentEpisodes: 0, Status: 'Pending', HeldForQuota: false, RequestedAt: '2026-09-26T14:30:00.0000000Z' },
    { Id: hex('55'), UserId: MEMBERS.bob, TmdbId: 77338, MediaType: 'movie', Title: 'Intouchables', ReleaseDate: '2011-11-02',
      EstimatedEpisodes: 1, PresentEpisodes: 0, Status: 'Available', HeldForQuota: false, RequestedAt: '2026-09-10T10:00:00.0000000Z',
      DecidedAt: '2026-09-10T11:00:00.0000000Z', DecidedBy: ADMIN_ID, JellyfinItemId: hex('9a'), AvailableAt: '2026-09-11T02:00:00.0000000Z',
      DispatchedAt: '2026-09-10T11:00:02.0000000Z' },
    { Id: hex('66'), UserId: MEMBERS.chloe, TmdbId: 536869, MediaType: 'movie', Title: 'Cats', ReleaseDate: '2019-12-19',
      EstimatedEpisodes: 1, PresentEpisodes: 0, Status: 'Denied', HeldForQuota: false, RequestedAt: '2026-09-05T08:00:00.0000000Z',
      DecidedAt: '2026-09-05T09:00:00.0000000Z', DecidedBy: ADMIN_ID },
    { Id: hex('77'), UserId: MEMBERS.bob, TmdbId: 94605, MediaType: 'tv', Title: 'Arcane', ReleaseDate: '2021-11-06',
      EstimatedEpisodes: 18, PresentEpisodes: 0, Status: 'Approved', HeldForQuota: false, RequestedAt: '2026-09-02T19:00:00.0000000Z',
      DecidedAt: '2026-09-02T19:30:00.0000000Z', DecidedBy: ADMIN_ID, DispatchedAt: '2026-09-02T19:30:01.0000000Z' },
  ];
}

/** Models/DownloadStatusDto.cs */
const downloads: DownloadStatusDto[] = [
  { RequestId: hex('33'), State: 'downloading', Percent: 41.7, TimeLeft: '00:12:30', SizeBytes: 9 * GIB },
  { RequestId: hex('77'), State: 'queued', Percent: 0, SizeBytes: 0 },
];

/** Models/MediaOwnershipDto.cs (OwnerDto.cs), by title then season. */
const ownerships: MediaOwnershipDto[] = [
  { MediaType: 'movie', TmdbId: 77338, Title: 'Intouchables', Owners: [{ Name: 'Bob', SinceUtc: '2026-09-11T02:00:00.0000000Z' }] },
  { MediaType: 'tv', TmdbId: 95396, Title: 'Severance', PosterPath: '/severance.jpg', Season: 1,
    Owners: [{ Name: 'Chloé', SinceUtc: '2026-08-01T10:00:00.0000000Z' }, { Name: 'Emma', SinceUtc: '2026-08-03T10:00:00.0000000Z' }] },
];

/** Models/ModeratedReviewDto.cs, newest first. */
function comments(): ModeratedReviewDto[] {
  return [
    { Id: hex('c1'), MediaType: 'movie', TmdbId: 693134, Title: 'Dune : Deuxième partie', UserName: 'Bob', Rating: 9,
      Text: 'Une claque visuelle, à voir sur grand écran.', CreatedAt: '2026-09-29T20:00:00.0000000Z', Hidden: false },
    { Id: hex('c2'), MediaType: 'tv', TmdbId: 95396, Title: 'Severance', UserName: 'Chloé', Rating: 3,
      Text: 'Spoiler : Mark découvre que… (réponse trop longue et hors sujet)', CreatedAt: '2026-09-28T20:00:00.0000000Z', Hidden: false },
    { Id: hex('c3'), MediaType: 'movie', TmdbId: 536869, Title: '', UserName: 'Djamel', Rating: 0, Text: 'Ancien avis sans note.',
      CreatedAt: '2026-08-02T20:00:00.0000000Z', Hidden: true },
  ];
}

/** Models/MediaReport.cs, newest first (a general report has no title, TmdbId 0). */
function reports(): MediaReport[] {
  return [
    // Filed from the episode's page (JellyCrowd 1.11: its season, episode and item).
    { Id: hex('f1'), MediaType: 'tv', TmdbId: 136315, Title: 'The Bear', Season: 2, Episode: 1, ItemId: 'ep-bear-s2e1', UserId: MEMBERS.djamel,
      UserName: 'Djamel', Message: 'Les sous-titres sont décalés de 2 secondes.', Type: 'subtitles', CreatedAt: '2026-09-30T21:00:00.0000000Z',
      Resolved: false, AdminResponse: '' },
    { Id: hex('f2'), MediaType: '', TmdbId: 0, Title: '', UserId: MEMBERS.emma, UserName: 'Emma',
      Message: 'Je ne peux plus me connecter depuis la télé.', Type: 'account', CreatedAt: '2026-09-29T08:00:00.0000000Z',
      Resolved: false, AdminResponse: '' },
    { Id: hex('f3'), MediaType: 'movie', TmdbId: 77338, Title: 'Intouchables', UserId: MEMBERS.bob, UserName: 'Bob',
      Message: 'Pas de VF.', Type: 'audio', CreatedAt: '2026-09-12T08:00:00.0000000Z', Resolved: true, AdminResponse: 'VF ajoutée.' },
  ];
}

/** Models/GroupsAdminDto.cs (GroupSummaryDto.cs). */
const groups: GroupsAdminDto = {
  Groups: [
    { Id: hex('91'), Name: 'Famille', MemberCount: 3 },
    { Id: hex('92'), Name: 'Amis', MemberCount: 8 },
  ],
  AnnouncementGroupIds: [],
};

/** Models/PollAdminDto.cs (PollOptionViewDto.cs), newest first. */
function polls(): PollAdminDto[] {
  return [{
    Id: hex('a1'), Question: 'Quelle soirée ciné en octobre ?', MultiChoice: false, ShowResults: true, CreatedAt: '2026-09-20T10:00:00.0000000Z',
    ClosesAt: '2026-10-10T18:00:00.0000000Z', Open: true, Closed: false, GroupIds: [hex('92')], TotalVotes: 3, Editable: false,
    Options: [
      { Id: hex('b1'), Text: 'Horreur', Votes: 2, Percent: 67, Voters: ['Bob', 'Chloé'] },
      { Id: hex('b2'), Text: 'Comédie', Votes: 1, Percent: 33, Voters: ['Emma'] },
    ],
    NotVoted: ['Djamel'],
  }];
}

/** Models/UserQuotaInfoDto.cs: members with requests only (QuotaController.All). */
const quotas: UserQuotaInfoDto[] = [
  { UserId: MEMBERS.bob, UsedBytes: Math.round(120.4 * GIB), ReservedBytes: 30 * GIB, QuotaBytes: 200 * GIB, Unlimited: false },
  { UserId: MEMBERS.chloe, UsedBytes: Math.round(212.5 * GIB), ReservedBytes: 0, QuotaBytes: 200 * GIB, Unlimited: false },
  { UserId: MEMBERS.djamel, UsedBytes: Math.round(64.2 * GIB), ReservedBytes: 45 * GIB, QuotaBytes: 0, Unlimited: true },
  { UserId: MEMBERS.emma, UsedBytes: 40 * GIB, ReservedBytes: 12 * GIB, QuotaBytes: 300 * GIB, Unlimited: false },
];

/** Models/StatsOverviewDto.cs (StatsItemDto, StatsUserDto, StatsRecentDto, StatsDayDto). */
function overview(windowDays: number): StatsOverviewDto {
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 8, 2 + i));
    const plays = [3, 5, 2, 0, 7, 9, 4][i % 7]!;
    return { Date: d.toISOString().slice(0, 10), Plays: plays, Minutes: plays * 52.5 };
  });
  return {
    WindowDays: windowDays, TotalPlays: 142, TotalMinutes: 7380.5, UniqueUsers: 4, LibraryMovies: 412, LibraryShows: 58, LibraryEpisodes: 2310,
    TopMovies: [
      { ItemId: hex('d1'), Name: 'Dune : Deuxième partie', Plays: 9, Minutes: 1490 },
      { ItemId: hex('d2'), Name: 'Intouchables', Plays: 6, Minutes: 672 },
    ],
    TopShows: [
      { ItemId: hex('d3'), Name: 'Severance', Plays: 31, Minutes: 1612 },
      { ItemId: hex('d4'), Name: 'The Bear', Plays: 18, Minutes: 540 },
    ],
    TopUsers: [
      { UserId: MEMBERS.bob, Name: 'Bob', Plays: 61, Minutes: 3200 },
      { UserId: MEMBERS.emma, Name: 'Emma', Plays: 44, Minutes: 2100 },
    ],
    Recent: [
      { UserName: 'Emma', Label: 'Severance · S1E4', Type: 'Episode', PlayedAtUtc: '2026-09-30T20:45:00.0000000Z', Minutes: 51 },
      { UserName: 'Bob', Label: 'Dune : Deuxième partie', Type: 'Movie', PlayedAtUtc: '2026-09-30T19:02:00.0000000Z', Minutes: 166 },
    ],
    Daily: windowDays === 7 ? days.slice(-7) : days,
    DataSinceUtc: '2026-03-14T09:00:00.0000000Z',
  };
}

/** Models/UserDashboardDto.cs */
function dashboard(windowDays: number): UserDashboardDto {
  return {
    WindowDays: windowDays, TotalPlays: 61, TotalMinutes: 3200, RequestsTotal: 3, RequestsPending: 1, RequestsApproved: 1, RequestsAvailable: 1,
    RequestsDenied: 0, QuotaUsedBytes: Math.round(120.4 * GIB), QuotaTotalBytes: 200 * GIB, QuotaUnlimited: false,
    TopMovies: [{ ItemId: hex('d2'), Name: 'Intouchables', Plays: 2, Minutes: 224 }],
    TopShows: [{ ItemId: hex('d3'), Name: 'Severance', Plays: 12, Minutes: 610 }],
    Recent: [{ UserName: 'Bob', Label: 'Dune : Deuxième partie', Type: 'Movie', PlayedAtUtc: '2026-09-30T19:02:00.0000000Z', Minutes: 166 }],
    DataSinceUtc: '2026-03-14T09:00:00.0000000Z', RankByMinutes: 1, RankedUsers: 4, Daily: [], ByLibrary: [],
  };
}

/** Models/StatsSessionDto.cs */
const sessions: StatsSessionDto[] = [
  { UserName: 'Emma', Label: 'Severance · S1E5', Type: 'Episode', Client: brand.name, PositionPercent: 37, Paused: false },
];

/** Models/LibraryMediaItem.cs: orphans first, then largest (LibraryMaintenanceController.GetMedia). */
function libraryMedia(): LibraryMediaItem[] {
  return [
    { JellyfinItemId: hex('e1'), TmdbId: 194, MediaType: 'movie', Title: 'Le Fabuleux Destin d’Amélie Poulain', SizeBytes: Math.round(8.4 * GIB), OwnerCount: 0 },
    { JellyfinItemId: hex('e2'), TmdbId: 1399, MediaType: 'tv', Season: 1, Title: 'Game of Thrones', SizeBytes: Math.round(31.2 * GIB), OwnerCount: 0 },
    { JellyfinItemId: hex('e3'), TmdbId: 95396, MediaType: 'tv', Season: 1, Title: 'Severance', SizeBytes: Math.round(22.7 * GIB), OwnerCount: 2 },
    { JellyfinItemId: hex('9a'), TmdbId: 77338, MediaType: 'movie', Title: 'Intouchables', SizeBytes: Math.round(4.1 * GIB), OwnerCount: 1 },
  ];
}

/** Models/OwnedMediaDto.cs (JellyCrowd 1.9, GET Ownership): the library's movies and seasons with their owners. */
function ownedMedia(): OwnedMediaDto[] {
  return [
    { JellyfinItemId: hex('e2'), TmdbId: 1399, MediaType: 'tv', Season: 1, SeriesItemId: hex('e4'), Title: 'Game of Thrones', SizeBytes: Math.round(31.2 * GIB), Owners: [],
      LastPlayedAt: null, LibraryId: 'lib-series', LibraryName: 'Séries' },
    { JellyfinItemId: hex('9a'), TmdbId: 77338, MediaType: 'movie', Title: 'Intouchables', SizeBytes: Math.round(4.1 * GIB),
      Owners: [{ UserId: MEMBERS.bob, Name: 'Bob', SinceUtc: '2026-09-11T02:00:00.0000000Z' }], LastPlayedAt: '2026-09-28T20:00:00.000Z',
      LibraryId: 'lib-films', LibraryName: 'Films' },
    { JellyfinItemId: hex('e1'), TmdbId: 194, MediaType: 'movie', Title: 'Le Fabuleux Destin d’Amélie Poulain', SizeBytes: Math.round(8.4 * GIB), Owners: [],
      LastPlayedAt: null, LibraryId: 'lib-films', LibraryName: 'Films' },
    { JellyfinItemId: hex('e3'), TmdbId: 95396, MediaType: 'tv', Season: 1, SeriesItemId: hex('e5'), Title: 'Severance', PosterPath: '/severance.jpg', SizeBytes: Math.round(22.7 * GIB),
      Owners: [{ UserId: MEMBERS.chloe, Name: 'Chloé', SinceUtc: '2026-08-01T10:00:00.0000000Z', WholeShow: true },
        { UserId: MEMBERS.emma, Name: 'Emma', SinceUtc: '2026-08-03T10:00:00.0000000Z', Episodes: [1, 2] }],
      // ViewLok's own (20/10/2026): when anyone last watched it.
      LastPlayedAt: '2026-09-30T21:00:00.000Z', LibraryId: 'lib-series', LibraryName: 'Séries' },
  ];
}

export interface JellyCrowdCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface JellyCrowdMockOptions {
  /** JellyCrowd is missing (404 everywhere) or not ready (503). */
  status?: 404 | 503;
  /** Admin endpoints refuse (403) even though Settings/Visibility says IsAdmin. */
  forbidAdmin?: boolean;
  /** Settings/Visibility's IsAdmin, when it should differ from the session. */
  visibilityIsAdmin?: boolean;
  /** More of Settings/Visibility's flags for an administrator (ViewLok's own: BadMedia…). */
  visibility?: Record<string, unknown>;
  /** The torrent client tells the copy to the storage apart (a brick's client): the season copying rather than downloading. */
  torrentCopy?: boolean;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const empty = (route: Route, status = 204) => route.fulfill({ status, headers: CORS });

/**
 * The handler for one page: answers JellyCrowd's admin routes and GET /Users (true), or
 * leaves the call to the other mocks (false).
 */
/**
 * The site's torrents (29/10/2026), as a plain qBittorrent tells them: a season downloading, a film queued, one finding no
 * one, one failed. `copy`: as a brick's client tells them, the season copying to the storage, the files counted.
 */
function torrents(copy = false): TorrentDto[] {
  const base: TorrentDto = {
    Hash: '1'.repeat(40), Name: 'The.Bear.S03.MULTi.1080p.WEB-DL.x265', Category: 'tv-sonarr', Phase: 'remote', Stopped: false, Stalled: false, Copy: copy,
    RemoteProgress: 0.62, RemoteSpeed: 5_900_000, Seeds: 12, LocalProgress: 0, LocalSpeed: 0, EtaSeconds: 1340, SizeBytes: 18_500_000_000,
    Files: 0, FilesTotal: 0, AddedAt: '2026-10-29T10:00:00.000Z', Error: null, RetryAt: null, Arr: 'sonarr', Title: 'The Bear', Episodes: 'S03E01-E10',
    Request: { Id: 'r', Title: 'The Bear', Season: 3, Episode: null, UserName: 'Alice' },
  };
  const copied = { Phase: 'local', RemoteProgress: 1, RemoteSpeed: 0, Seeds: 0, LocalProgress: 0.62, LocalSpeed: 5_900_000, Files: 10, FilesTotal: 28 } as const;
  return [
    copy ? { ...base, ...copied } : base,
    { ...base, Hash: '2'.repeat(40), Name: 'Dune.Part.Two.2024.MULTi.2160p.WEB-DL', Category: 'radarr', Phase: 'queued', RemoteProgress: 0, RemoteSpeed: 0,
      Seeds: 0, EtaSeconds: null, SizeBytes: 24_600_000_000, AddedAt: '2026-10-29T11:20:00.000Z',
      Arr: 'radarr', Title: 'Dune: Part Two', Episodes: null, Request: { Id: 'd', Title: 'Dune : Deuxième partie', Season: null, Episode: null, UserName: 'Camille' } },
    { ...base, Hash: '3'.repeat(40), Name: 'Dark.Hole.S01.VOSTFR.1080p.WEB', Phase: 'remote', Stalled: true, RemoteProgress: 0.02, RemoteSpeed: 0, Seeds: 0,
      EtaSeconds: null, SizeBytes: 10_900_000_000, AddedAt: '2026-10-28T06:00:00.000Z', Title: 'Dark Hole', Episodes: 'S01E01-E12',
      Request: { Id: 'h', Title: 'Dark Hole', Season: 1, Episode: null, UserName: 'Bob' } },
    { ...base, Hash: '4'.repeat(40), Name: 'Monster.S04.FRENCH.720p.HDTV', Category: 'tv-sonarr', Phase: 'error', RemoteProgress: 0, RemoteSpeed: 0, Seeds: 0, EtaSeconds: null,
      SizeBytes: 6_200_000_000, AddedAt: '2026-10-26T09:00:00.000Z', Error: copy ? 'No peer after 30 minutes' : null, Arr: null, Title: null,
      Episodes: null, Request: null },
  ];
}

/**
 * The admin API ([Authorize(Policy = "RequiresElevation")]) this mock answers. Any other
 * /JellyCrowd call is the member API, answered by e2e/jellycrowd-mocks.ts.
 */
const ADMIN_ROUTES: [method: string | null, path: RegExp][] = [
  ['POST', /^Settings\/Announcement$/],
  ['GET', /^Groups$/],
  ['GET', /^Requests$/],
  [null, /^Requests\/(All\/DownloadStatus|Ownerships)$/],
  ['GET', /^Ownership$/],
  ['POST', /^Ownership\/(Give|Remove)$/],
  ['POST', /^Requests\/(RetryAll|AssignOwner)$/],
  ['POST', /^Requests\/[0-9a-f]{32}\/(Approve|Deny|Retry|Edit|DeleteMedia|Delete|Torrent)$/],
  ['GET', /^Torrents$/],
  ['POST', /^Torrents\/[0-9a-f]{40}\/(Stop|Start|Delete)$/],
  [null, /^Comments\/All$/],
  ['POST', /^Comments\/[0-9a-f]{32}\/(Hide|Show|Delete)$/],
  ['GET', /^Reports$/],
  ['POST', /^Reports\/[0-9a-f]{32}\/(Resolve|Delete)$/],
  [null, /^Polls\/All$/],
  ['POST', /^Polls(\/[0-9a-f]{32}(\/(Close|Reopen|Delete))?)?$/],
  [null, /^Quota\/All$/],
  [null, /^Stats\/(Overview|User\/[0-9a-f]{32}|Sessions|ImportPlaybackReporting)$/],
  [null, /^Maintenance\/Media(\/[0-9a-f]{32}\/Delete)?$/],
];

/** Whether a JellyCrowd call (path after /JellyCrowd/) is one of the admin API's. */
export const isAdminRoute = (method: string, sub: string) =>
  ADMIN_ROUTES.some(([m, re]) => (m === null || m === method) && re.test(sub));

export function jellycrowdAdminMock(isAdmin: boolean, options: JellyCrowdMockOptions = {}) {
  const state = {
    requests: requests(), comments: comments(), reports: reports(), polls: polls(), media: libraryMedia(), owned: ownedMedia(),
    announcement: { text: 'Maintenance du serveur samedi à 22 h.', level: 'yellow', groupIds: [] as string[] },
    accounts: JSON.parse(JSON.stringify(users)) as Account[],
    accountCalls: [] as AccountCall[],
    torrents: torrents(options.torrentCopy),
  };
  const calls: JellyCrowdCall[] = [];

  /** Jellyfin's account routes, as 12.1 answers them (an administrator's session). */
  async function accountRoute(req: Request, url: URL, route: Route): Promise<boolean> {
    const p = url.pathname;
    const method = req.method();
    const byId = (id: string | null) => state.accounts.find((a) => a.Id.toLowerCase() === (id ?? '').replace(/-/g, '').toLowerCase());
    const one = /^\/Users\/([0-9a-f]{32})(\/Policy)?$/i.exec(p);
    const known = p === '/Users' || p === '/Users/New' || p === '/Users/Password' || !!one
      || ['/Localization/ParentalRatings', '/Devices', '/Channels', '/Auth/Providers', '/Auth/PasswordResetProviders'].includes(p);
    if (!known) return false;
    // Read only once the route is known to be an account one: other POSTs carry bodies that are not JSON (an image).
    const body = method === 'POST' && req.postData() ? (req.postDataJSON() as Record<string, unknown>) : undefined;
    state.accountCalls.push({ method, path: p, query: url.searchParams, body });
    if (p === '/Users' && method === 'GET') return json(route, state.accounts).then(() => true);
    if (p === '/Users' && method === 'POST') {
      const a = byId(url.searchParams.get('userId'));
      if (!a) return empty(route, 404).then(() => true);
      a.Name = String(body?.Name ?? a.Name);
      return empty(route).then(() => true);
    }
    if (p === '/Users/New' && method === 'POST') {
      const name = String(body?.Name ?? '');
      if (state.accounts.some((a) => a.Name?.toLowerCase() === name.toLowerCase())) {
        return route.fulfill({ status: 400, contentType: 'text/plain', headers: CORS, body: `A user with the name '${name}' already exists.` }).then(() => true);
      }
      const created = { Id: hex('9e').slice(0, 30) + String(state.accounts.length).padStart(2, '0'), Name: name, HasConfiguredPassword: !!body?.Password, Policy: accountPolicy() };
      state.accounts.push(created);
      return json(route, created).then(() => true);
    }
    if (p === '/Users/Password' && method === 'POST') {
      const a = byId(url.searchParams.get('userId'));
      if (!a) return empty(route, 404).then(() => true);
      a.HasConfiguredPassword = true;
      return empty(route).then(() => true);
    }
    if (one) {
      const a = byId(one[1]!);
      if (!a) return empty(route, 404).then(() => true);
      if (one[2] && method === 'POST') { a.Policy = body as Account['Policy']; return empty(route).then(() => true); }
      if (method === 'DELETE') { state.accounts.splice(state.accounts.indexOf(a), 1); return empty(route).then(() => true); }
      return json(route, a).then(() => true);
    }
    if (p === '/Localization/ParentalRatings') {
      return json(route, [{ Name: 'TP', Value: 0 }, { Name: 'FR-10', Value: 10 }, { Name: '10', Value: 10 }, { Name: 'FR-12', Value: 12 }, { Name: 'FR-16', Value: 16 }, { Name: 'FR-18', Value: 18 }]).then(() => true);
    }
    if (p === '/Devices') {
      return json(route, { Items: [{ Id: 'dev-pixel', Name: 'Pixel 8', AppName: brand.name }, { Id: 'dev-tv', Name: 'Salon', AppName: 'Jellyfin Android TV' }] }).then(() => true);
    }
    if (p === '/Channels') return json(route, { Items: [] }).then(() => true);
    if (p === '/Auth/Providers') return json(route, [{ Name: 'DefaultAuthenticationProvider', Id: 'Jellyfin.Server.Implementations.Users.DefaultAuthenticationProvider' }]).then(() => true);
    return json(route, [{ Name: 'DefaultPasswordResetProvider', Id: 'Jellyfin.Server.Implementations.Users.DefaultPasswordResetProvider' }]).then(() => true);
  }

  async function handle(req: Request, url: URL, route: Route): Promise<boolean> {
    const p = url.pathname;
    if (p === '/Users' && req.method() === 'GET' && !isAdmin) {
      await empty(route, 403);
      return true;
    }
    if (isAdmin && await accountRoute(req, url, route)) return true;
    if (!p.startsWith('/JellyCrowd/')) return false;
    const method = req.method();
    const body = method === 'POST' && req.postData() ? (req.postDataJSON() as unknown) : undefined;
    calls.push({ method, path: p, query: url.searchParams, body });
    if (options.status) {
      await empty(route, options.status);
      return true;
    }
    const sub = p.slice('/JellyCrowd/'.length);

    // A member session (no admin options): the member mock answers, with its own visibility.
    if (sub === 'Settings/Visibility' && method === 'GET' && !isAdmin && options.visibilityIsAdmin === undefined) return false;
    if (sub === 'Settings/Visibility' && method === 'GET') {
      await json(route, {
        Visible: true, IsAdmin: options.visibilityIsAdmin ?? isAdmin,
        AnnouncementText: state.announcement.text, AnnouncementLevel: state.announcement.level, IsChild: false, ...options.visibility,
      });
      return true;
    }
    // Everything below is [Authorize(Policy = "RequiresElevation")]; the rest is the member API.
    if (!isAdminRoute(method, sub)) return false;
    // Retry is [Authorize] only: a member may retry their own request (the member mock answers).
    if (!isAdmin && /^Requests\/[0-9a-f]{32}\/Retry$/.test(sub)) return false;
    if (!isAdmin || options.forbidAdmin) {
      await empty(route, 403);
      return true;
    }

    const found = <T extends { Id: string }>(list: T[], id: string) => list.find((x) => x.Id === id);
    let m: RegExpExecArray | null;

    if (sub === 'Settings/Announcement' && method === 'POST') {
      const dto = body as { Text: string; Level: string; GroupIds: string[] };
      state.announcement = { text: dto.Text.trim(), level: dto.Level, groupIds: dto.GroupIds };
      await empty(route);
    } else if (sub === 'Groups' && method === 'GET') {
      await json(route, { ...groups, AnnouncementGroupIds: state.announcement.groupIds });
    } else if (sub === 'Requests' && method === 'GET') {
      await json(route, state.requests);
    } else if (sub === 'Requests/All/DownloadStatus') {
      await json(route, downloads);
    } else if (sub === 'Requests/Ownerships') {
      await json(route, ownerships);
    } else if (sub === 'Ownership' && method === 'GET') {
      await json(route, state.owned);
    } else if ((sub === 'Ownership/Give' || sub === 'Ownership/Remove') && method === 'POST') {
      // As OwnershipService: per member and media, given or already owned; removed or not owned.
      const dto = body as { UserIds: string[]; Media: { MediaType: string; TmdbId: number; Season: number | null }[] };
      const result = { Given: 0, AlreadyOwned: 0, Removed: 0, NotOwned: 0, Failed: 0 };
      const giving = sub === 'Ownership/Give';
      for (const m of dto.Media) {
        // A show without a season: the whole show, every season of it.
        const whole = m.MediaType === 'tv' && m.Season === null;
        const items = state.owned.filter((o) => o.TmdbId === m.TmdbId && o.MediaType === m.MediaType && (whole || (o.Season ?? null) === m.Season));
        if (items.length === 0) { result.Failed++; continue; }
        for (const userId of dto.UserIds) {
          const has = items.every((item) => item.Owners.some((o) => o.UserId === userId));
          if (giving) {
            if (has) result.AlreadyOwned++;
            else {
              for (const item of items) {
                if (item.Owners.some((o) => o.UserId === userId)) continue;
                item.Owners.push({ UserId: userId, Name: users.find((u) => u.Id === userId)?.Name ?? '?', SinceUtc: NOW, ...(whole ? { WholeShow: true } : {}) });
              }
              result.Given++;
            }
          } else if (items.some((item) => item.Owners.some((o) => o.UserId === userId))) {
            for (const item of items) item.Owners = item.Owners.filter((o) => o.UserId !== userId);
            result.Removed++;
          } else result.NotOwned++;
        }
      }
      await json(route, result);
    } else if (sub === 'Requests/RetryAll' && method === 'POST') {
      const total = state.requests.filter((r) => r.Status === 'Approved').length;
      await json(route, { Retried: total, Failed: 0, Total: total });
    } else if (sub === 'Requests/AssignOwner' && method === 'POST') {
      const dto = body as { UserId: string; TmdbId: number; MediaType: string; Title: string; Season?: number };
      await json(route, { Id: hex('ab'), UserId: dto.UserId, TmdbId: dto.TmdbId, MediaType: dto.MediaType, Title: dto.Title, PresentEpisodes: 0,
        Status: 'Available', HeldForQuota: false, RequestedAt: '2026-10-01T10:00:00.0000000Z', AvailableAt: '2026-10-01T10:00:00.0000000Z',
        ...(dto.Season != null ? { Season: dto.Season } : {}) });
    } else if ((m = /^Requests\/([0-9a-f]{32})\/(Approve|Deny|Retry)$/.exec(sub)) && method === 'POST') {
      const r = found(state.requests, m[1]!);
      if (!r) await empty(route, 404);
      else if (m[2] === 'Retry' && r.Status !== 'Approved') await json(route, 'Only an approved request can be retried.', 409);
      else {
        if (m[2] !== 'Retry') {
          r.Status = m[2] === 'Approve' ? 'Approved' : 'Denied';
          r.HeldForQuota = false;
          r.DecidedAt = '2026-10-01T10:00:00.0000000Z';
          r.DecidedBy = ADMIN_ID;
        } else {
          delete r.DispatchError;
        }
        await json(route, r);
      }
    } else if (sub === 'Torrents' && method === 'GET') {
      await json(route, { Configured: true, Reachable: true, Items: state.torrents });
    } else if ((m = /^Torrents\/([0-9a-f]{40})\/(Stop|Start|Delete)$/.exec(sub)) && method === 'POST') {
      // ViewLok's own (29/10/2026, gateway/src/servarr/downloads.ts): one followed by an *arr is replaced, else removed.
      const x = state.torrents.find((y) => y.Hash === m![1]);
      if (!x) await empty(route, 404);
      else {
        let outcome: string | undefined;
        if (m[2] === 'Stop') x.Stopped = true;
        else if (m[2] === 'Start') Object.assign(x, { Stopped: false, Phase: x.Phase === 'error' ? 'queued' : x.Phase, Error: null });
        else {
          state.torrents = state.torrents.filter((y) => y !== x);
          outcome = x.Arr ? 'replaced' : 'removed';
        }
        await json(route, { Outcome: outcome, Configured: true, Reachable: true, Items: state.torrents });
      }
    } else if ((m = /^Requests\/([0-9a-f]{32})\/Torrent$/.exec(sub)) && method === 'POST') {
      // ViewLok's own (28/10/2026, gateway/src/servarr/pack-fallback.ts): a page ending in 379783 is sent; any other
      // torrent lacks two episodes of the season.
      const r = found(state.requests, m[1]!);
      const source = (body as { Source?: string } | undefined)?.Source ?? '';
      if (!r) await empty(route, 404);
      else if (source.endsWith('379783')) await json(route, { Outcome: 'sent', Season: r.Season ?? 1, Episode: null, Files: 10, SizeBytes: 3_071_000_000, Release: 'The Bear S01-S03 MULTi 1080p' });
      else await json(route, { Outcome: 'not-covering', Season: r.Season ?? 1, Lacking: [9, 10] });
    } else if ((m = /^Requests\/([0-9a-f]{32})\/Edit$/.exec(sub)) && method === 'POST') {
      // RequestsController.Edit → JsonRequestStore.AdminUpdateAsync: the four fields replaced.
      const r = found(state.requests, m[1]!);
      const dto = body as AdminEditRequestDto | undefined;
      if (!dto) await json(route, 'A payload is required.', 400);
      else if (!r) await empty(route, 404);
      else {
        r.Status = STATUS_NAMES[dto.Status] ?? 'Pending';
        r.HeldForQuota = false;
        if (dto.Season == null) delete r.Season; else r.Season = dto.Season;
        if (dto.Episode == null) delete r.Episode; else r.Episode = dto.Episode;
        if (dto.DesiredAt == null) delete r.DesiredAt; else r.DesiredAt = asServerDate(dto.DesiredAt);
        if (r.Status === 'Available' && !r.AvailableAt) r.AvailableAt = NOW;
        await json(route, r);
      }
    } else if ((m = /^Requests\/([0-9a-f]{32})\/DeleteMedia$/.exec(sub)) && method === 'POST') {
      // JsonRequestStore.AdminFlagDeletionAsync: an available request not flagged yet, else 404.
      const r = found(state.requests, m[1]!);
      if (!r || r.Status !== 'Available' || r.DeletionRequestedAt) await empty(route, 404);
      else {
        r.DeletionRequestedAt = NOW;
        await json(route, r);
      }
    } else if ((m = /^Requests\/([0-9a-f]{32})\/Delete$/.exec(sub)) && method === 'POST') {
      // RequestsController.Delete: the record only (204), 404 when unknown.
      const r = found(state.requests, m[1]!);
      if (!r) await empty(route, 404);
      else {
        state.requests = state.requests.filter((x) => x !== r);
        await empty(route);
      }
    } else if (sub === 'Comments/All') {
      await json(route, state.comments);
    } else if ((m = /^Comments\/([0-9a-f]{32})\/(Hide|Show|Delete)$/.exec(sub)) && method === 'POST') {
      const c = found(state.comments, m[1]!);
      if (!c) await empty(route, 404);
      else {
        if (m[2] === 'Delete') state.comments = state.comments.filter((x) => x !== c);
        else c.Hidden = m[2] === 'Hide';
        await empty(route);
      }
    } else if (sub === 'Reports' && method === 'GET') {
      await json(route, state.reports);
    } else if ((m = /^Reports\/([0-9a-f]{32})\/(Resolve|Delete)$/.exec(sub)) && method === 'POST') {
      const r = found(state.reports, m[1]!);
      if (!r) await empty(route, 404);
      else if (m[2] === 'Delete') {
        state.reports = state.reports.filter((x) => x !== r);
        await empty(route);
      } else {
        r.Resolved = true;
        const note = (body as { Response?: string } | undefined)?.Response;
        if (note?.trim()) r.AdminResponse = note.trim();
        await json(route, r);
      }
    } else if (sub === 'Polls/All') {
      await json(route, state.polls);
    } else if (sub === 'Polls' && method === 'POST') {
      const dto = body as PollDto;
      const poll: PollAdminDto = {
        Id: hex(String(state.polls.length + 1).padStart(2, 'f').slice(-2)), Question: dto.Question, MultiChoice: dto.MultiChoice, ShowResults: dto.ShowResults,
        CreatedAt: '2026-10-01T10:00:00.0000000Z', Open: true, Closed: false, GroupIds: dto.GroupIds, TotalVotes: 0, Editable: true,
        Options: dto.Options.map((text, i) => ({ Id: hex(`0${i}`), Text: text, Votes: 0, Percent: 0, Voters: [] })),
        NotVoted: ['Bob', 'Chloé', 'Djamel', 'Emma'],
        ...(dto.ClosesAt ? { ClosesAt: dto.ClosesAt } : {}),
      };
      state.polls = [poll, ...state.polls];
      await json(route, poll);
    } else if ((m = /^Polls\/([0-9a-f]{32})$/.exec(sub)) && method === 'POST') {
      const poll = found(state.polls, m[1]!);
      if (!poll) await empty(route, 404);
      else if (poll.TotalVotes > 0) await json(route, 'This poll already has votes and can no longer be edited.', 409);
      else {
        const dto = body as PollDto;
        Object.assign(poll, { Question: dto.Question, MultiChoice: dto.MultiChoice, ShowResults: dto.ShowResults, GroupIds: dto.GroupIds,
          Options: dto.Options.map((text, i) => ({ Id: hex(`0${i}`), Text: text, Votes: 0, Percent: 0, Voters: [] })) });
        await json(route, poll);
      }
    } else if ((m = /^Polls\/([0-9a-f]{32})\/(Close|Reopen|Delete)$/.exec(sub)) && method === 'POST') {
      const poll = found(state.polls, m[1]!);
      if (!poll) await empty(route, 404);
      else if (m[2] === 'Delete') {
        state.polls = state.polls.filter((x) => x !== poll);
        await empty(route);
      } else {
        poll.Closed = m[2] === 'Close';
        poll.Open = !poll.Closed;
        await json(route, poll);
      }
    } else if (sub === 'Quota/All') {
      await json(route, quotas);
    } else if (sub === 'Stats/Overview') {
      await json(route, overview(Number(url.searchParams.get('windowDays') ?? 30)));
    } else if ((m = /^Stats\/User\/([0-9a-f]{32})$/.exec(sub))) {
      await json(route, dashboard(Number(url.searchParams.get('windowDays') ?? 30)));
    } else if (sub === 'Stats/Sessions') {
      await json(route, sessions);
    } else if (sub === 'Stats/ImportPlaybackReporting' && method === 'POST') {
      await json(route, { Found: false, Scanned: 0, Imported: 0 });
    } else if (sub === 'Maintenance/Media' && method === 'GET') {
      const orphansOnly = url.searchParams.get('orphansOnly') === 'true';
      await json(route, state.media.filter((x) => !orphansOnly || x.OwnerCount === 0));
    } else if ((m = /^Maintenance\/Media\/([0-9a-f]{32})\/Delete$/.exec(sub)) && method === 'POST') {
      // As ViewLok's server: the item (a show takes its seasons along) leaves both lists at once.
      const before = state.media.length + state.owned.length;
      state.media = state.media.filter((x) => x.JellyfinItemId !== m![1]);
      state.owned = state.owned.filter((x) => x.JellyfinItemId !== m![1] && x.SeriesItemId !== m![1]);
      await empty(route, state.media.length + state.owned.length < before ? 204 : 404);
    } else {
      return false;
    }
    return true;
  }

  return { handle, calls, state };
}
