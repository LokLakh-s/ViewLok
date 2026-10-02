// The next season, requested by itself (JellyCrowd M39): when a member who opted in plays an
// episode close to the end of its season, in any app, the next season is requested for them
// through the normal path. JellyCrowd's NextSeasonEntryPoint, NextSeasonRequester and
// NextSeasonPlanner (JC/Services/…, line references below), fed here by the Jellyfin watch's
// playback starts (WebSocket "Sessions") instead of ISessionManager.PlaybackStart.

import type { FastifyBaseLogger } from 'fastify';
import { parseDetails, type Episode, type Season } from '../catalog/parse.js';
import type { SeriesStructure } from '../catalog/service.js';
import type { Db } from '../db.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { parseTmdbId } from '../library/sync.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { PrefsStore } from '../members/prefs.js';
import type { NotificationService } from '../notify/service.js';
import type { SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { PlaybackEvent } from '../watch/playback.js';
import type { RequestCreationService } from './creation.js';
import { parseReleaseDate } from './scope.js';

export const MAX_EPISODES_LEFT = 10; // NextSeasonPlanner.cs:17
/** The ledger keeps this many entries, the oldest dropped first (JsonAutoRequestLedger.cs:20). */
export const MAX_LEDGER_ENTRIES = 5000;

export type NextSeasonOutcome = 'Disabled' | 'NotOptedIn' | 'NotYet' | 'AlreadyHandled' | 'AlreadyInLibrary' | 'Unavailable' | 'Refused' | 'Requested';

/**
 * NextSeasonToRequest (NextSeasonPlanner.cs:29-50): none for a special or an unnumbered episode,
 * an unknown season length, more episodes left than the threshold (0–10), or no next season (an
 * announced season known to be empty does not count).
 */
export function nextSeasonToRequest(seasons: readonly Season[], season: number, episode: number, episodesLeft: number): number | null {
  if (season <= 0 || episode <= 0) return null;
  const current = seasons.find((s) => s.SeasonNumber === season);
  const count = current?.EpisodeCount;
  if (count === null || count === undefined || count <= 0) return null;
  if (count - episode > Math.min(MAX_EPISODES_LEFT, Math.max(0, episodesLeft))) return null;
  const next = seasons.find((s) => s.SeasonNumber === season + 1);
  return !next || next.EpisodeCount === 0 ? null : season + 1;
}

/**
 * PlanRequests (NextSeasonPlanner.cs:60-73): as the catalogue does it - while some episode is to
 * air, one request per episode on its date; else one for the season.
 */
export function planRequests(episodes: readonly Episode[], today: Date): { episode: number | null; airDate: string | null }[] {
  const numbered = episodes.filter((e) => e.EpisodeNumber > 0);
  const day = (t: number) => Math.floor(t / 86_400_000);
  const hasFuture = numbered.some((e) => {
    const air = parseReleaseDate(e.AirDate ?? null);
    return air !== null && day(air.getTime()) > day(today.getTime());
  });
  if (numbered.length === 0 || !hasFuture) return [{ episode: null, airDate: null }];
  return numbered.map((e) => ({ episode: e.EpisodeNumber, airDate: e.AirDate ?? null }));
}

/** The seasons already requested automatically, once per member and season (auto_requests). */
export class AutoRequestLedger {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date(), private readonly max = MAX_LEDGER_ENTRIES) {}

  contains(userId: string, tmdbId: number, season: number): boolean {
    return this.db.prepare('SELECT 1 FROM auto_requests WHERE user_id = ? AND tmdb_id = ? AND season = ?').get(userId, tmdbId, season) !== undefined;
  }

  /** RecordAsync (JsonAutoRequestLedger.cs:251-275): once; past the bound, the oldest go. */
  record(userId: string, tmdbId: number, season: number): void {
    this.db.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO auto_requests (user_id, tmdb_id, season, at) VALUES (?, ?, ?, ?)').run(userId, tmdbId, season, this.now().toISOString());
      this.db.prepare(`DELETE FROM auto_requests WHERE rowid NOT IN (SELECT rowid FROM auto_requests ORDER BY rowid DESC LIMIT ${Math.max(1, this.max)})`).run();
    })();
  }
}

export interface NextSeasonDeps {
  settings: SettingsStore;
  prefs: PrefsStore;
  structure: SeriesStructure;
  index: LibraryIndex;
  tmdb: CachingTmdbClient;
  creator: RequestCreationService;
  ledger: AutoRequestLedger;
  notifications: NotificationService;
  activity: ActivityLog;
  directory: UserDirectory;
  jellyfin: JellyfinClient;
  log: FastifyBaseLogger;
  now?: () => Date;
}

export class NextSeasonRequester {
  private readonly now: () => Date;

  constructor(private readonly d: NextSeasonDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /**
   * NextSeasonEntryPoint.OnPlaybackStart and ResolveEpisode (:147-175): an episode with numbers,
   * season above 0, of a series TMDB identifies. Never throws (playback is never held up).
   */
  async onPlaybackStarted(e: PlaybackEvent): Promise<NextSeasonOutcome | null> {
    if (this.d.settings.get('AutoNextSeasonEnabled') !== true) return null;
    const { item } = e;
    if (item.type !== 'Episode' || item.season === null || item.season <= 0 || item.episode === null || !item.seriesId) return null;
    try {
      const series = await this.seriesOf(item.seriesId);
      if (!series) return null;
      const outcome = await this.consider(e.userId, series.tmdbId, series.name || item.seriesName || '', item.season, item.episode);
      this.d.log.debug({ outcome, season: item.season, episode: item.episode }, 'next season considered');
      return outcome;
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, 'could not consider the next season');
      return null;
    }
  }

  // The played episode's series: its TMDB id from the index, else from Jellyfin.
  private async seriesOf(seriesId: string): Promise<{ tmdbId: number; name: string } | null> {
    const entry = this.d.index.get(seriesId);
    if (entry?.type === 'Series' && entry.tmdbId !== null) return { tmdbId: entry.tmdbId, name: entry.name };
    const item = await this.d.jellyfin.item(seriesId, 'ProviderIds');
    const tmdbId = item ? parseTmdbId(item.ProviderIds) : null;
    return item && tmdbId !== null ? { tmdbId, name: typeof item.Name === 'string' ? item.Name : '' } : null;
  }

  /**
   * ConsiderAsync (NextSeasonRequester.cs:74-150): the option on and the member's consent; the
   * next season per the planner; once per member and season; already (even partly) in the
   * library: recorded, nothing charged (lesson 37); each request through the normal path; when
   * none was made and a check could not be done, the season stays open for a later episode.
   */
  async consider(userId: string, seriesTmdbId: number, seriesName: string, season: number, episode: number): Promise<NextSeasonOutcome> {
    if (this.d.settings.get('AutoNextSeasonEnabled') !== true) return 'Disabled';
    if (!this.d.prefs.get(userId).autoRequestNextSeason) return 'NotOptedIn';
    const seasons = await this.d.structure.seasons(seriesTmdbId, 'en-US');
    const next = nextSeasonToRequest(seasons, season, episode, this.d.settings.get('AutoNextSeasonEpisodesLeft') as number);
    if (next === null) return 'NotYet';
    if (this.d.ledger.contains(userId, seriesTmdbId, next)) return 'AlreadyHandled';
    if (this.d.index.findEpisodeItemId(seriesTmdbId, next, null) !== null) {
      this.d.ledger.record(userId, seriesTmdbId, next);
      return 'AlreadyInLibrary';
    }
    const episodes = await this.d.structure.episodes(seriesTmdbId, next, 'en-US');
    const poster = await this.poster(seriesTmdbId);
    let created = 0;
    let unavailable = false;
    for (const plan of planRequests(episodes, this.now())) {
      const result = await this.d.creator.create(userId, {
        tmdbId: seriesTmdbId, mediaType: 'tv', title: seriesName, posterPath: poster, season: next, episode: plan.episode, releaseDate: plan.airDate, desiredAt: null,
      });
      if (result.outcome === 'Created') created++;
      else if (result.outcome === 'Unavailable') unavailable = true;
    }
    if (created === 0 && unavailable) return 'Unavailable';
    this.d.ledger.record(userId, seriesTmdbId, next);
    if (created === 0) return 'Refused';
    await this.announce(userId, seriesName, poster, season, next);
    return 'Requested';
  }

  // FindPosterAsync (:153-164): never blocks the request.
  private async poster(tmdbId: number): Promise<string | null> {
    try {
      return parseDetails(await this.d.tmdb.details('tv', tmdbId, 'en-US'), 'tv')?.PosterPath ?? null;
    } catch {
      return null;
    }
  }

  // Announce (:168-184): the member's bell and channels (Decision), and the activity log.
  private async announce(userId: string, seriesName: string, poster: string | null, season: number, next: number): Promise<void> {
    await this.d.notifications.personal(userId, 'Decision', (t) => ({
      title: seriesName, subject: t('notif_auto_season_subject'),
      body: t('notif_auto_season_body').replaceAll('{title}', seriesName).replaceAll('{season}', String(next)).replaceAll('{previous}', String(season)),
    }), poster).catch(() => undefined);
    const name = await this.d.directory.name(userId);
    try {
      this.d.activity.log('info', 'user', `${name}: season ${next} of ${seriesName} requested automatically`, name);
    } catch {
      // best-effort
    }
  }
}
