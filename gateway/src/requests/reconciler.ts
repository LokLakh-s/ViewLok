// Requests against the library, as JellyCrowd's RequestReconciler does it (JC/Services/
// RequestReconciler.cs, line references below), over ViewLok's library index (kept by the Jellyfin
// watch) instead of Jellyfin's internals:
//   - a pending or approved request whose media is delivered becomes Available - every active
//     requester owns it, pending ones too (lesson 32) - and the backend is asked to rescan when
//     it had been sent the request (the file may have been placed by hand);
//   - an ownership whose media is gone goes back to Approved; one whose media got a new item id
//     points at it (lesson 27); a season or series that keeps growing restarts its clock;
//   - "now available" notifications are grouped per (member, title, season).

import type { FastifyBaseLogger } from 'fastify';
import { parseEpisodes, parseSeasons, type Episode } from '../catalog/parse.js';
import type { LibraryIndex } from '../library/index.js';
import type { NotificationService } from '../notify/service.js';
import type { SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { DownloadDispatcher } from './dispatcher.js';
import type { RequestRecord } from './model.js';
import { airedEpisodes, shouldPromote, type EpisodeKey } from './scope.js';
import type { RequestStore } from './store.js';

export interface ReconcilerDeps {
  store: RequestStore;
  index: LibraryIndex;
  notifications: NotificationService;
  dispatcher: DownloadDispatcher;
  tmdb: CachingTmdbClient;
  settings: SettingsStore;
  log: FastifyBaseLogger;
  /** Subtitles and the "version missing" notice, a little later (followup.ts). */
  followUp?: (available: RequestRecord[]) => void;
  now?: () => Date;
}

/** A season or a whole series, as opposed to a movie or one named episode (:144-145). */
const isMultiEpisode = (r: RequestRecord) => r.mediaType === 'tv' && r.episode === null;

export class RequestReconciler {
  private readonly now: () => Date;
  private running: Promise<number> | null = null;

  constructor(private readonly d: ReconcilerDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /** One pass at a time; a call during a pass waits for it, then runs its own. */
  async reconcile(): Promise<number> {
    while (this.running) await this.running.catch(() => undefined);
    this.running = this.pass();
    try {
      return await this.running;
    } finally {
      this.running = null;
    }
  }

  /** ReconcileAsync (:59-141); resolves with the number of requests that became available. */
  private async pass(): Promise<number> {
    const now = this.now();
    const justAvailable: RequestRecord[] = [];
    let reverted = 0;
    let repointed = 0;
    for (const r of this.d.store.all()) {
      if (r.status === 'Approved' || r.status === 'Pending') {
        const itemId = this.resolveItemId(r);
        if (itemId !== null && (await this.isDelivered(r, now))) {
          this.d.store.markAvailable(r.id, itemId);
          if (r.dispatchedAt !== null) await this.d.dispatcher.rescan(r);
          justAvailable.push(r);
        }
      } else if (r.status === 'Available' && r.deletionRequestedAt === null) {
        const live = this.resolveItemId(r);
        if (live === null) {
          // The media is gone: no longer available (:98-103). DecidedBy is kept (empty when there was none).
          this.d.store.updateStatus(r.id, 'Approved', r.decidedBy ?? '00000000000000000000000000000000');
          reverted++;
        } else {
          if (live.toLowerCase() !== (r.jellyfinItemId ?? '').toLowerCase()) {
            this.d.store.setJellyfinItemId(r.id, live);
            repointed++;
          }
          this.trackArrivals(r, now);
        }
      }
    }

    // One message per (member, title, season) (:120-125).
    const groups = new Map<string, RequestRecord[]>();
    for (const r of justAvailable) {
      const key = `${r.userId}|${r.tmdbId}|${r.season ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    for (const group of groups.values()) {
      await this.d.notifications.availableBatch(group).catch((err: unknown) => this.d.log.debug({ err: (err as Error).message }, 'availability notification failed'));
    }
    if (justAvailable.length > 0) this.d.followUp?.(justAvailable);
    if (justAvailable.length > 0 || reverted > 0 || repointed > 0) {
      this.d.log.info({ available: justAvailable.length, reverted, repointed }, 'requests reconciled');
    }
    return justAvailable.length;
  }

  /**
   * IsDeliveredAsync (:151-175): a movie or an episode as soon as it is there; a season or a
   * series once every aired episode is, or once some are and none arrived for the grace period
   * (PartialAvailabilityGraceHours, one hour at least), counted from the last arrival.
   */
  private async isDelivered(r: RequestRecord, now: Date): Promise<boolean> {
    if (!isMultiEpisode(r)) return true;
    const present = this.d.index.listEpisodeKeys(r.tmdbId, r.season);
    if (present.length === 0) return false;
    let progressAt = r.progressAt;
    if (present.length > r.presentEpisodes || progressAt === null) {
      progressAt = now.toISOString();
      this.d.store.recordProgress(r.id, present.length, now, false);
    }
    const aired = await this.airedEpisodes(r, now);
    const graceMs = Math.max(1, this.d.settings.get('PartialAvailabilityGraceHours') as number) * 3600_000;
    return shouldPromote(present, aired, progressAt, now, graceMs);
  }

  /**
   * TrackArrivalsAsync (:179-195): each new episode of an owned season restarts its ownership
   * clock; a record without a baseline gets one without restarting it.
   */
  private trackArrivals(r: RequestRecord, now: Date): void {
    if (!isMultiEpisode(r)) return;
    const count = this.d.index.listEpisodeKeys(r.tmdbId, r.season).length;
    if (count <= r.presentEpisodes) return;
    this.d.store.recordProgress(r.id, count, now, r.presentEpisodes > 0);
  }

  // ListAiredEpisodesAsync (:199-234): from TMDB; null when it cannot say (the grace period decides).
  private async airedEpisodes(r: RequestRecord, now: Date): Promise<EpisodeKey[] | null> {
    try {
      const numbers = r.season !== null ? [r.season] : parseSeasons(await this.d.tmdb.show(r.tmdbId, 'en-US')).filter((s) => s.SeasonNumber > 0).map((s) => s.SeasonNumber);
      const episodes: Episode[] = [];
      for (const n of numbers) episodes.push(...parseEpisodes(await this.d.tmdb.seasonEpisodes(r.tmdbId, n, 'en-US')));
      return episodes.length === 0 ? null : airedEpisodes(episodes, now, r.season);
    } catch (err) {
      this.d.log.debug({ err: (err as Error).message, title: r.title }, 'could not list the episodes from TMDB');
      return null;
    }
  }

  /**
   * ResolveItemId (:238-246): the item a request holds, null while it is not there. A TV request with a season needs
   * an episode of that season (or the episode itself); otherwise the movie or the series (which counts only with an
   * episode). A season's is its Season item (29/12/2026), as a claimed one's (ownership.ts): JellyCrowd kept the
   * episode found, of any number, and « Mes médias », a notification or an e-mail opened the season on it.
   */
  resolveItemId(r: RequestRecord): string | null {
    if (r.mediaType !== 'tv' || r.season === null) return this.d.index.findItemId(r.mediaType, r.tmdbId);
    const episode = this.d.index.findEpisodeItemId(r.tmdbId, r.season, r.episode);
    if (episode === null || r.episode !== null) return episode;
    return this.d.index.findSeasonItemId(r.tmdbId, r.season) ?? episode;
  }
}
