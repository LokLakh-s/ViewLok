// Stalled downloads (RecoverStalledDownloads): a grab that has not progressed for
// StalledRecoveryMinutes is blocklisted and searched again, within the request's own scope only
// (lesson 13). JellyCrowd's StallTracker and ServarrStalledRecovery (JC/Services/StallTracker.cs,
// ServarrStalledRecovery.cs, line references below).

import type { FastifyBaseLogger } from 'fastify';
import { KeyedLock, titleKey } from '../requests/locks.js';
import type { RequestRecord } from '../requests/model.js';
import type { RequestStore } from '../requests/store.js';
import type { Settings } from '../settings.js';
import { ServarrError, type Json, type ServarrClient } from './client.js';
import type { ServarrDownloadClient } from './download-client.js';
import { findEpisode, idOf, movieQueueRecordIds, parseMovieQueue, parseSeriesQueue, seriesQueueRecordIds } from './parse.js';

/**
 * StallTracker (:27-56), in memory: queued, downloading or warning below 100 % is a candidate;
 * any progress restarts its clock; it fires once per stall, then forgets the item.
 */
export class StallTracker {
  private readonly entries = new Map<string, { lastPercent: number; since: number }>();

  shouldRecover(key: string, percent: number, state: string, now: number, thresholdMs: number): boolean {
    const candidate = state === 'warning' || state === 'downloading' || state === 'queued';
    if (!candidate || percent >= 100) {
      this.entries.delete(key);
      return false;
    }
    const entry = this.entries.get(key);
    if (!entry || percent > entry.lastPercent) {
      this.entries.set(key, { lastPercent: percent, since: now });
      return false;
    }
    if (now - entry.since >= thresholdMs) {
      this.entries.delete(key);
      return true;
    }
    return false;
  }

  forget(key: string): void {
    this.entries.delete(key);
  }
}

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
// RadarrConfigured / SonarrConfigured (:214-218): URL and key only, here.
const radarr = (s: Settings) => !!str(s, 'RadarrUrl').trim() && !!str(s, 'RadarrApiKey').trim();
const sonarr = (s: Settings) => !!str(s, 'SonarrUrl').trim() && !!str(s, 'SonarrApiKey').trim();

export interface StalledRecoveryOptions {
  servarr: ServarrClient;
  client: ServarrDownloadClient;
  store: RequestStore;
  settings: () => Settings;
  titles: KeyedLock;
  log: FastifyBaseLogger;
  now?: () => Date;
}

export class StalledRecovery {
  readonly tracker = new StallTracker();

  constructor(private readonly o: StalledRecoveryOptions) {}

  /** RecoverAsync (:57-93): never throws. */
  async recover(): Promise<void> {
    const s = this.o.settings();
    if (s.RecoverStalledDownloads !== true || s.DownloadBackend !== 'servarr') return;
    const thresholdMs = Math.max(1, s.StalledRecoveryMinutes as number) * 60_000;
    const now = (this.o.now ?? (() => new Date()))().getTime();
    try {
      const approved = this.o.store.all().filter((r) => r.status === 'Approved');
      if (approved.length === 0) return;
      if (radarr(s) && approved.some((r) => r.mediaType === 'movie')) await this.movies(s, approved, now, thresholdMs);
      if (sonarr(s) && approved.some((r) => r.mediaType === 'tv')) await this.shows(s, approved, now, thresholdMs);
    } catch (err) {
      this.o.log.warn({ err: (err as Error).message }, 'stalled-download recovery failed');
    }
  }

  // A request cancelled since the sweep started must not be searched again (:192-193).
  private stillApproved(r: RequestRecord): boolean {
    return this.o.store.get(r.id)?.status === 'Approved';
  }

  // Removed and blocklisted. A pack has one record per episode, all gone with the first one removed: a record no longer
  // there (404) is no failure, which left the other requests of the sweep unrecovered (22/12/2026).
  private async drop(url: string, key: string, ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      try {
        await this.o.servarr.deleteQueueItem(url, key, id, true, true);
      } catch (err) {
        if (!(err instanceof ServarrError) || err.status !== 404) throw err;
      }
    }
  }

  // RecoverMoviesAsync (:95-135).
  private async movies(s: Settings, approved: RequestRecord[], now: number, thresholdMs: number): Promise<void> {
    const [url, key] = [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')];
    const queueJson = await this.o.servarr.queue(url, key, false);
    const queue = parseMovieQueue(queueJson);
    for (const r of approved.filter((x) => x.mediaType === 'movie')) {
      const progress = queue.get(r.tmdbId);
      if (!progress) {
        this.tracker.forget(r.id);
        continue;
      }
      if (!this.tracker.shouldRecover(r.id, progress.Percent, progress.State, now, thresholdMs)) continue;
      await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), async () => {
        if (!this.stillApproved(r)) return;
        await this.drop(url, key, movieQueueRecordIds(queueJson, r.tmdbId));
        const movieId = idOf(await this.o.servarr.movieByTmdb(url, key, r.tmdbId));
        if (movieId !== null) await this.o.servarr.command(url, key, { name: 'MoviesSearch', movieIds: [movieId] });
        this.o.log.info({ title: r.title }, 'recovered a stalled download (blocklisted and searched again)');
      });
    }
  }

  // RecoverShowsAsync (:137-189): the request's own scope only (:150-153).
  private async shows(s: Settings, approved: RequestRecord[], now: number, thresholdMs: number): Promise<void> {
    const [url, key] = [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')];
    const queueJson = await this.o.servarr.queue(url, key, true);
    const queue = parseSeriesQueue(queueJson);
    for (const r of approved.filter((x) => x.mediaType === 'tv')) {
      // A show Sonarr files under another series is looked for there, in Sonarr's season numbering.
      const at = await this.o.client.sonarrScopeOf(r);
      if (at === null) continue;
      const { tvdbId, season } = at;
      const match = queue.find((q) => q.tvdbId === tvdbId && (season === null || q.season === season)
        && (season === null || r.episode === null || q.episode === r.episode));
      if (!match) {
        this.tracker.forget(r.id);
        continue;
      }
      if (!this.tracker.shouldRecover(r.id, match.progress.Percent, match.progress.State, now, thresholdMs)) continue;
      await this.o.titles.run(titleKey(r.mediaType, r.tmdbId), async () => {
        if (!this.stillApproved(r)) return;
        await this.drop(url, key, seriesQueueRecordIds(queueJson, tvdbId, season, r.episode));
        const seriesId = idOf(await this.o.servarr.seriesByTvdb(url, key, tvdbId));
        if (seriesId !== null) {
          const command = await this.search(url, key, seriesId, season, r.episode);
          if (command) await this.o.servarr.command(url, key, command);
        }
        this.o.log.info({ title: r.title }, 'recovered a stalled download (blocklisted and searched again)');
      });
    }
  }

  // BuildSearchAsync (:197-212): the scope's search; none for an episode Sonarr does not list.
  private async search(url: string, key: string, seriesId: number, season: number | null, episode: number | null): Promise<Json | null> {
    if (season === null) return { name: 'SeriesSearch', seriesId };
    if (episode === null) return { name: 'SeasonSearch', seriesId, seasonNumber: season };
    const episodes = await this.o.servarr.episodes(url, key, seriesId);
    const listed = episodes === null ? null : findEpisode(episodes, season, episode);
    return listed ? { name: 'EpisodeSearch', episodeIds: [listed.id] } : null;
  }
}
