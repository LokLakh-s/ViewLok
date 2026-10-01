// Requests: what is sent (the payloads of POST /JellyCrowd/Requests), and how "Mes
// demandes" lists what came of them. The rules are JellyCrowd's own pages' (Web/catalog.js:
// requestItem, requestSeason, postEpisode; Web/requests.js: grouping, "Bloqué", sorting;
// Web/catalog.lib.js: requestSortRank, nextEpisodeDate), so a member sees the same thing in
// ViewLok and in jellyfin-web.

import { normalizeStatus, statusLabel, type StatusLabel } from './status';
import type { CatalogItem, CatalogMediaType, CreateRequestDto, DownloadStatusDto, Episode, RequestRecord } from './types';

// ---- payloads

const base = (item: CatalogItem, desiredAt: string | null = null): Omit<CreateRequestDto, 'Season' | 'Episode'> => ({
  TmdbId: item.TmdbId,
  MediaType: item.MediaType as CatalogMediaType,
  Title: item.Title,
  PosterPath: item.PosterPath ?? null,
  ReleaseDate: item.ReleaseDate ?? null,
  // Null: now. A later day the member picked ("Date souhaitée"), as a day ("yyyy-MM-dd").
  DesiredAt: desiredAt,
});

/**
 * The "Date souhaitée" as sent: the day picked when it is after today, else null (now).
 * JellyCrowd's picker starts on today and sends it as is; today or null mean the same to
 * the server (RequestScheduling.ResolveDesiredAt: a past time is "now").
 */
export function desiredAtValue(day: string | null | undefined, todayIso: string): string | null {
  const v = (day ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && v > todayIso ? v : null;
}

/** A film, or a whole series. */
export function titlePayload(item: CatalogItem, desiredAt: string | null = null): CreateRequestDto {
  return { ...base(item, desiredAt), Season: null, Episode: null };
}

export function seasonPayload(item: CatalogItem, season: number, desiredAt: string | null = null): CreateRequestDto {
  return { ...base(item, desiredAt), Season: season, Episode: null };
}

/** One episode, scheduled on its own air date (the server takes TMDB's date anyway). */
export function episodePayload(item: CatalogItem, ep: Pick<Episode, 'SeasonNumber' | 'EpisodeNumber' | 'AirDate'>): CreateRequestDto {
  return { ...base(item), ReleaseDate: ep.AirDate || item.ReleaseDate || null, Season: ep.SeasonNumber, Episode: ep.EpisodeNumber };
}

/** Whether an air date ("yyyy-MM-dd") is after now, read as local midnight (as catalog.js does). */
export function airsAfter(airDate: string | undefined, nowMs: number): boolean {
  if (!airDate) return false;
  const [y, m, d] = airDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d).getTime() > nowMs;
}

/**
 * "Demander la saison". A season still airing (an episode yet to come) is asked for one
 * episode at a time, each scheduled on its air date: that is how the download backend
 * follows a season as it comes out. Otherwise one request for the season. Only real,
 * numbered episodes count (an unnumbered placeholder would become a stray request).
 *
 * Per-episode requests need episode granularity: without it the server refuses each one
 * (403), so a still-airing season is then asked for as one season request.
 */
export function seasonRequestPlan(
  item: CatalogItem,
  season: number,
  episodes: readonly Episode[] | null,
  o: { allowEpisode: boolean; nowMs: number; desiredAt?: string | null },
): CreateRequestDto[] {
  const numbered = (episodes ?? []).filter((e) => e.EpisodeNumber > 0);
  const upcoming = numbered.some((e) => airsAfter(e.AirDate, o.nowMs));
  if (o.allowEpisode && numbered.length && upcoming) {
    // Each on its own air date: the desired date does not apply (catalog.js, postEpisode).
    return numbered.map((e) => episodePayload(item, { ...e, SeasonNumber: season }));
  }
  return [seasonPayload(item, season, o.desiredAt ?? null)];
}

// ---- "Mes demandes"

/** A dispatch error newer than this is usually transient: not "Bloqué" yet (Web/requests.js, BLOCK_GRACE_MS). */
export const BLOCK_GRACE_MS = 10 * 60 * 1000;

/** States of a download that put a request in the "downloading" tier (Web/requests.js). */
const DOWNLOADING = new Set(['downloading', 'importing', 'queued']);

const ms = (iso: string | undefined) => (iso ? new Date(iso).getTime() : NaN);

/** Approved, sent to the backend, which failed, for long enough: a member sees "Bloqué". */
export function isBlocked(r: RequestRecord, nowMs: number): boolean {
  if (normalizeStatus(r.Status) !== 'Approved' || !r.DispatchError || r.DeletionRequestedAt) return false;
  const at = ms(r.DispatchAttemptedAt);
  const age = Number.isNaN(at) ? Infinity : nowMs - at;
  return age > BLOCK_GRACE_MS;
}

/**
 * Not out yet: its date still ahead, or no release date known (the server's isAwaitingRelease). « Relancer la
 * recherche » is not offered for it (02/11/2026): the server searches on the release date, after its quota check.
 */
export function notOutYet(r: { DesiredAt?: string | null; AwaitingReleaseDate?: boolean }, nowMs: number): boolean {
  return r.AwaitingReleaseDate === true || (!!r.DesiredAt && new Date(r.DesiredAt).getTime() > nowMs);
}

/** Waiting for a date in the future (a release not out yet): "Planifié pour le …". */
export function scheduledFor(r: RequestRecord, nowMs: number): string | null {
  if (r.DeletionRequestedAt || !r.DesiredAt) return null;
  const s = normalizeStatus(r.Status);
  if (s !== 'Pending' && s !== 'Approved') return null;
  return ms(r.DesiredAt) > nowMs ? r.DesiredAt : null;
}

/**
 * The sort tier of a request (lower first): pending, approved, downloading, deletion
 * requested, scheduled, available, denied (Web/catalog.lib.js, requestSortRank).
 */
export function sortRank(r: RequestRecord, downloading: boolean, nowMs: number): number {
  if (r.DeletionRequestedAt) return 3;
  const s = normalizeStatus(r.Status);
  if (s === 'Available') return 5;
  if (s === 'Denied') return 6;
  if (r.DesiredAt && ms(r.DesiredAt) > nowMs) return 4;
  if (downloading) return 2;
  if (s === 'Approved') return 1;
  return 0;
}

/** The earliest date still ahead among a season's episodes not yet available (Web/catalog.lib.js, nextEpisodeDate). */
export function nextEpisodeDate(requests: readonly RequestRecord[], nowMs: number): number | null {
  let next: number | null = null;
  for (const r of requests) {
    if (normalizeStatus(r.Status) === 'Available') continue;
    const ts = ms(r.ReleaseDate ?? r.DesiredAt);
    if (!Number.isNaN(ts) && ts > nowMs && (next === null || ts < next)) next = ts;
  }
  return next;
}

/** The main badge of a row. */
export type RowStatus =
  | { kind: 'deletion' }
  | { kind: 'status'; status: StatusLabel }
  /** A season under way: a of b episodes in the library. */
  | { kind: 'partial'; available: number; total: number };

export interface RequestRow {
  /** The request's id, or the season's key ("tv:95396:2"). */
  key: string;
  requests: RequestRecord[];
  mediaType: string;
  tmdbId: number;
  title: string;
  posterPath?: string;
  /** For the title: "1999" from the release date. */
  year: string | null;
  season: number | null;
  /** One episode only. */
  episode: number | null;
  /** Several episodes of one season, as one row. */
  grouped: boolean;
  /** Grouped rows: a of b episodes available. */
  episodes: { available: number; total: number } | null;
  status: RowStatus;
  blocked: boolean;
  /** Why (the server's words, English: DispatchError), shown under the badge. */
  blockedReason: string | null;
  scheduledFor: string | null;
  /** Grouped rows: the next episode's date (ms). */
  nextEpisodeAt: number | null;
  /** The live download, if one of its requests has one. */
  download: DownloadStatusDto | null;
  requestedAt: string | null;
  availableAt: string | null;
  /** The Jellyfin item, once available: "Regarder". */
  jellyfinItemId: string | null;
  rank: number;
}

const yearOf = (date: string | undefined) => (date && /^\d{4}/.test(date) ? date.slice(0, 4) : null);

/** Any TV request about one season (the season itself, or one of its episodes). */
const seasonScoped = (r: RequestRecord) => r.MediaType === 'tv' && r.Season != null;

function singleRow(r: RequestRecord, download: DownloadStatusDto | null, downloading: boolean, nowMs: number): RequestRow {
  return {
    key: r.Id,
    requests: [r],
    mediaType: r.MediaType,
    tmdbId: r.TmdbId,
    title: r.Title,
    posterPath: r.PosterPath,
    year: yearOf(r.ReleaseDate),
    season: r.Season ?? null,
    episode: r.Episode ?? null,
    grouped: false,
    episodes: null,
    status: r.DeletionRequestedAt ? { kind: 'deletion' } : { kind: 'status', status: statusLabel(r) },
    blocked: isBlocked(r, nowMs),
    blockedReason: isBlocked(r, nowMs) ? r.DispatchError ?? null : null,
    scheduledFor: scheduledFor(r, nowMs),
    nextEpisodeAt: null,
    download,
    requestedAt: r.RequestedAt ?? null,
    availableAt: normalizeStatus(r.Status) === 'Available' ? r.AvailableAt ?? null : null,
    jellyfinItemId: normalizeStatus(r.Status) === 'Available' ? r.JellyfinItemId ?? null : null,
    rank: sortRank(r, downloading, nowMs),
  };
}

function groupRow(group: RequestRecord[], statuses: Map<string, DownloadStatusDto>, downloadingIds: Set<string>, nowMs: number): RequestRow {
  const first = group[0]!;
  // Only real episodes count (a season-level request may share the group).
  const episodes = group.filter((r) => r.Episode != null);
  const counted = episodes.length ? episodes : group;
  const total = counted.length;
  const available = counted.filter((r) => normalizeStatus(r.Status) === 'Available').length;
  let status: RowStatus;
  if (group.every((r) => r.DeletionRequestedAt)) status = { kind: 'deletion' };
  else if (available === total) status = { kind: 'status', status: 'available' };
  else if (available > 0) status = { kind: 'partial', available, total };
  else status = { kind: 'status', status: statusLabel(first) };
  const blocked = group.find((r) => isBlocked(r, nowMs)) ?? null;
  // One progress badge per row: the first of its requests the server reports on.
  const download = group.map((r) => statuses.get(r.Id)).find((s) => s !== undefined) ?? null;
  const availableItem = group.find((r) => normalizeStatus(r.Status) === 'Available' && r.JellyfinItemId);
  return {
    key: `tv:${first.TmdbId}:${first.Season}`,
    requests: group,
    mediaType: 'tv',
    tmdbId: first.TmdbId,
    title: first.Title,
    posterPath: first.PosterPath,
    year: yearOf(first.ReleaseDate),
    season: first.Season ?? null,
    episode: null,
    grouped: true,
    episodes: { available, total },
    status,
    blocked: blocked !== null,
    blockedReason: blocked?.DispatchError ?? null,
    scheduledFor: null,
    nextEpisodeAt: nextEpisodeDate(group, nowMs),
    download,
    requestedAt: first.RequestedAt ?? null,
    availableAt: null,
    jellyfinItemId: availableItem?.JellyfinItemId ?? null,
    // A row ranks as its most urgent request.
    rank: Math.min(...group.map((r) => sortRank(r, downloadingIds.has(r.Id), nowMs))),
  };
}

/**
 * Under a scheduled request, "Sortie : … · Prochaine tentative : …" (Web/requests.js,
 * renderRow): its release day when TMDB gave one, and the day it is looked for next (its
 * desired date). Only a row of one request: a season's row says its next episode instead.
 */
export function scheduledLine(row: Pick<RequestRow, 'scheduledFor' | 'grouped' | 'requests'>): { release: string | null; nextAttempt: string } | null {
  if (!row.scheduledFor || row.grouped) return null;
  return { release: row.requests[0]?.ReleaseDate || null, nextAttempt: row.scheduledFor };
}

/**
 * The rows of "Mes demandes": the requests of one season (two or more, episodes or the
 * season itself) as one row, everything else one row each; sorted by tier, the server's
 * order (newest first) kept within a tier.
 */
export function buildRequestRows(requests: readonly RequestRecord[], statuses: readonly DownloadStatusDto[], nowMs: number): RequestRow[] {
  const byId = new Map<string, DownloadStatusDto>();
  const downloadingIds = new Set<string>();
  for (const s of statuses) {
    if (!byId.has(s.RequestId)) byId.set(s.RequestId, s);
    if (DOWNLOADING.has(s.State)) downloadingIds.add(s.RequestId);
  }
  const groups = new Map<string, RequestRecord[]>();
  for (const r of requests) {
    if (!seasonScoped(r)) continue;
    const key = `${r.TmdbId}:${r.Season}`;
    const list = groups.get(key);
    if (list) list.push(r); else groups.set(key, [r]);
  }
  const rows: RequestRow[] = [];
  const done = new Set<string>();
  for (const r of requests) {
    const key = `${r.TmdbId}:${r.Season}`;
    const group = seasonScoped(r) ? groups.get(key)! : null;
    if (!group || group.length < 2) {
      rows.push(singleRow(r, byId.get(r.Id) ?? null, downloadingIds.has(r.Id), nowMs));
    } else if (!done.has(key)) {
      done.add(key);
      rows.push(groupRow(group, byId, downloadingIds, nowMs));
    }
  }
  // Array.prototype.sort is stable: ties keep the server's order.
  return rows.sort((a, b) => a.rank - b.rank);
}

/**
 * Where a row of requests goes on « Mes médias » (« Mes demandes » joined it on 22/10/2026): « En cours » while on its
 * way (a season partly there too); in the library once available or being deleted (its rows: GET Quota/MyMedia, the
 * same requests with their size); folded under « Refusées » when denied. A title is in one place only.
 */
export function requestPlace(row: Pick<RequestRow, 'status'>): 'progress' | 'library' | 'denied' {
  if (row.status.kind === 'deletion') return 'library';
  if (row.status.kind === 'partial') return 'progress';
  if (row.status.status === 'available') return 'library';
  return row.status.status === 'denied' ? 'denied' : 'progress';
}

/** The rows « En cours » and « Refusées » show, in buildRequestRows' order. */
export function splitRequestRows(rows: readonly RequestRow[]): { progress: RequestRow[]; denied: RequestRow[] } {
  return { progress: rows.filter((r) => requestPlace(r) === 'progress'), denied: rows.filter((r) => requestPlace(r) === 'denied') };
}
