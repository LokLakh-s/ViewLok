// The live download state of approved requests, read from Radarr's and Sonarr's queues as
// JellyCrowd's ServarrStatusService does (JC/Services/ServarrStatusService.cs, line references
// below): movies by TMDB id, episodes by TVDB id (+ season, + episode); outside the queue, the
// item's own state (missing, unreleased, completed), kept 60 s so the app's fast poll does not
// hammer the *arr. Best-effort: a failure leaves the list shorter, never an error.

import type { FastifyBaseLogger } from 'fastify';
import type { RequestRecord } from '../requests/model.js';
import type { Settings } from '../settings.js';
import type { ServarrClient } from './client.js';
import type { ServarrDownloadClient } from './download-client.js';
import { episodesState, idOf, movieState, parseMovieQueue, parseSeriesQueue, type QueueProgress, type SeriesQueueItem } from './parse.js';

/** JC/Models/DownloadStatusDto.cs, property order. */
export interface DownloadStatusDto {
  RequestId: string;
  State: string;
  Percent: number;
  TimeLeft: string | null;
  SizeBytes: number;
}

const ITEM_STATE_TTL_MS = 60_000; // :22

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
// RadarrConfigured / SonarrConfigured (:227-231): URL and key only.
const radarr = (s: Settings) => !!str(s, 'RadarrUrl').trim() && !!str(s, 'RadarrApiKey').trim();
const sonarr = (s: Settings) => !!str(s, 'SonarrUrl').trim() && !!str(s, 'SonarrApiKey').trim();

const toDto = (requestId: string, p: QueueProgress): DownloadStatusDto => ({ RequestId: requestId, State: p.State, Percent: p.Percent, TimeLeft: p.TimeLeft, SizeBytes: p.SizeBytes });

/** Aggregate (:207-216): a warning first, else the least advanced (a stable OrderBy). */
export function aggregate(matches: readonly SeriesQueueItem[]): QueueProgress {
  const warning = matches.find((m) => m.progress.State === 'warning');
  if (warning) return warning.progress;
  return [...matches].map((m, i) => ({ m, i })).sort((a, b) => a.m.progress.Percent - b.m.progress.Percent || a.i - b.i)[0]!.m.progress;
}

export class ServarrStatusService {
  private readonly itemStates = new Map<string, { at: number; state: string | null }>();

  constructor(
    private readonly servarr: ServarrClient,
    private readonly client: ServarrDownloadClient,
    private readonly settings: () => Settings,
    private readonly log: FastifyBaseLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** GetStatusesAsync (:46-88). */
  async statuses(requests: readonly RequestRecord[]): Promise<DownloadStatusDto[]> {
    const s = this.settings();
    const result: DownloadStatusDto[] = [];
    if (s.DownloadBackend !== 'servarr') return result;
    const pending = requests.filter((r) => r.status === 'Approved');
    if (pending.length === 0) return result;
    const movies = pending.filter((r) => r.mediaType === 'movie');
    if (movies.length > 0 && radarr(s)) await this.movieStatuses(s, movies, result);
    const shows = pending.filter((r) => r.mediaType === 'tv');
    if (shows.length > 0 && sonarr(s)) await this.seriesStatuses(s, shows, result);
    const covered = new Set(result.map((r) => r.RequestId));
    for (const r of pending.filter((x) => !covered.has(x.id))) {
      const state = await this.itemState(s, r);
      if (state !== null) result.push({ RequestId: r.id, State: state, Percent: 0, TimeLeft: null, SizeBytes: 0 });
    }
    return result;
  }

  // GetItemStateAsync (:90-120).
  private async itemState(s: Settings, r: RequestRecord): Promise<string | null> {
    const key = `${r.mediaType}:${r.tmdbId}:${r.season ?? ''}:${r.episode ?? ''}`;
    const cached = this.itemStates.get(key);
    const now = this.now().getTime();
    if (cached && now - cached.at < ITEM_STATE_TTL_MS) return cached.state;
    let state: string | null = null;
    try {
      if (r.mediaType === 'movie' && radarr(s)) {
        state = movieState(await this.servarr.movieByTmdb(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), r.tmdbId));
      } else if (r.mediaType === 'tv' && sonarr(s)) {
        // A show Sonarr files under another series is read there, in Sonarr's season numbering.
        const at = await this.client.sonarrScopeOf(r);
        if (at !== null) {
          const seriesId = idOf(await this.servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), at.tvdbId));
          if (seriesId !== null) state = episodesState(await this.servarr.episodes(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), seriesId), at.season, r.episode, this.now());
        }
      }
    } catch (err) {
      this.log.debug({ err: (err as Error).message }, 'download status: the item state could not be read');
    }
    this.itemStates.set(key, { at: now, state });
    return state;
  }

  // AddMovieStatusesAsync (:140-160).
  private async movieStatuses(s: Settings, movies: RequestRecord[], result: DownloadStatusDto[]): Promise<void> {
    try {
      const byTmdb = parseMovieQueue(await this.servarr.queue(str(s, 'RadarrUrl'), str(s, 'RadarrApiKey'), false));
      for (const r of movies) {
        const p = byTmdb.get(r.tmdbId);
        if (p) result.push(toDto(r.id, p));
      }
    } catch (err) {
      this.log.debug({ err: (err as Error).message }, 'download status: the Radarr queue could not be read');
    }
  }

  // AddSeriesStatusesAsync (:162-203): TMDB → TVDB once per show.
  private async seriesStatuses(s: Settings, shows: RequestRecord[], result: DownloadStatusDto[]): Promise<void> {
    try {
      const items = parseSeriesQueue(await this.servarr.queue(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), true));
      if (items.length === 0) return;
      const scopeOf = new Map<string, { tvdbId: number; season: number | null } | null>();
      for (const r of shows) {
        const k = `${r.tmdbId}:${r.season ?? ''}`;
        if (!scopeOf.has(k)) scopeOf.set(k, await this.client.sonarrScopeOf(r));
        const at = scopeOf.get(k);
        if (!at) continue;
        const matches = items.filter((i) => i.tvdbId === at.tvdbId && (at.season === null || i.season === at.season) && (r.episode === null || i.episode === r.episode));
        if (matches.length > 0) result.push(toDto(r.id, aggregate(matches)));
      }
    } catch (err) {
      this.log.debug({ err: (err as Error).message }, 'download status: the Sonarr queue could not be read');
    }
  }
}
