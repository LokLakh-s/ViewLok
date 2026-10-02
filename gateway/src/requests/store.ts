// The requests, in SQLite (table `requests`, migrations.ts v2): the operations of JellyCrowd's
// JsonRequestStore (JC/Services/JsonRequestStore.cs, line references below), each one an atomic
// read-modify-write. SQLite's transactions stand for JellyCrowd's mutex and its atomic file write
// with a .bak (lesson 39): a failed write leaves the previous state whole.
//
// Lists come newest first (OrderByDescending(RequestedAt), a stable sort: ties keep the order
// of insertion, here the rowid).

import { randomUUID } from 'node:crypto';
import type { Db } from '../db.js';
import { overlaps } from './scope.js';
import type { NewRequest, RequestRecord, RequestStatus } from './model.js';

/** The ceiling on stored requests; only denied ones are ever pruned (:21-25, lesson 39). */
export const MAX_STORED_REQUESTS = 5000;

interface Row {
  id: string;
  user_id: string;
  tmdb_id: number;
  media_type: string;
  title: string;
  poster_path: string | null;
  release_date: string | null;
  season: number | null;
  episode: number | null;
  estimated_episodes: number | null;
  present_episodes: number;
  progress_at: string | null;
  status: RequestStatus;
  held_for_quota: number;
  held_for_space: number;
  requested_at: string;
  desired_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  jellyfin_item_id: string | null;
  available_at: string | null;
  deletion_requested_at: string | null;
  dispatched_at: string | null;
  dispatch_error: string | null;
  dispatch_attempted_at: string | null;
  awaiting_release_date: number;
  dispatch_failing_since: string | null;
  not_found_notified_at: string | null;
  home_release_at: string | null;
}

const toRecord = (r: Row): RequestRecord => ({
  id: r.id, userId: r.user_id, tmdbId: r.tmdb_id, mediaType: r.media_type, title: r.title, posterPath: r.poster_path,
  releaseDate: r.release_date, season: r.season, episode: r.episode, estimatedEpisodes: r.estimated_episodes,
  presentEpisodes: r.present_episodes, progressAt: r.progress_at, status: r.status, heldForQuota: r.held_for_quota !== 0, heldForSpace: r.held_for_space !== 0,
  requestedAt: r.requested_at, desiredAt: r.desired_at, decidedAt: r.decided_at, decidedBy: r.decided_by,
  jellyfinItemId: r.jellyfin_item_id, availableAt: r.available_at, deletionRequestedAt: r.deletion_requested_at,
  dispatchedAt: r.dispatched_at, dispatchError: r.dispatch_error, dispatchAttemptedAt: r.dispatch_attempted_at,
  awaitingReleaseDate: r.awaiting_release_date !== 0, dispatchFailingSince: r.dispatch_failing_since, notFoundNotifiedAt: r.not_found_notified_at,
  homeReleaseAt: r.home_release_at,
});

const COLUMNS: Record<keyof RequestRecord, string> = {
  id: 'id', userId: 'user_id', tmdbId: 'tmdb_id', mediaType: 'media_type', title: 'title', posterPath: 'poster_path',
  releaseDate: 'release_date', season: 'season', episode: 'episode', estimatedEpisodes: 'estimated_episodes',
  presentEpisodes: 'present_episodes', progressAt: 'progress_at', status: 'status', heldForQuota: 'held_for_quota', heldForSpace: 'held_for_space',
  requestedAt: 'requested_at', desiredAt: 'desired_at', decidedAt: 'decided_at', decidedBy: 'decided_by',
  jellyfinItemId: 'jellyfin_item_id', availableAt: 'available_at', deletionRequestedAt: 'deletion_requested_at',
  dispatchedAt: 'dispatched_at', dispatchError: 'dispatch_error', dispatchAttemptedAt: 'dispatch_attempted_at',
  awaitingReleaseDate: 'awaiting_release_date', dispatchFailingSince: 'dispatch_failing_since', notFoundNotifiedAt: 'not_found_notified_at',
  homeReleaseAt: 'home_release_at',
};

const ORDER = 'ORDER BY requested_at DESC, rowid ASC';
const at = (d: Date) => d.toISOString();

export class RequestStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {
    this.backfillAvailableAt();
  }

  // LoadAsync's one-time backfill (:671-688): an Available request without AvailableAt gets now.
  private backfillAvailableAt(): void {
    this.db.prepare("UPDATE requests SET available_at = ? WHERE status = 'Available' AND available_at IS NULL").run(at(this.now()));
  }

  private row(id: string): RequestRecord | null {
    const r = this.db.prepare('SELECT * FROM requests WHERE id = ?').get(id) as Row | undefined;
    return r ? toRecord(r) : null;
  }

  /** Writes some fields of a request; resolves with it as it now is. */
  private write(id: string, fields: Partial<RequestRecord>): RequestRecord {
    const entries = Object.entries(fields) as [keyof RequestRecord, unknown][];
    if (entries.length > 0) {
      const sets = entries.map(([k]) => `${COLUMNS[k]} = ?`).join(', ');
      const values = entries.map(([, v]) => (typeof v === 'boolean' ? (v ? 1 : 0) : v));
      this.db.prepare(`UPDATE requests SET ${sets} WHERE id = ?`).run(...values, id);
    }
    return this.row(id)!;
  }

  /** A read-modify-write under one transaction. */
  private tx<T>(work: () => T): T {
    return this.db.transaction(work)();
  }

  /** CreateAsync (:43-62): a new id, RequestedAt now, then the ceiling. */
  create(n: NewRequest): RequestRecord {
    return this.tx(() => {
      const record = this.insert(n, at(this.now()));
      this.trim();
      return record;
    });
  }

  /**
   * Replaces a request with others in one transaction - an ownership of a whole show cut into its seasons when an
   * administrator takes one away (JellyCrowd 1.9). They keep the RequestedAt they are given: the same request, cut
   * up, must not count as new ones against the member's request limit.
   */
  replace(id: string, replacements: readonly (NewRequest & { requestedAt: string })[]): RequestRecord[] {
    return this.tx(() => {
      this.delete(id);
      return replacements.map((n) => this.insert(n, n.requestedAt));
    });
  }

  private insert(n: NewRequest, requestedAt: string): RequestRecord {
    const id = randomUUID().replace(/-/g, '');
    const record: RequestRecord = {
      id, userId: n.userId, tmdbId: n.tmdbId, mediaType: n.mediaType, title: n.title, posterPath: n.posterPath ?? null,
      releaseDate: n.releaseDate ?? null, season: n.season ?? null, episode: n.episode ?? null, estimatedEpisodes: n.estimatedEpisodes ?? null,
      presentEpisodes: n.presentEpisodes ?? 0, progressAt: n.progressAt ?? null, status: n.status, heldForQuota: n.heldForQuota ?? false,
      heldForSpace: n.heldForSpace ?? false, requestedAt, desiredAt: n.desiredAt ?? null, decidedAt: n.decidedAt ?? null, decidedBy: n.decidedBy ?? null,
      jellyfinItemId: n.jellyfinItemId ?? null, availableAt: n.availableAt ?? null, deletionRequestedAt: n.deletionRequestedAt ?? null,
      dispatchedAt: n.dispatchedAt ?? null, dispatchError: n.dispatchError ?? null, dispatchAttemptedAt: n.dispatchAttemptedAt ?? null,
      awaitingReleaseDate: n.awaitingReleaseDate ?? false, dispatchFailingSince: n.dispatchFailingSince ?? null,
      notFoundNotifiedAt: n.notFoundNotifiedAt ?? null, homeReleaseAt: n.homeReleaseAt ?? null,
    };
    const cols = Object.values(COLUMNS);
    this.db.prepare(`INSERT INTO requests (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
      .run(...(Object.keys(COLUMNS) as (keyof RequestRecord)[]).map((k) => (typeof record[k] === 'boolean' ? (record[k] ? 1 : 0) : record[k])));
    return record;
  }

  /** Trim (:702-720): past the ceiling, the oldest denied requests go; nothing else, ever. */
  private trim(max = MAX_STORED_REQUESTS): void {
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM requests').get() as { n: number }).n;
    const excess = total - max;
    if (excess <= 0) return;
    this.db.prepare(`DELETE FROM requests WHERE id IN (SELECT id FROM requests WHERE status = 'Denied' ORDER BY requested_at ASC, rowid ASC LIMIT ?)`).run(excess);
  }

  /** For tests: the ceiling with a smaller bound. */
  trimTo(max: number): void {
    this.tx(() => this.trim(max));
  }

  /** GetAllAsync (:65-77). */
  all(): RequestRecord[] {
    return (this.db.prepare(`SELECT * FROM requests ${ORDER}`).all() as Row[]).map(toRecord);
  }

  /** In the order requests were stored (JellyCrowd's list as kept in its file, unsorted). */
  private stored(): RequestRecord[] {
    return (this.db.prepare('SELECT * FROM requests ORDER BY rowid').all() as Row[]).map(toRecord);
  }

  /** GetByUserAsync (:80-92). */
  byUser(userId: string): RequestRecord[] {
    return (this.db.prepare(`SELECT * FROM requests WHERE user_id = ? ${ORDER}`).all(userId) as Row[]).map(toRecord);
  }

  /** GetByIdAsync (:95-107). */
  get(id: string): RequestRecord | null {
    return this.row(id);
  }

  /** UpdateStatusAsync (:110-133): no state guard; an explicit decision lifts the quota hold. */
  updateStatus(id: string, status: RequestStatus, decidedBy: string | null): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r) return null;
      if (status === 'Denied') this.release(r);
      return this.write(id, { status, decidedAt: at(this.now()), decidedBy, heldForQuota: false, heldForSpace: false });
    });
  }

  /** PromoteFromQuotaHoldAsync (:136-157): only a request still Pending and held. */
  promoteFromQuotaHold(id: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.status !== 'Pending' || !r.heldForQuota) return null;
      return this.write(id, { status: 'Approved', heldForQuota: false, heldForSpace: false });
    });
  }

  /** Says why a held request waits: the space ViewLok has (true) or the member's quota (false). */
  setHeldForSpace(id: string, held: boolean): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.status !== 'Pending' || !r.heldForQuota || r.heldForSpace === held) return r;
      return this.write(id, { heldForSpace: held });
    });
  }

  /** HoldForQuotaAsync (:160-184): only an approved request not yet sent. */
  holdForQuota(id: string, forSpace = false): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.status !== 'Approved' || r.dispatchedAt !== null) return null;
      return this.write(id, { status: 'Pending', heldForQuota: true, heldForSpace: forSpace });
    });
  }

  /** CountUserRequestsSinceAsync (:187-199): the member's non-denied requests created since then. */
  countUserRequestsSince(userId: string, since: Date): number {
    return this.byUser(userId).filter((r) => r.status !== 'Denied' && Date.parse(r.requestedAt) >= since.getTime()).length;
  }

  /** MarkAvailableAsync (:202-226). */
  markAvailable(id: string, jellyfinItemId: string): RequestRecord | null {
    return this.tx(() => (this.row(id)
      ? this.write(id, { status: 'Available', jellyfinItemId, availableAt: at(this.now()), heldForQuota: false, heldForSpace: false, dispatchError: null, dispatchFailingSince: null })
      : null));
  }

  /** RenewAvailableAsync (:229-250): renewing keeps the media (a deletion request is dropped). */
  renewAvailable(id: string, when: Date): RequestRecord | null {
    return this.tx(() => (this.row(id) ? this.write(id, { availableAt: at(when), deletionRequestedAt: null }) : null));
  }

  /**
   * ExpireOwnershipsAsync (:257-282): the ownerships (Available, not flagged) older than the
   * cutoff, among those `include` selects, are removed; resolves with them.
   */
  expireOwnerships(cutoff: Date, include: (r: RequestRecord) => boolean = () => true): RequestRecord[] {
    return this.tx(() => {
      const lapsed = this.stored().filter((r) => include(r) && r.status === 'Available' && r.deletionRequestedAt === null
        && r.availableAt !== null && Date.parse(r.availableAt) < cutoff.getTime());
      const del = this.db.prepare('DELETE FROM requests WHERE id = ?');
      for (const r of lapsed) {
        this.release(r);
        del.run(r.id);
      }
      return lapsed;
    });
  }

  /** CancelAsync (:285-307): the owner's Pending or Approved request is erased. */
  cancel(id: string, userId: string): boolean {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.userId !== userId || (r.status !== 'Pending' && r.status !== 'Approved')) return false;
      this.release(r);
      this.db.prepare('DELETE FROM requests WHERE id = ?').run(id);
      return true;
    });
  }

  /** RequestDeletionAsync (:310-330): the owner's Available request, not flagged yet. */
  requestDeletion(id: string, userId: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.userId !== userId || r.status !== 'Available' || r.deletionRequestedAt !== null) return null;
      return this.write(id, { deletionRequestedAt: at(this.now()) });
    });
  }

  /** AdminFlagDeletionAsync (:333-353): any Available request, not flagged yet. */
  adminFlagDeletion(id: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.status !== 'Available' || r.deletionRequestedAt !== null) return null;
      return this.write(id, { deletionRequestedAt: at(this.now()) });
    });
  }

  /** CancelDeletionAsync (:356-376): the owner's flagged request. */
  cancelDeletion(id: string, userId: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.userId !== userId || r.deletionRequestedAt === null) return null;
      return this.write(id, { deletionRequestedAt: null });
    });
  }

  /**
   * AnyActiveReferenceAsync (:379-397): another request, anyone's, of the same title, neither
   * denied nor flagged, overlapping the scope.
   */
  anyActiveReference(excludeId: string, tmdbId: number, mediaType: string, season: number | null, episode: number | null): boolean {
    return this.all().some((r) => r.id !== excludeId && r.tmdbId === tmdbId && r.mediaType === mediaType && r.deletionRequestedAt === null
      && r.status !== 'Denied' && overlaps(season, episode, r.season, r.episode));
  }

  /** GetDueForDeletionAsync (:400-412): flagged at or before the cutoff. */
  dueForDeletion(cutoff: Date): RequestRecord[] {
    return this.stored().filter((r) => r.deletionRequestedAt !== null && Date.parse(r.deletionRequestedAt) <= cutoff.getTime());
  }

  /** DeleteAsync (:415-428). */
  delete(id: string): void {
    this.tx(() => {
      const r = this.row(id);
      if (r) this.release(r);
      this.db.prepare('DELETE FROM requests WHERE id = ?').run(id);
    });
  }

  /**
   * ViewLok's own (21/12/2026): a request that wanted its title (any status but Denied) and that ViewLok removes or
   * denies leaves the title "released": what nobody owns after that is expected, not the sign of a lost store.
   */
  private release(r: Pick<RequestRecord, 'mediaType' | 'tmdbId' | 'status'>): void {
    if (r.status === 'Denied') return;
    this.db.prepare(`INSERT INTO released_titles (media_type, tmdb_id, released_at) VALUES (?, ?, ?)
      ON CONFLICT (media_type, tmdb_id) DO UPDATE SET released_at = excluded.released_at`).run(r.mediaType, r.tmdbId, at(this.now()));
  }

  /** The titles released since `since` ("movie:603", "tv:1622"). */
  releasedSince(since: Date): Set<string> {
    const rows = this.db.prepare('SELECT media_type, tmdb_id FROM released_titles WHERE released_at >= ?').all(at(since)) as { media_type: string; tmdb_id: number }[];
    return new Set(rows.map((r) => `${r.media_type}:${r.tmdb_id}`));
  }

  /** Forgets the titles released before `before`. */
  forgetReleasedBefore(before: Date): void {
    this.db.prepare('DELETE FROM released_titles WHERE released_at < ?').run(at(before));
  }

  /**
   * AdminUpdateAsync (:431-462): status, season, episode and wanted time as given; lifts the
   * quota hold; stamps AvailableAt when it becomes Available without one.
   */
  adminUpdate(id: string, status: RequestStatus, season: number | null, episode: number | null, desiredAt: string | null): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r) return null;
      if (status === 'Denied') this.release(r);
      const fields: Partial<RequestRecord> = { status, season, episode, desiredAt, heldForQuota: false, heldForSpace: false };
      if (status === 'Available' && r.availableAt === null) fields.availableAt = at(this.now());
      return this.write(id, fields);
    });
  }

  /** MarkDispatchedAsync (:465-487): sent; a success clears the last error. */
  markDispatched(id: string, when: Date): RequestRecord | null {
    return this.tx(() => (this.row(id) ? this.write(id, { dispatchedAt: at(when), dispatchAttemptedAt: at(when), dispatchError: null, dispatchFailingSince: null }) : null));
  }

  /**
   * SetDispatchErrorAsync (:490-511): a failure starts DispatchFailingSince (a failure from before it existed counts
   * from its last attempt, JellyCrowd 1.7); success clears it.
   */
  setDispatchError(id: string, error: string | null, when: Date): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r) return null;
      const failingSince = error === null ? null : r.dispatchFailingSince ?? (r.dispatchError === null ? at(when) : r.dispatchAttemptedAt ?? at(when));
      return this.write(id, { dispatchError: error, dispatchAttemptedAt: at(when), dispatchFailingSince: failingSince });
    });
  }

  /**
   * ScheduleReleaseAsync (JellyCrowd 1.7): a movie moved to the day it is searched from (desiredAt, null: unchanged),
   * whether it is still waiting for a release date at all, and (21/12/2026) its expected release at home (undefined:
   * unchanged).
   */
  scheduleRelease(id: string, desiredAt: Date | null, awaitingReleaseDate: boolean, homeReleaseAt?: Date | null): RequestRecord | null {
    return this.tx(() => (this.row(id)
      ? this.write(id, {
        awaitingReleaseDate,
        ...(desiredAt === null ? {} : { desiredAt: at(desiredAt) }),
        ...(homeReleaseAt === undefined ? {} : { homeReleaseAt: homeReleaseAt === null ? null : at(homeReleaseAt) }),
      })
      : null));
  }

  /** SetJellyfinItemIdAsync (:514-534): null when it already points there (without regard to case). */
  setJellyfinItemId(id: string, itemId: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || (r.jellyfinItemId ?? '').toLowerCase() === itemId.toLowerCase()) return null;
      return this.write(id, { jellyfinItemId: itemId });
    });
  }

  /** MarkNotFoundNotifiedAsync (:537-557): once only. */
  markNotFoundNotified(id: string, when: Date): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.notFoundNotifiedAt !== null) return null;
      return this.write(id, { notFoundNotifiedAt: at(when) });
    });
  }

  /** ClearNotFoundNotifiedAsync (:560-580). */
  clearNotFoundNotified(id: string): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r || r.notFoundNotifiedAt === null) return null;
      return this.write(id, { notFoundNotifiedAt: null });
    });
  }

  /** RescheduleAsync (:583-604). */
  reschedule(id: string, releaseDate: string, desiredAt: Date): RequestRecord | null {
    return this.tx(() => (this.row(id) ? this.write(id, { releaseDate, desiredAt: at(desiredAt) }) : null));
  }

  /**
   * RecordProgressAsync (:607-635): the episodes present and when; restarts the ownership clock
   * when asked, never for a request flagged for deletion (lesson 31).
   */
  recordProgress(id: string, presentEpisodes: number, when: Date, restartOwnershipClock: boolean): RequestRecord | null {
    return this.tx(() => {
      const r = this.row(id);
      if (!r) return null;
      const fields: Partial<RequestRecord> = { presentEpisodes, progressAt: at(when) };
      if (restartOwnershipClock && r.status === 'Available' && r.deletionRequestedAt === null) fields.availableAt = at(when);
      return this.write(id, fields);
    });
  }

  /** GetDueForDispatchAsync (:638-653). */
  dueForDispatch(now: Date): RequestRecord[] {
    return this.stored().filter((r) => r.status === 'Approved' && r.dispatchedAt === null && (r.desiredAt === null || Date.parse(r.desiredAt) <= now.getTime()));
  }
}
