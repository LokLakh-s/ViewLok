// What a member does with a request once made, and with a title already in the library.
// Api/RequestsController.cs: Cancel, Retry ("Relancer la recherche"), Claim ("Ajouter à
// mes médias", also how an ownership is renewed), RequestDeletion, CancelDeletion, and
// ForUser (an administrator requesting on behalf of a member). The rules are JellyCrowd's
// own pages' (Web/requests.js: renderRow, renderSeasonGroupRow, runBulk; Web/catalog.js:
// the claim, the saga; Web/header.js: buildDetailClaim, jcScopeOverlaps).

import type { JellyCrowdClient } from './client';
import { notOutYet } from './requests';
import { isActive, normalizeStatus } from './status';
import type { CatalogItem, CatalogMediaType, CreateRequestDto, RequestRecord } from './types';

/** Models/AdminCreateRequestDto.cs: POST Requests/ForUser (no desired date: the server schedules it). */
export interface AdminCreateRequestDto extends Omit<CreateRequestDto, 'DesiredAt'> {
  UserId: string;
  /** Absent: Approved. */
  Status?: 'Pending' | 'Approved';
}

/** Cancellable: pending or approved, no deletion asked (an approved one is also withdrawn from the download backend). */
export function cancellable(r: RequestRecord): boolean {
  const s = normalizeStatus(r.Status);
  return (s === 'Pending' || s === 'Approved') && !r.DeletionRequestedAt;
}

/**
 * "Relancer la recherche": an approved request, no deletion asked, out already (requests.ts, notOutYet), for whom the
 * server allows it (settings.ts, allowRetry).
 */
export function retriable(r: RequestRecord, nowMs: number = Date.now()): boolean {
  return normalizeStatus(r.Status) === 'Approved' && !r.DeletionRequestedAt && !notOutYet(r, nowMs);
}

/** A row's actions: the requests each one applies to (a season's row acts on all of its own). */
export function rowActions(requests: readonly RequestRecord[], o: { allowRetry: boolean }): { cancel: RequestRecord[]; retry: RequestRecord[] } {
  return {
    cancel: requests.filter(cancellable),
    retry: o.allowRetry ? requests.filter((r) => retriable(r)) : [],
  };
}

/** A batch (a season cancelled or retried at once): null when all went through, else how many failed (catalog.lib.js, bulkFailureMessage). */
export function bulkFailures(results: readonly boolean[]): { failed: number; total: number } | null {
  const failed = results.filter((ok) => !ok).length;
  return failed ? { failed, total: results.length } : null;
}

/** Whether two season / episode scopes share content (null = the whole series or season; Services/MediaScope.cs, Overlaps). */
export function scopesOverlap(sa: number | null | undefined, ea: number | null | undefined, sb: number | null | undefined, eb: number | null | undefined): boolean {
  if (sa == null || sb == null) return true;
  if (sa !== sb) return false;
  return ea == null || eb == null || ea === eb;
}

/** What "Ajouter à mes médias" adds: a film, a series, or one season of it. */
export interface ClaimTarget {
  mediaType: CatalogMediaType;
  tmdbId: number;
  title: string;
  season: number | null;
  posterPath?: string | null;
  releaseDate?: string | null;
}

/**
 * Whether the member owns it already (available, no deletion asked), a whole series
 * covering a season: the claim is then not offered (header.js, maybeInjectClaimButton).
 */
export function ownsScope(mine: readonly RequestRecord[], target: ClaimTarget): boolean {
  return mine.some((r) => r.TmdbId === target.tmdbId && r.MediaType === target.mediaType
    && normalizeStatus(r.Status) === 'Available' && !r.DeletionRequestedAt
    && scopesOverlap(target.season, null, r.Season, r.Episode));
}

/** The body of a claim (Claim takes a CreateRequestDto; Season scopes it to one season). */
export function claimPayload(t: ClaimTarget): CreateRequestDto {
  return {
    TmdbId: t.tmdbId, MediaType: t.mediaType, Title: t.title, PosterPath: t.posterPath ?? null, ReleaseDate: t.releaseDate ?? null,
    Season: t.season, Episode: null,
  };
}

/** How a claim ended, for its button. */
export type ClaimOutcome = 'added' | 'already' | 'tooBig' | 'forbidden' | 'failed';

/** A refusal of Claim: 409 owned, 422 no room (or over the quota for a renewal), 403 type not offered. */
export function claimOutcome(status: number | null): ClaimOutcome {
  if (status === null) return 'added';
  if (status === 409) return 'already';
  if (status === 422) return 'tooBig';
  if (status === 403) return 'forbidden';
  return 'failed';
}

/**
 * "Demander toute la saga": the films of the collection not in the library, as JellyCrowd
 * sends them (one request each, now, refusals such as "already asked" skipped: catalog.js).
 */
export function sagaPlan(parts: readonly CatalogItem[]): CreateRequestDto[] {
  return parts.filter((p) => !p.Available && p.TmdbId).map((p) => ({
    TmdbId: p.TmdbId, MediaType: 'movie', Title: p.Title, PosterPath: p.PosterPath ?? null, ReleaseDate: p.ReleaseDate ?? null,
    Season: null, Episode: null, DesiredAt: null,
  }));
}

/** A request made by an administrator for a member: the same body, the member's id, no desired date. */
export function forUserPayload(body: CreateRequestDto, userId: string): AdminCreateRequestDto {
  const { DesiredAt: _ignored, ...rest } = body;
  return { ...rest, UserId: userId };
}

/** A film's own live request (not denied), to tell "already asked" in the saga's list. */
export const hasLiveRequest = (mine: readonly RequestRecord[], tmdbId: number) =>
  mine.some((r) => r.TmdbId === tmdbId && r.MediaType === 'movie' && isActive(r));

type Signal = AbortSignal | undefined;
const seg = (v: string) => encodeURIComponent(v);

export const requestActionsApi = {
  /** POST Requests/{id}/Cancel: 204; 404 when not this member's or no longer pending / approved. */
  cancel: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<void>(`/Requests/${seg(id)}/Cancel`, undefined, signal),
  /** POST Requests/{id}/Retry: the request after the attempt; 403 (not allowed), 404, 409 (not approved). */
  retry: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<RequestRecord>(`/Requests/${seg(id)}/Retry`, undefined, signal),
  /** POST Requests/Claim: the ownership (new or renewed); 400 (not in the library), 403, 409, 422. */
  claim: (c: JellyCrowdClient, body: CreateRequestDto, signal?: Signal) => c.post<RequestRecord>('/Requests/Claim', body, signal),
  /** POST Requests/{id}/Renew (ViewLok's server, 22/10/2026): one ownership kept for a new period; 404, 422 (over the quota). */
  renew: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<RequestRecord>(`/Requests/${seg(id)}/Renew`, undefined, signal),
  /** POST Requests/{id}/RequestDeletion: flagged, removed after the retention; 404. */
  requestDeletion: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<RequestRecord>(`/Requests/${seg(id)}/RequestDeletion`, undefined, signal),
  /** POST Requests/{id}/CancelDeletion: kept; 404, 409 (too late, under a minute left). */
  cancelDeletion: (c: JellyCrowdClient, id: string, signal?: Signal) => c.post<RequestRecord>(`/Requests/${seg(id)}/CancelDeletion`, undefined, signal),
  /** POST Requests/ForUser (administrators): 200; 400, 403, 409, 422 as for the member's own. */
  forUser: (c: JellyCrowdClient, body: AdminCreateRequestDto, signal?: Signal) => c.post<RequestRecord>('/Requests/ForUser', body, signal),
  /**
   * POST Requests/ForChild (a parent, ViewLok's server; JellyCrowd 1.6): the child's request, on its quota
   * and age; 403 (not their child, above its age), 409, 422, 429, 503 (its rating unreadable).
   */
  forChild: (c: JellyCrowdClient, body: CreateRequestDto & { ChildId: string }, signal?: Signal) => c.post<RequestRecord>('/Requests/ForChild', body, signal),
};
