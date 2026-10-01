// What a request's status reads as, and what a catalogue card says of its title: in the
// library, requested by this member (and how far along), or requestable. Mirrors the
// rules of JellyCrowd's own pages (Web/catalog.lib.js: statusLabelKey,
// requestStatusLabelKey, requestedKeys).

import { mediaTypeEnabled, type RequestScope } from './access';
import type { CatalogItem, RequestRecord, RequestStatus } from './types';

const BY_NUMBER: RequestStatus[] = ['Pending', 'Approved', 'Denied', 'Available'];

/** The status as a name, whether the server wrote the enum's name or its number. Unknown: Pending. */
export function normalizeStatus(status: RequestStatus | number | string): RequestStatus {
  if (typeof status === 'number') return BY_NUMBER[status] ?? 'Pending';
  const name = String(status).toLowerCase();
  return BY_NUMBER.find((s) => s.toLowerCase() === name) ?? (/^\d$/.test(name) ? BY_NUMBER[Number(name)] ?? 'Pending' : 'Pending');
}

/** A status as the member reads it: Pending held by the quota, or by the server's room (09/12/2026), is a status of its own. */
export type StatusLabel = 'pending' | 'held' | 'heldSpace' | 'approved' | 'denied' | 'available';

export function statusLabel(r: Pick<RequestRecord, 'Status' | 'HeldForQuota'> & { HeldForSpace?: boolean }): StatusLabel {
  const s = normalizeStatus(r.Status);
  if (s === 'Pending') return r.HeldForSpace ? 'heldSpace' : r.HeldForQuota ? 'held' : 'pending';
  return s === 'Approved' ? 'approved' : s === 'Denied' ? 'denied' : 'available';
}

/** Still wanted: anything but a denied request. */
export const isActive = (r: RequestRecord) => normalizeStatus(r.Status) !== 'Denied';

export const titleKey = (mediaType: string, tmdbId: number) => `${mediaType}:${tmdbId}`;

/** A card's own key: its title's, and for a saga's part its season and episode ("tv:292496:1:2"). */
export const cardKey = (item: Pick<CatalogItem, 'MediaType' | 'TmdbId' | 'SagaPart' | 'SeasonNumber' | 'EpisodeNumber'>) =>
  item.SagaPart ? `${titleKey(item.MediaType, item.TmdbId)}:${item.SeasonNumber ?? 0}:${item.EpisodeNumber ?? 0}` : titleKey(item.MediaType, item.TmdbId);

/** The member's requests by title ("movie:603"), for the cards and the title page. */
export function indexByTitle(requests: readonly RequestRecord[]): Map<string, RequestRecord[]> {
  const index = new Map<string, RequestRecord[]>();
  for (const r of requests) {
    const key = titleKey(r.MediaType, r.TmdbId);
    const list = index.get(key);
    if (list) list.push(r); else index.set(key, [r]);
  }
  return index;
}

/**
 * One label for all of a member's requests of one title (a series may have many): the
 * most advanced live one - approved, then pending (held only when all pending ones are),
 * then available - and denied only when nothing else is left.
 */
export function titleStatus(requests: readonly RequestRecord[] | undefined): StatusLabel | null {
  if (!requests?.length) return null;
  const labels = requests.map(statusLabel);
  if (labels.includes('approved')) return 'approved';
  if (labels.includes('pending')) return 'pending';
  if (labels.includes('held')) return 'held';
  if (labels.includes('heldSpace')) return 'heldSpace';
  if (labels.includes('available')) return 'available';
  return 'denied';
}

export type CardState =
  | { kind: 'available' }
  | { kind: 'requested'; status: StatusLabel }
  | { kind: 'requestable' }
  /** Neither (its media type is not offered here): no badge. */
  | { kind: 'none' };

/**
 * What a card says of its title. In the library wins; then this member's own requests
 * (not `Requested`, which is any member's); then requestable, if its type is offered. A
 * title whose only request was denied is requestable again (the server allows it).
 */
export function cardState(item: CatalogItem, mine: Map<string, RequestRecord[]> | undefined, scope: RequestScope): CardState {
  if (item.Available) return { kind: 'available' };
  const requests = mine?.get(titleKey(item.MediaType, item.TmdbId));
  // A saga's part: the requests that hold it (the whole series, its season, or itself).
  const held = item.SagaPart
    ? requests?.filter((r) => r.Season == null || (r.Season === item.SeasonNumber && (r.Episode == null || r.Episode === item.EpisodeNumber)))
    : requests;
  const status = titleStatus(held);
  if (status && status !== 'denied') return { kind: 'requested', status };
  return mediaTypeEnabled(scope, item.MediaType) && !scope.noRequests ? { kind: 'requestable' } : { kind: 'none' };
}

/**
 * The seasons and episodes of one series this member already asked for (denied ones do
 * not count), as JellyCrowd's own pages mark them "Déjà demandé" (catalog.lib.js,
 * requestedKeys). `whole`: a request for the whole series.
 */
export function requestedParts(requests: readonly RequestRecord[], tmdbId: number): { whole: boolean; seasons: Set<number>; episodes: Set<string> } {
  const seasons = new Set<number>();
  const episodes = new Set<string>();
  let whole = false;
  for (const r of requests) {
    if (r.TmdbId !== tmdbId || r.MediaType !== 'tv' || !isActive(r)) continue;
    if (r.Season == null) whole = true;
    else if (r.Episode == null) seasons.add(r.Season);
    else episodes.add(`${r.Season}:${r.Episode}`);
  }
  return { whole, seasons, episodes };
}

/** This member's live (not denied) request of a film, if any. */
export function movieRequest(requests: readonly RequestRecord[], tmdbId: number): RequestRecord | null {
  return requests.find((r) => r.TmdbId === tmdbId && r.MediaType === 'movie' && isActive(r)) ?? null;
}
