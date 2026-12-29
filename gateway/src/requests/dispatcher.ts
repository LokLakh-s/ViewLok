// Sending requests to the download backend, as JellyCrowd's DownloadDispatcher does
// (JC/Services/DownloadDispatcher.cs, line references below). Only Radarr/Sonarr ("servarr") is
// kept (decided 02/10); a "webhook" or "script" backend counts as none.
//
// Nothing reaches a backend while ViewLok is not active (VIEWLOK_ACTIVE, switched on at the
// changeover): the dispatcher then behaves as with no backend configured, as JellyCrowd does.
//
// Every backend operation of a title runs under its lock, after reading the request again (lesson 15).

import type { FastifyBaseLogger } from 'fastify';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { NotificationService } from '../notify/service.js';
import type { QuotaService } from '../quota/service.js';
import type { SpaceGuard } from '../quota/space.js';
import type { Dispatch, ServarrDownloadClient } from '../servarr/download-client.js';
import type { SettingsStore } from '../settings.js';
import { KeyedLock, titleKey } from './locks.js';
import { scopeOf, type RequestRecord } from './model.js';
import { isAwaitingRelease, isDispatchRetryDue, isDue, isNotFoundPremature, isRetriable, searchStartedAt, stillWantedByOthers, wantedByChild } from './scope.js';
import type { RequestStore } from './store.js';

/**
 * Stuck requests are searched again every 6 h at most for 14 days (:22-23), the requester then told it is not found yet.
 * JellyCrowd gave up there; ViewLok's own (asked 12/11/2026: « NAZA », its first WEB release out six weeks after the
 * window, found by hand): searched on once a day, for as long as the request stands, as the audiobooks are.
 */
export const RETRY_STUCK_INTERVAL_MS = 6 * 3600_000;
export const RETRY_STUCK_MAX_AGE_MS = 14 * 86_400_000;
export const RETRY_LATE_INTERVAL_MS = 24 * 3600_000;

/** A dispatch error is kept to 500 characters (:426, lesson 35). */
export const truncateError = (message: string) => (message.length > 500 ? message.slice(0, 500) : message);

export interface DispatcherOptions {
  store: RequestStore;
  quota: QuotaService;
  client: ServarrDownloadClient;
  settings: SettingsStore;
  notifications: NotificationService;
  activity: ActivityLog;
  directory: UserDirectory;
  titles: KeyedLock;
  log: FastifyBaseLogger;
  /** ViewLok acts (VIEWLOK_ACTIVE); false: no backend is ever called. */
  active: () => boolean;
  /** A child account (its titles go to the Enfants folder: servarr/download-client.ts). */
  isChild?: (userId: string) => boolean;
  now?: () => Date;
  /** The storage guard (quota/space.ts, 09/12/2026): a request due later waits while the space is short; none: never. */
  space?: Pick<SpaceGuard, 'allows'>;
}

export class DownloadDispatcher {
  private readonly now: () => Date;

  constructor(private readonly o: DispatcherOptions) {
    this.now = o.now ?? (() => new Date());
  }

  /** ActiveClient (:340-352): the configured servarr backend, when ViewLok is active. */
  activeClient(): ServarrDownloadClient | null {
    if (!this.o.active()) return null;
    const s = this.o.settings.all();
    const backend = String(s.DownloadBackend ?? '');
    if (!backend.trim() || backend.toLowerCase() === 'none') return null;
    if (backend.toLowerCase() !== 'servarr') return null;
    return this.o.client.isConfigured(s) ? this.o.client : null;
  }

  private dispatchOf(r: RequestRecord, keep: boolean): Dispatch {
    return {
      mediaType: r.mediaType, tmdbId: r.tmdbId, season: r.season, episode: r.episode, title: r.title,
      keepScopes: keep ? stillWantedByOthers(this.o.store.all(), r) : [],
      forChild: this.o.isChild ? wantedByChild(this.o.store.all(), r, this.o.isChild) : false,
    };
  }

  private log(level: string, message: string, userId: string): void {
    void this.o.directory.name(userId).then((name) => {
      try {
        this.o.activity.log(level, 'download', message, name);
      } catch {
        // the activity log is best-effort
      }
    });
  }

  /** DispatchAsync (:71-88): a due request, now; no quota check here. */
  async dispatch(r: RequestRecord): Promise<boolean> {
    const now = this.now();
    if (!isDue(r, now)) return false;
    const client = this.activeClient();
    if (!client) return false;
    return this.dispatchOne(r, client, now);
  }

  /**
   * DispatchDueAsync (:91-127): each due request is checked against the quota at the moment it
   * would download (a future release reserved nothing until now, lesson 18); over quota it is
   * held, not sent.
   */
  async dispatchDue(): Promise<void> {
    const client = this.activeClient();
    if (!client) return;
    const now = this.now();
    for (const r of this.o.store.dueForDispatch(now)) {
      // One that keeps failing is retried at a growing interval, not on every pass (JellyCrowd 1.7).
      if (!isDispatchRetryDue(r, now)) continue;
      // Within the quota, then within the space ViewLok has (the storage guard, quota/space.ts: this request already counts
      // among those on their way).
      const withinQuota = this.o.quota.isWithinQuota(r.userId);
      if (!withinQuota || (this.o.space && !this.o.space.allows())) {
        const held = this.o.store.holdForQuota(r.id, withinQuota);
        if (held) {
          void this.o.notifications.personal(held.userId, 'QuotaExpiry', (t) => ({
            title: held.title, subject: t(withinQuota ? 'notif_space_held_subject' : 'notif_quota_held_subject'),
            body: t(withinQuota ? 'notif_space_held_available_body' : 'notif_quota_held_available_body').replaceAll('{title}', held.title),
          }), held.posterPath).catch(() => undefined);
        }
        continue;
      }
      await this.dispatchOne(r, client, now);
    }
  }

  /** TestActiveAsync (:130-142): with the saved settings; throws what went wrong. */
  async testActive(): Promise<void> {
    const backend = String(this.o.settings.get('DownloadBackend') ?? '');
    if (!backend.trim() || backend.toLowerCase() === 'none') throw new Error('No download backend is selected.');
    if (backend.toLowerCase() !== 'servarr') throw new Error('The selected download backend is not available.');
    await this.o.client.test();
  }

  /** CancelAsync (:145-174): best-effort, after any operation already running for the title. */
  async cancel(r: RequestRecord): Promise<void> {
    const client = this.activeClient();
    if (!client) return;
    try {
      await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), () => client.cancel(this.dispatchOf(r, true)));
      this.o.log.info({ requestId: r.id }, 'download backend: cancel requested');
    } catch (err) {
      this.o.log.warn({ requestId: r.id, err: (err as Error).message }, 'download backend: cancel failed');
    }
  }

  /**
   * PurgeAsync (:177-215): false when it failed (the deletion is retried); true without a backend.
   * libraryDeletesFiles: Jellyfin deletes the files right after, Radarr/Sonarr only drop the title.
   */
  async purge(r: RequestRecord, libraryDeletesFiles = false): Promise<boolean> {
    const client = this.activeClient();
    if (!client) return true;
    try {
      const ok = await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), () => client.purge({ ...this.dispatchOf(r, true), keepFiles: libraryDeletesFiles }));
      if (ok) this.o.log.info({ requestId: r.id, title: r.title }, 'download backend: purged');
      else this.o.log.warn({ requestId: r.id }, 'download backend: purge incomplete; will retry');
      return ok;
    } catch (err) {
      this.o.log.warn({ requestId: r.id, err: (err as Error).message }, 'download backend: purge failed');
      return false;
    }
  }

  /** RescanAsync (:218-238): an import hint, best-effort. */
  async rescan(r: RequestRecord): Promise<void> {
    const client = this.activeClient();
    if (!client) return;
    try {
      await client.rescan(this.dispatchOf(r, false));
    } catch (err) {
      this.o.log.debug({ requestId: r.id, err: (err as Error).message }, 'download backend: rescan failed');
    }
  }

  /**
   * RetryAsync (:241-284): under the title's lock, only a request still Approved. It does not look at DispatchedAt
   * (1-demandes §20 C 19, reproduced) but, ViewLok's own (asked 02/11/2026), a title not out yet is left alone: sent
   * ahead of its date, it skipped the quota check of its release (dispatchDue), and a member went over her quota.
   */
  async retry(r: RequestRecord): Promise<boolean> {
    const client = this.activeClient();
    if (!client) return false;
    const now = this.now();
    try {
      return await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), async () => {
        const current = this.o.store.get(r.id);
        if (!current || !isRetriable(current, now)) return false;
        await client.retry(this.dispatchOf(current, false));
        this.o.store.setDispatchError(r.id, null, now);
        this.o.log.info({ requestId: r.id, title: r.title }, 'download backend: search retried');
        this.log('info', `Retry search for ${r.title}`, current.userId);
        return true;
      });
    } catch (err) {
      const message = truncateError((err as Error).message);
      this.o.store.setDispatchError(r.id, message, now);
      this.o.log.warn({ requestId: r.id, err: message }, 'download backend: retry failed');
      this.log('error', `Retry failed for ${r.title}: ${message}`, r.userId);
      return false;
    }
  }

  /**
   * RetryStuckAsync (:287-338): approved and already sent; a premature "not found" is withdrawn
   * (lesson 34); not out yet: skipped; searched again every 6 h for 14 days; past them, the
   * requester is told once that it is not found yet, and it is searched again once a day.
   */
  async retryStuck(): Promise<void> {
    if (!this.activeClient()) return;
    const now = this.now();
    for (const candidate of this.o.store.all()) {
      if (candidate.status !== 'Approved' || candidate.dispatchedAt === null) continue;
      let r = candidate;
      if (isNotFoundPremature(r, now, RETRY_STUCK_MAX_AGE_MS)) r = this.o.store.clearNotFoundNotified(r.id) ?? r;
      if (isAwaitingRelease(r, now)) continue;
      const late = now.getTime() - searchStartedAt(r) > RETRY_STUCK_MAX_AGE_MS;
      if (late) this.notifyNotFound(r, now);
      const lastAttempt = Date.parse(r.dispatchAttemptedAt ?? r.dispatchedAt!);
      if (now.getTime() - lastAttempt < (late ? RETRY_LATE_INTERVAL_MS : RETRY_STUCK_INTERVAL_MS)) continue;
      // ViewLok's own: a download already in the queue (on its way, or held back at import) is not searched again,
      // which would only grab the same release once more; looked at again in 6 h.
      if (await this.inQueue(r)) {
        this.o.store.setDispatchError(r.id, r.dispatchError, now);
        continue;
      }
      await this.retry(r);
    }
  }

  /** Whether the request has a download in Radarr's or Sonarr's queue (unreadable: no, the retry goes on as before). */
  private async inQueue(r: RequestRecord): Promise<boolean> {
    const client = this.activeClient();
    if (!client) return false;
    try {
      return await client.hasQueuedDownload(scopeOf(r));
    } catch (err) {
      this.o.log.debug({ requestId: r.id, err: (err as Error).message }, 'download backend: queue not read before a retry');
      return false;
    }
  }

  // NotifyNotFoundAsync (:357-383): once; its words say the search goes on (ViewLok's own, 12/11/2026).
  private notifyNotFound(r: RequestRecord, now: Date): void {
    if (r.notFoundNotifiedAt !== null) return;
    const stamped = this.o.store.markNotFoundNotified(r.id, now);
    if (!stamped) return;
    this.o.log.info({ requestId: r.id, title: r.title }, 'not found within the 14 days; the requester told, searched on once a day');
    void this.o.notifications.personal(r.userId, 'Decision', (t) => ({
      title: r.title, subject: t('notif_notfound_subject'), body: t('notif_notfound_body').replaceAll('{title}', r.title),
    }), r.posterPath).catch(() => undefined);
  }

  /**
   * DispatchOneAsync (:389-439): under the title's lock, a request still due is sent and marked;
   * a failure keeps its error (500 characters) and tells the requester on the FIRST failure only
   * (lesson 35).
   */
  private async dispatchOne(r: RequestRecord, client: ServarrDownloadClient, now: Date): Promise<boolean> {
    try {
      return await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), async () => {
        const current = this.o.store.get(r.id);
        if (!current || !isDue(current, now)) return false;
        await client.dispatch(this.dispatchOf(current, false));
        this.o.store.markDispatched(r.id, now);
        this.o.log.info({ requestId: r.id, title: r.title }, 'dispatched to the servarr download backend');
        this.log('info', `Dispatched ${r.title} to servarr`, current.userId);
        return true;
      });
    } catch (err) {
      const message = truncateError((err as Error).message);
      const firstFailure = !r.dispatchError;
      // The same failure again only refreshes the attempt: logging every retry buried the activity log under one
      // stuck request (JellyCrowd 1.7, 84 % of its log).
      if (r.dispatchError !== message) {
        this.o.log.warn({ requestId: r.id, err: message }, 'dispatch to the servarr download backend failed');
        this.log('error', `Dispatch failed for ${r.title}: ${message}`, r.userId);
      } else {
        this.o.log.debug({ requestId: r.id, err: message }, 'dispatch failed again');
      }
      this.o.store.setDispatchError(r.id, message, now);
      if (firstFailure) void this.o.notifications.requestEvent(r, 'Failed').catch(() => undefined);
      return false;
    }
  }
}
