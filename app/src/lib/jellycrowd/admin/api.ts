// JellyCrowd's admin HTTP API, as ViewLok calls it: same server, same token and
// MediaBrowser header as every Jellyfin call (lib/jellyfin/client.ts). Admin endpoints
// carry [Authorize(Policy = "RequiresElevation")]: a non-administrator gets a 403.
// Source of each endpoint: LokLakh-s/JellyCrowd, Jellyfin.Plugin.JellyCrowd/Api/.
//
// Writes are POSTs (JellyCrowd has no PUT nor DELETE routes); those answering 204 resolve
// to undefined.

import type { JellyfinClient } from '../../jellyfin/client';
import type { User } from '../../jellyfin/types';
import type {
  AdminCreateRequestDto, AdminEditRequestDto, AnnouncementDto, DownloadStatusDto, DuplicateDto, GroupsAdminDto, ImportResultDto, LibraryMediaItem, ViewLokTaskDto,
  MediaOwnershipDto, MediaReport, OwnedMediaDto, OwnershipChangeDto, OwnershipChangeResult, ModeratedReviewDto, PollAdminDto, PollDto, RemovalPlanDto, RequestRecord, ResolveReportDto,
  RetryAllResultDto, StatsOverviewDto, StatsSessionDto, StorageDto, UnownedPlanDto, UserDashboardDto, UserQuotaInfoDto, VisibilitySettingDto, GiveTorrentResultDto, TorrentsDto } from './types';

type Signal = AbortSignal | undefined;
const id = (value: string) => encodeURIComponent(value);
const JC = '/JellyCrowd';

export const adminApi = {
  // ---- SettingsController.cs
  /** GET Settings/Visibility: whether the caller is an admin (and the current announcement). */
  visibility: (c: JellyfinClient, signal?: Signal) => c.request<VisibilitySettingDto>('GET', `${JC}/Settings/Visibility`, { signal }),
  /** POST Settings/Announcement (204). */
  setAnnouncement: (c: JellyfinClient, body: AnnouncementDto) => c.request<void>('POST', `${JC}/Settings/Announcement`, { body }),

  // ---- GroupsController.cs (read only: groups are managed in Jellyfin's dashboard)
  /** GET Groups: the groups, for the audience of a poll or of the announcement. */
  groups: (c: JellyfinClient, signal?: Signal) => c.request<GroupsAdminDto>('GET', `${JC}/Groups`, { signal }),

  // ---- RequestsController.cs
  /** GET Requests: every request, newest first. */
  requests: (c: JellyfinClient, signal?: Signal) => c.request<RequestRecord[]>('GET', `${JC}/Requests`, { signal }),
  /** GET Requests/All/DownloadStatus: the Radarr/Sonarr queue, per request. */
  downloadStatus: (c: JellyfinClient, signal?: Signal) => c.request<DownloadStatusDto[]>('GET', `${JC}/Requests/All/DownloadStatus`, { signal }),
  /** POST Requests/{id}/Approve: the request, approved (and sent to the download backend). */
  approve: (c: JellyfinClient, requestId: string) => c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/Approve`),
  /** POST Requests/{id}/Deny: the request, denied (the API takes no reason). */
  deny: (c: JellyfinClient, requestId: string) => c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/Deny`),
  /** POST Requests/{id}/Retry: a new release search for an approved request (409 otherwise). */
  retry: (c: JellyfinClient, requestId: string) => c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/Retry`),
  /** POST Requests/{id}/Edit: the request with its new status, season / episode and desired date. */
  editRequest: (c: JellyfinClient, requestId: string, body: AdminEditRequestDto) =>
    c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/Edit`, { body }),
  /**
   * POST Requests/{id}/Link (ViewLok's server, 01/11/2026), { ItemId }: the library's title that answers the request -
   * its TMDB id written on it, then every request of that title available, its members told. The request as it is then.
   */
  linkRequest: (c: JellyfinClient, requestId: string, itemId: string) =>
    c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/Link`, { body: { ItemId: itemId } }),
  /**
   * POST Requests/{id}/DeleteMedia: flags an available request's media for deletion; the
   * scheduled task deletes its FILES after the retention period (404 when not available or
   * already flagged). Answers the request, with DeletionRequestedAt set.
   */
  deleteRequestMedia: (c: JellyfinClient, requestId: string) =>
    c.request<RequestRecord>('POST', `${JC}/Requests/${id(requestId)}/DeleteMedia`),
  /** POST Requests/{id}/Delete (204): removes the request record only; the files stay. */
  deleteRequest: (c: JellyfinClient, requestId: string) => c.request<void>('POST', `${JC}/Requests/${id(requestId)}/Delete`),
  /**
   * POST Requests/{id}/Torrent (ViewLok's own): an administrator's torrent for a show request - its page at the indexer or
   * its hash -, the request's season of it fetched and handed to Sonarr. What happened, as GiveTorrentResultDto.
   */
  giveTorrent: (c: JellyfinClient, requestId: string, source: string) =>
    c.request<GiveTorrentResultDto>('POST', `${JC}/Requests/${id(requestId)}/Torrent`, { body: { Source: source } }),
  /** GET Torrents: ViewLok's torrents at the torrent client (its account there sees ViewLok's alone). */
  torrents: (c: JellyfinClient, signal?: Signal) => c.request<TorrentsDto>('GET', `${JC}/Torrents`, { signal }),
  /** POST Torrents/{hash}/Stop|Start|Delete: paused, resumed (a failed one retried), deleted (through its *arr when one follows it). */
  torrentAction: (c: JellyfinClient, hash: string, action: 'Stop' | 'Start' | 'Delete') =>
    c.request<TorrentsDto & { Outcome?: 'replaced' | 'removed' }>('POST', `${JC}/Torrents/${encodeURIComponent(hash)}/${action}`),
  /** POST Requests/RetryAll: a new search for every approved request not yet available. */
  retryAll: (c: JellyfinClient) => c.request<RetryAllResultDto>('POST', `${JC}/Requests/RetryAll`),
  /** GET Requests/Ownerships: who owns which title, by title then season and episode. */
  ownerships: (c: JellyfinClient, signal?: Signal) => c.request<MediaOwnershipDto[]>('GET', `${JC}/Requests/Ownerships`, { signal }),
  /** POST Requests/AssignOwner: gives a member a title already in the library (created or renewed). */
  assignOwner: (c: JellyfinClient, body: AdminCreateRequestDto) => c.request<RequestRecord>('POST', `${JC}/Requests/AssignOwner`, { body }),

  // ---- OwnershipController.cs (JellyCrowd 1.9; ViewLok's server: the same routes)
  /** GET Ownership: every movie and season of the library with its owners. */
  ownership: (c: JellyfinClient, signal?: Signal) => c.request<OwnedMediaDto[]>('GET', `${JC}/Ownership`, { signal }),
  /** POST Ownership/Give: media of the library to members (each told; one owned already is renewed). */
  giveOwnership: (c: JellyfinClient, body: OwnershipChangeDto) => c.request<OwnershipChangeResult>('POST', `${JC}/Ownership/Give`, { body }),
  /** POST Ownership/Remove: media taken away from members, silently (quota freed, files kept). */
  removeOwnership: (c: JellyfinClient, body: OwnershipChangeDto) => c.request<OwnershipChangeResult>('POST', `${JC}/Ownership/Remove`, { body }),

  // ---- CommentsController.cs (members' reviews)
  /** GET Comments/All: every review, hidden ones included, newest first. */
  comments: (c: JellyfinClient, signal?: Signal) => c.request<ModeratedReviewDto[]>('GET', `${JC}/Comments/All`, { signal }),
  /** POST Comments/{id}/Hide|Show|Delete (204). */
  moderateComment: (c: JellyfinClient, commentId: string, action: 'Hide' | 'Show' | 'Delete') =>
    c.request<void>('POST', `${JC}/Comments/${id(commentId)}/${action}`),

  // ---- ReportsController.cs
  /** GET Reports: every report, newest first. */
  reports: (c: JellyfinClient, signal?: Signal) => c.request<MediaReport[]>('GET', `${JC}/Reports`, { signal }),
  /** POST Reports/{id}/Resolve: resolved, with an optional note sent to the member. */
  resolveReport: (c: JellyfinClient, reportId: string, body: ResolveReportDto) =>
    c.request<MediaReport>('POST', `${JC}/Reports/${id(reportId)}/Resolve`, { body }),
  /** POST Reports/{id}/Delete (204). */
  deleteReport: (c: JellyfinClient, reportId: string) => c.request<void>('POST', `${JC}/Reports/${id(reportId)}/Delete`),

  // ---- PollsController.cs
  /** GET Polls/All: every poll with its full result, newest first. */
  polls: (c: JellyfinClient, signal?: Signal) => c.request<PollAdminDto[]>('GET', `${JC}/Polls/All`, { signal }),
  /** POST Polls: publishes a poll (and notifies its audience). */
  createPoll: (c: JellyfinClient, body: PollDto) => c.request<PollAdminDto>('POST', `${JC}/Polls`, { body }),
  /** POST Polls/{id}: edits a poll nobody voted in yet (409 after the first vote). */
  updatePoll: (c: JellyfinClient, pollId: string, body: PollDto) => c.request<PollAdminDto>('POST', `${JC}/Polls/${id(pollId)}`, { body }),
  /** POST Polls/{id}/Close|Reopen: the poll, closed or open again. */
  setPollClosed: (c: JellyfinClient, pollId: string, closed: boolean) =>
    c.request<PollAdminDto>('POST', `${JC}/Polls/${id(pollId)}/${closed ? 'Close' : 'Reopen'}`),
  /** POST Polls/{id}/Delete (204): the poll and its votes. */
  deletePoll: (c: JellyfinClient, pollId: string) => c.request<void>('POST', `${JC}/Polls/${id(pollId)}/Delete`),

  // ---- QuotaController.cs
  /** GET Quota/All: the quota of every member who made a request. */
  quotas: (c: JellyfinClient, signal?: Signal) => c.request<UserQuotaInfoDto[]>('GET', `${JC}/Quota/All`, { signal }),
  /** GET Quota/Storage (ViewLok's server, 09/12/2026): the storage guard, where each member stands. */
  storage: (c: JellyfinClient, signal?: Signal) => c.request<StorageDto>('GET', `${JC}/Quota/Storage`, { signal }),

  // ---- StatsController.cs
  /** GET Stats/Overview?windowDays= (0: all time). */
  statsOverview: (c: JellyfinClient, windowDays: number, signal?: Signal) =>
    c.request<StatsOverviewDto>('GET', `${JC}/Stats/Overview`, { query: { windowDays }, signal }),
  /** GET Stats/User/{userId}?windowDays= */
  statsUser: (c: JellyfinClient, userId: string, windowDays: number, signal?: Signal) =>
    c.request<UserDashboardDto>('GET', `${JC}/Stats/User/${id(userId)}`, { query: { windowDays }, signal }),
  /** GET Stats/Sessions: who is watching right now. */
  statsSessions: (c: JellyfinClient, signal?: Signal) => c.request<StatsSessionDto[]>('GET', `${JC}/Stats/Sessions`, { signal }),
  /** POST Stats/ImportPlaybackReporting: a one-time import of the Playback Reporting plugin's history. */
  importPlaybackReporting: (c: JellyfinClient) => c.request<ImportResultDto>('POST', `${JC}/Stats/ImportPlaybackReporting`),

  // ---- LibraryMaintenanceController.cs
  /** GET Maintenance/Media?orphansOnly=: the library's media with their owner counts, orphans first. */
  libraryMedia: (c: JellyfinClient, orphansOnly: boolean, signal?: Signal) =>
    c.request<LibraryMediaItem[]>('GET', `${JC}/Maintenance/Media`, { query: { orphansOnly }, signal }),
  /**
   * POST Maintenance/Media/{itemId}/Delete (204): deletes the item's FILES from the server; with ViewLok's server,
   * everywhere (Radarr/Sonarr and the requests within, decided 02/10/2026).
   */
  deleteLibraryMedia: (c: JellyfinClient, itemId: string) => c.request<void>('POST', `${JC}/Maintenance/Media/${id(itemId)}/Delete`),
  /** GET Maintenance/Duplicates (ViewLok's server only, 19/10/2026): the movies and episodes in more than one file. */
  duplicates: (c: JellyfinClient, signal?: Signal) => c.request<DuplicateDto[]>('GET', `${JC}/Maintenance/Duplicates`, { signal }),
  /** POST Maintenance/Duplicates/{fileItemId}/Delete (204; ViewLok's server only): an episode's copy that Sonarr does not know. */
  deleteDuplicate: (c: JellyfinClient, fileItemId: string) => c.request<void>('POST', `${JC}/Maintenance/Duplicates/${id(fileItemId)}/Delete`),
  /** GET Maintenance/Tasks (ViewLok's server only, 20/10/2026): ViewLok's own tasks for the dashboard. */
  lokviewTasks: (c: JellyfinClient, signal?: Signal) => c.request<ViewLokTaskDto[]>('GET', `${JC}/Maintenance/Tasks`, { signal }),
  /** POST Maintenance/Tasks/{id}/Run (202; 409 while it runs or ViewLok may not act). */
  runLokviewTask: (c: JellyfinClient, taskId: ViewLokTaskDto['Id']) => c.request<void>('POST', `${JC}/Maintenance/Tasks/${encodeURIComponent(taskId)}/Run`),
  /** GET Maintenance/Items/{itemId}/Removal (ViewLok's server only): what « Supprimer partout » would delete. */
  removalPlan: (c: JellyfinClient, itemId: string, signal?: Signal) =>
    c.request<RemovalPlanDto>('GET', `${JC}/Maintenance/Items/${id(itemId)}/Removal`, { signal }),
  /** POST Maintenance/Items/{itemId}/Remove (ViewLok's server only): « Supprimer partout ». */
  removeEverywhere: (c: JellyfinClient, itemId: string) => c.request<{ RequestsRemoved: number }>('POST', `${JC}/Maintenance/Items/${id(itemId)}/Remove`),
  /** GET Maintenance/Unowned (ViewLok's server only): what the unowned cleanup would delete now. */
  unownedPlan: (c: JellyfinClient, signal?: Signal) => c.request<UnownedPlanDto>('GET', `${JC}/Maintenance/Unowned`, { signal }),

  // ---- Jellyfin itself (UserController): JellyCrowd's records carry user ids only; its own
  // admin page names them from this list too (ApiClient.getUsers()).
  /** GET /Users: every account (administrators only). */
  users: (c: JellyfinClient, signal?: Signal) => c.request<User[]>('GET', '/Users', { signal }),
};
