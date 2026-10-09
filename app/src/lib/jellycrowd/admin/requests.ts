// The admin request queue: statuses, their labels and order, the filters, the live
// download badge, and editing or removing a request. Same rules as JellyCrowd's own admin
// page (Web/admin.js renderRequests, requestRow and adminEdit, Web/catalog.lib.js
// statusRank, requestStatusLabelKey, downloadStateKey).

import { t } from '@/i18n';
import { requestPart } from '../../sagas';
import { yearOf } from './dates';
import { formatBytesDecimal } from '../quota';
import { notOutYet } from '../requests';
import type { AdminEditRequestDto, DownloadStatusDto, GiveTorrentResultDto, RequestRecord, RequestStatus } from './types';

const STATUSES: RequestStatus[] = ['Pending', 'Approved', 'Denied', 'Available'];

/**
 * A status as the API may send it: a name in any case, or the enum's number (JellyCrowd's
 * own page accepts both). Unknown values read as Pending, as JellyCrowd does.
 */
export function normalizeStatus(status: unknown): RequestStatus {
  if (typeof status === 'number') return STATUSES[status] ?? 'Pending';
  const key = String(status ?? '').toLowerCase();
  if (/^\d+$/.test(key)) return STATUSES[Number(key)] ?? 'Pending';
  return STATUSES.find((s) => s.toLowerCase() === key) ?? 'Pending';
}

/** The admin order: pending first, then approved, available, denied (catalog.lib.js statusRank). */
export function statusRank(status: unknown): number {
  return { Pending: 0, Approved: 1, Available: 2, Denied: 3 }[normalizeStatus(status)];
}

/** What the status badge says; "held" is a pending request waiting only for the requester's quota. */
export type StatusLabel = 'pending' | 'held' | 'heldSpace' | 'approved' | 'denied' | 'available';

export function statusLabel(request: Pick<RequestRecord, 'Status' | 'HeldForQuota'> & { HeldForSpace?: boolean }): StatusLabel {
  const status = normalizeStatus(request.Status);
  if (status === 'Pending') return request.HeldForSpace ? 'heldSpace' : request.HeldForQuota ? 'held' : 'pending';
  return status === 'Approved' ? 'approved' : status === 'Denied' ? 'denied' : 'available';
}

/** The status filter, in the order of JellyCrowd's menu. */
export type StatusFilter = 'all' | 'pending' | 'approved' | 'available' | 'denied';
export const STATUS_FILTERS: StatusFilter[] = ['all', 'pending', 'approved', 'available', 'denied'];

export const isStatusFilter = (value: unknown): value is StatusFilter =>
  typeof value === 'string' && (STATUS_FILTERS as string[]).includes(value);

export interface RequestFilter {
  status: StatusFilter;
  /** A member's id, or null for everyone. */
  member: string | null;
}

/** Ids compared the way Jellyfin writes them (32 hex characters, lower case, no dashes). */
export const sameId = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.replace(/-/g, '').toLowerCase() === b.replace(/-/g, '').toLowerCase();

/**
 * The requests to show: those matching the filter, pending first (statusRank). The sort is
 * stable, so within a status the server's order stays: newest first.
 */
export function visibleRequests(requests: readonly RequestRecord[], filter: RequestFilter): RequestRecord[] {
  return requests
    .filter((r) => filter.status === 'all' || normalizeStatus(r.Status).toLowerCase() === filter.status)
    .filter((r) => !filter.member || sameId(r.UserId, filter.member))
    .map((r, index) => ({ r, index }))
    .sort((a, b) => statusRank(a.r.Status) - statusRank(b.r.Status) || a.index - b.index)
    .map(({ r }) => r);
}

/** The members who made a request, by name, for the member filter. */
export function requestMembers(requests: readonly RequestRecord[], nameOf: (id: string) => string): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const r of requests) {
    const key = r.UserId.replace(/-/g, '').toLowerCase();
    if (!seen.has(key)) seen.set(key, nameOf(r.UserId));
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** "Dune (2021) · S1E2": the title, its year, the season and episode asked (requestRow). */
export function requestTitle(request: Pick<RequestRecord, 'Title' | 'ReleaseDate' | 'Season' | 'Episode'> & { TmdbId?: number }): string {
  const year = yearOf(request.ReleaseDate);
  let text = request.Title + (year ? ` (${year})` : '');
  // A saga's part (lib/sagas.ts): « Partie 2 », not an episode.
  const part = request.TmdbId != null ? requestPart(request.TmdbId, request.Season, request.Episode) : null;
  if (part) return `${text} · ${t('catalog.card.part', { n: part })}`;
  if (request.Season != null) text += ` · S${request.Season}`;
  if (request.Season != null && request.Episode != null) text += `E${request.Episode}`;
  return text;
}

export type RequestAction = 'approve' | 'deny' | 'retry';

/** The buttons a request offers: approve and deny while pending, retry once approved. */
export function requestActions(request: Pick<RequestRecord, 'Status' | 'DesiredAt' | 'AwaitingReleaseDate'>, nowMs: number = Date.now()): RequestAction[] {
  const status = normalizeStatus(request.Status);
  if (status === 'Pending') return ['approve', 'deny'];
  // A title not out yet is searched on its release date, after its quota check (requests.ts, notOutYet).
  if (status === 'Approved') return notOutYet(request, nowMs) ? [] : ['retry'];
  return [];
}

/** A dispatch error is shown until the media is available (requestRow). */
export function showsDispatchError(request: Pick<RequestRecord, 'Status' | 'DispatchError'>): boolean {
  return !!request.DispatchError && normalizeStatus(request.Status) !== 'Available';
}

/** The download badge: only while in the queue, with its progress once it moves. */
export interface DownloadBadge {
  state: 'queued' | 'downloading' | 'importing';
  percent: number | null;
}

export function downloadBadge(status: DownloadStatusDto | undefined): DownloadBadge | null {
  const state = String(status?.State ?? '').toLowerCase();
  if (state !== 'queued' && state !== 'downloading' && state !== 'importing') return null;
  return { state, percent: state === 'queued' ? null : Math.round(Number(status?.Percent) || 0) };
}

/** Download statuses keyed by request id. */
export function statusesById(statuses: readonly DownloadStatusDto[]): Map<string, DownloadStatusDto> {
  return new Map(statuses.map((s) => [s.RequestId.replace(/-/g, '').toLowerCase(), s]));
}

export const downloadStatusOf = (byId: Map<string, DownloadStatusDto>, request: Pick<RequestRecord, 'Id'>) =>
  byId.get(request.Id.replace(/-/g, '').toLowerCase());

/** The list with one request replaced by the server's new copy of it. */
export function withUpdated(requests: readonly RequestRecord[], updated: RequestRecord): RequestRecord[] {
  return requests.map((r) => (sameId(r.Id, updated.Id) ? updated : r));
}

/** The list without a removed request. */
export function withoutRequest(requests: readonly RequestRecord[], requestId: string): RequestRecord[] {
  return requests.filter((r) => !sameId(r.Id, requestId));
}

/** "Supprimer le média": only for an available request whose media is not flagged yet (requestRow). */
export function canDeleteMedia(request: Pick<RequestRecord, 'Status' | 'DeletionRequestedAt'>): boolean {
  return normalizeStatus(request.Status) === 'Available' && !request.DeletionRequestedAt;
}

/**
 * « Donner un torrent » (Requests/{id}/Torrent, 28/10/2026): a show request Sonarr has, approved or available (its files
 * may lack French).
 */
export function canGiveTorrent(request: Pick<RequestRecord, 'MediaType' | 'Status' | 'DeletionRequestedAt'>): boolean {
  const status = normalizeStatus(request.Status);
  return request.MediaType === 'tv' && (status === 'Approved' || status === 'Available') && !request.DeletionRequestedAt;
}

/** What became of an administrator's torrent, in words; `sent`: the editor may close. */
export function torrentOutcome(result: GiveTorrentResultDto): { sent: boolean; text: string } {
  const k = 'admin.requests.torrent.outcome';
  switch (result.Outcome) {
    case 'sent': {
      const size = formatBytesDecimal(result.SizeBytes ?? 0);
      return {
        sent: true,
        text: result.Episode != null
          ? t(`${k}.sentEpisode`, { season: result.Season ?? 0, episode: result.Episode, size })
          : t(`${k}.sent`, { season: result.Season ?? 0, count: result.Files ?? 0, size }),
      };
    }
    case 'not-covering': {
      const lacking = result.Lacking ?? [];
      return { sent: false, text: t(`${k}.notCovering`, { count: lacking.length, list: lacking.join(', '), season: result.Season ?? 0 }) };
    }
    case 'rejected': {
      const reasons = (result.Reasons ?? []).join(' · ');
      return { sent: false, text: reasons ? t(`${k}.rejected`, { reasons }) : t(`${k}.rejectedNoReason`) };
    }
    case 'failed': return { sent: false, text: t(`${k}.failed`, { reason: result.Reason ?? '?' }) };
    case 'not-configured': return { sent: false, text: t(`${k}.notConfigured`) };
    case 'not-a-series': return { sent: false, text: t(`${k}.notASeries`) };
    case 'not-in-sonarr': return { sent: false, text: t(`${k}.notInSonarr`) };
    case 'nothing-needed': return { sent: false, text: t(`${k}.nothingNeeded`) };
    case 'bad-source': return { sent: false, text: t(`${k}.badSource`) };
    case 'not-found': return { sent: false, text: t(`${k}.notFound`) };
    case 'no-torrent-file': return { sent: false, text: t(`${k}.noTorrentFile`) };
    case 'busy': return { sent: false, text: t(`${k}.busy`) };
    default: return { sent: false, text: t(`${k}.failed`, { reason: result.Outcome }) };
  }
}

// ---- editing a request (Requests/{id}/Edit): status and desired date, as requestRow and
// adminEdit do it.

/** The statuses an admin can set, in the order of JellyCrowd's menu. */
export const EDIT_STATUSES: readonly RequestStatus[] = STATUSES;

/** RequestStatus as its number (Models/RequestStatus.cs: Pending 0, Approved 1, Denied 2, Available 3). */
export const statusNumber = (status: unknown): number => STATUSES.indexOf(normalizeStatus(status));

/**
 * The desired date's day as the server wrote it ("2026-10-15"), '' when there is none.
 * JellyCrowd's date field shows the same (the first ten characters of DesiredAt).
 */
export function desiredDay(request: Pick<RequestRecord, 'DesiredAt'>): string {
  return /^\d{4}-\d{2}-\d{2}/.exec(request.DesiredAt ?? '')?.[0] ?? '';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-10-15" as the date field shows it: "15/10/2026" ('' for none). */
export function dayText(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * The day typed in the date field, "15/10/2026" or "2026-10-15", as "2026-10-15" (what a
 * date input sends). Null when empty, 'invalid' when not a real day.
 */
export function parseDay(text: string): string | null | 'invalid' {
  const value = text.trim();
  if (!value) return null;
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!fr && !iso) return 'invalid';
  const [year, month, day] = fr ? [Number(fr[3]), Number(fr[2]), Number(fr[1])] : [Number(iso![1]), Number(iso![2]), Number(iso![3])];
  // Date.UTC rolls 31/02 over to March: such a day was not a real one.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return 'invalid';
  return `${year}-${pad(month)}-${pad(day)}`;
}

export interface RequestEditDraft {
  status: RequestStatus;
  /** The date field as typed. */
  day: string;
}

export function editDraft(request: Pick<RequestRecord, 'Status' | 'DesiredAt'>): RequestEditDraft {
  return { status: normalizeStatus(request.Status), day: dayText(desiredDay(request)) };
}

/** Whether saving the draft would change anything (an unreadable day counts: saving says so). */
export function editChanges(request: Pick<RequestRecord, 'Status' | 'DesiredAt'>, draft: RequestEditDraft): boolean {
  return draft.status !== normalizeStatus(request.Status) || parseDay(draft.day) !== (desiredDay(request) || null);
}

/**
 * The body of POST Requests/{id}/Edit, or why the draft cannot go. As JellyCrowd's page
 * (adminEdit): the request's own season and episode; its desired date as it is (time
 * included) unless the day was changed, then that day; an emptied field clears it.
 */
export function editPayload(
  request: Pick<RequestRecord, 'Status' | 'Season' | 'Episode' | 'DesiredAt'>,
  draft: RequestEditDraft,
): { ok: true; body: AdminEditRequestDto } | { ok: false; error: 'dayInvalid' } {
  const day = parseDay(draft.day);
  if (day === 'invalid') return { ok: false, error: 'dayInvalid' };
  const sameDay = day === (desiredDay(request) || null);
  return {
    ok: true,
    body: {
      Status: statusNumber(draft.status),
      Season: request.Season ?? null,
      Episode: request.Episode ?? null,
      DesiredAt: sameDay ? request.DesiredAt ?? null : day,
    },
  };
}

// ---- "Demandes" in rows (asked 19/10/2026, decided 20/10/2026 on the audit: lines in place of cards)

/** The tabs, what waits for an administrator first. */
export const REQUEST_TABS: readonly StatusFilter[] = ['pending', 'approved', 'available', 'denied', 'all'];

/** How many requests each tab holds. */
export function statusCounts(requests: readonly RequestRecord[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { all: requests.length, pending: 0, approved: 0, available: 0, denied: 0 };
  for (const r of requests) counts[normalizeStatus(r.Status).toLowerCase() as Exclude<StatusFilter, 'all'>] += 1;
  return counts;
}

/** The tab when the address names none: what waits for the administrator, else every request. */
export const defaultStatusFilter = (requests: readonly RequestRecord[]): StatusFilter => (statusCounts(requests).pending > 0 ? 'pending' : 'all');

/** A row: the requests of one title (its season, its episode) in one state; several members' at once share it. */
export interface RequestRow {
  key: string;
  requests: RequestRecord[];
  /** The first of them (the server's order: the newest): its title, poster, dates. */
  first: RequestRecord;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The rows to show: the filter's requests, matching the words (a title or a member's name), one row per title and state. */
export function requestRows(requests: readonly RequestRecord[], filter: RequestFilter, query: string, nameOf: (id: string) => string): RequestRow[] {
  const words = fold(query.trim());
  const rows = new Map<string, RequestRow>();
  for (const r of visibleRequests(requests, filter)) {
    const key = `${r.MediaType}:${r.TmdbId}:${r.Season ?? ''}:${r.Episode ?? ''}:${statusLabel(r)}`;
    const row = rows.get(key);
    if (row) row.requests.push(r);
    else rows.set(key, { key, requests: [r], first: r });
  }
  const all = [...rows.values()];
  if (!words) return all;
  return all.filter((row) => fold(row.first.Title).includes(words) || row.requests.some((r) => fold(nameOf(r.UserId)).includes(words)));
}
