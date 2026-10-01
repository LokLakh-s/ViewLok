// The viewing history (JC/Services/PlaybackHistoryEntryPoint.cs, JsonPlaybackHistoryStore.cs;
// JC/Api/HistoryController.cs). JellyCrowd heard Jellyfin's PlaybackStart/Progress/Stopped; ViewLok
// gets the same moments from the watch (watch/playback.ts: Jellyfin's sessions, every app), and
// applies JellyCrowd's rule:
//   - a playback is captured at its start (or at the first progress when it was already running),
//     with the member, the item, its type, the app, the library, and for an episode its series,
//     season and number (:80-115, 169-196);
//   - the time watched adds up the gaps between updates while not paused, each gap 5 min at most
//     (:26-27, 109-114, 213-222): the watch counts it so already (watchedMs);
//   - at the stop, the playback is kept when it lasted 1 min or more, dated from its start, its
//     minutes rounded to 2 decimals (:117-153);
//   - nothing is captured nor kept while StatsEnabled is off (:82, 92, 130).
// 200 000 entries at most, the oldest dropped (JsonPlaybackHistoryStore.cs:20, 175-183).

import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { roundEven } from '../api/http.js';
import type { Db } from '../db.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { SettingsStore } from '../settings.js';
import type { PlaybackEvent } from '../watch/playback.js';

export const HISTORY_MAX = 200_000;
const MIN_PLAY_MINUTES = 1.0;

/** JC/Models/PlaybackRecord.cs */
export interface PlaybackRecord {
  id: string;
  userId: string;
  userName: string;
  itemId: string;
  itemName: string;
  itemType: string;
  seriesName: string;
  seriesId: string;
  season: number | null;
  episode: number | null;
  client: string;
  libraryName: string;
  /** ISO, the start of the playback. */
  playedAt: string;
  minutes: number;
}

interface Row {
  id: string;
  user_id: string;
  user_name: string;
  item_id: string;
  item_name: string;
  item_type: string;
  series_name: string;
  series_id: string;
  season: number | null;
  episode: number | null;
  client: string;
  library_name: string;
  played_at: string;
  minutes: number;
}

const toRecord = (r: Row): PlaybackRecord => ({
  id: r.id, userId: r.user_id, userName: r.user_name, itemId: r.item_id, itemName: r.item_name, itemType: r.item_type, seriesName: r.series_name,
  seriesId: r.series_id, season: r.season, episode: r.episode, client: r.client, libraryName: r.library_name, playedAt: r.played_at, minutes: r.minutes,
});

export class HistoryStore {
  constructor(private readonly db: Db) {}

  /** AddAsync (:34-50) with the cap. */
  add(record: Omit<PlaybackRecord, 'id'>): PlaybackRecord {
    const full = { id: randomUUID().replace(/-/g, ''), ...record };
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO playback_history (id, user_id, user_name, item_id, item_name, item_type, series_name, series_id, season, episode, client, library_name, played_at, minutes)
        VALUES (@id, @userId, @userName, @itemId, @itemName, @itemType, @seriesName, @seriesId, @season, @episode, @client, @libraryName, @playedAt, @minutes)`).run(full);
      const count = (this.db.prepare('SELECT COUNT(*) AS n FROM playback_history').get() as { n: number }).n;
      if (count > HISTORY_MAX) {
        this.db.prepare(`DELETE FROM playback_history WHERE id NOT IN (SELECT id FROM playback_history ORDER BY played_at DESC, rowid ASC LIMIT ${HISTORY_MAX})`).run();
      }
    })();
    return full;
  }

  /** GetAllAsync (:78-90): newest first. */
  all(): PlaybackRecord[] {
    return (this.db.prepare('SELECT * FROM playback_history ORDER BY played_at DESC, rowid ASC').all() as Row[]).map(toRecord);
  }

  /** GetSinceAsync (:93-105): newest first. */
  since(iso: string): PlaybackRecord[] {
    return (this.db.prepare('SELECT * FROM playback_history WHERE played_at >= ? ORDER BY played_at DESC, rowid ASC').all(iso) as Row[]).map(toRecord);
  }

  /** GetByUserAsync (:108-121): newest first, `limit` at most (0: all). */
  byUser(userId: string, limit: number): PlaybackRecord[] {
    const rows = this.db.prepare(`SELECT * FROM playback_history WHERE user_id = ? ORDER BY played_at DESC, rowid ASC${limit > 0 ? ` LIMIT ${limit}` : ''}`).all(userId) as Row[];
    return rows.map(toRecord);
  }

  /**
   * When each media of the library was last watched, by anyone (the administrators' "Médias", 20/10/2026), by item id:
   * a movie by its own plays, a season and a series by their episodes'. Episodes are matched through the library index
   * (library_items), so the entries imported without their series count too; a media gone from the library has none.
   */
  lastPlayedByItem(): Map<string, string> {
    const rows = this.db.prepare(`
      SELECT m.item_id AS id, MAX(h.played_at) AS at FROM playback_history h JOIN library_items m ON m.item_id = h.item_id AND m.type = 'Movie' GROUP BY m.item_id
      UNION ALL
      SELECT e.season_id, MAX(h.played_at) FROM playback_history h JOIN library_items e ON e.item_id = h.item_id AND e.type = 'Episode'
        WHERE e.season_id IS NOT NULL GROUP BY e.season_id
      UNION ALL
      SELECT e.series_id, MAX(h.played_at) FROM playback_history h JOIN library_items e ON e.item_id = h.item_id AND e.type = 'Episode'
        WHERE e.series_id IS NOT NULL GROUP BY e.series_id`).all() as { id: string; at: string }[];
    return new Map(rows.map((r) => [r.id, r.at]));
  }

  /** The earliest playback of anyone (StatsService.cs:64-66). */
  earliest(): string | null {
    return (this.db.prepare('SELECT MIN(played_at) AS t FROM playback_history').get() as { t: string | null }).t;
  }

  /** DeleteByUserAsync (:124-142). */
  deleteByUser(userId: string): number {
    return this.db.prepare('DELETE FROM playback_history WHERE user_id = ?').run(userId).changes;
  }

  /** DeleteOneAsync (:145-164): only the member's own. */
  deleteOne(userId: string, id: string): boolean {
    return this.db.prepare('DELETE FROM playback_history WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  }
}

interface Capture {
  record: Omit<PlaybackRecord, 'id' | 'minutes'>;
  minutes: number;
}

/**
 * Turns the watch's playback events into history entries. The library's name is read once per
 * playback (GET /Items/{id}/Ancestors in the member's view: the library folder), as JellyCrowd
 * took the item's first collection folder (:234-248); best-effort, "" when unknown.
 */
export class HistoryRecorder {
  private readonly sessions = new Map<string, Capture>();

  constructor(private readonly deps: { store: HistoryStore; settings: SettingsStore; jellyfin: JellyfinClient; log: FastifyBaseLogger }) {}

  private chain: Promise<void> = Promise.resolve();

  private enabled(): boolean {
    return this.deps.settings.get('StatsEnabled') === true;
  }

  /** Takes the events one after the other: a capture awaits Jellyfin, its stop must wait for it. */
  handle(e: PlaybackEvent): Promise<void> {
    this.chain = this.chain.then(() => this.onEvent(e)).catch((err: unknown) => {
      this.deps.log.debug({ err: (err as Error).message }, 'history: an event could not be handled');
    });
    return this.chain;
  }

  /** Resolves once the events handed so far are handled. */
  idle(): Promise<void> {
    return this.chain;
  }

  async onEvent(e: PlaybackEvent): Promise<void> {
    if (e.kind === 'playback-started') {
      if (!this.enabled()) return;
      this.sessions.set(e.sessionId, await this.capture(e));
      return;
    }
    if (e.kind === 'playback-progress') {
      if (!this.enabled()) return;
      const state = this.sessions.get(e.sessionId);
      // Progress without a tracked start: tracking begins now (:98-107).
      if (!state) this.sessions.set(e.sessionId, await this.capture(e));
      else state.minutes += e.watchedMs / 60_000;
      return;
    }
    const state = this.sessions.get(e.sessionId);
    if (!state) return;
    this.sessions.delete(e.sessionId);
    state.minutes += e.watchedMs / 60_000;
    if (!this.enabled() || state.minutes < MIN_PLAY_MINUTES) return;
    try {
      this.deps.store.add({ ...state.record, minutes: roundEven(state.minutes, 2) });
    } catch (err) {
      this.deps.log.debug({ err: (err as Error).message }, 'history: a playback could not be stored');
    }
  }

  private async capture(e: PlaybackEvent): Promise<Capture> {
    const episode = e.item.type === 'Episode';
    return {
      record: {
        userId: e.userId, userName: e.userName, itemId: e.item.id, itemName: e.item.name, itemType: e.item.type, client: e.client,
        libraryName: await this.libraryOf(e.item.id, e.userId), playedAt: e.at,
        seriesName: episode ? e.item.seriesName ?? '' : '', seriesId: episode ? e.item.seriesId ?? '' : '',
        season: episode ? e.item.season : null, episode: episode ? e.item.episode : null,
      },
      minutes: 0,
    };
  }

  private async libraryOf(itemId: string, userId: string): Promise<string> {
    try {
      const folder = (await this.deps.jellyfin.ancestors(itemId, userId)).find((a) => a.Type === 'CollectionFolder');
      return typeof folder?.Name === 'string' ? folder.Name : '';
    } catch {
      return '';
    }
  }
}
