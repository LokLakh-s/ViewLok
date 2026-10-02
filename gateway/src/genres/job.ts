// The series' genres, cut and completed with IMDb's (rules.ts, asked 17/10/2026) and saved into Jellyfin, so that
// ViewLok's grids, Recherche and Jellyfin's own apps all show them. A minute after the start, then every hour:
//
//   - each series is looked at once (series_genres), and again whenever it shows one of TMDB's merged genres (a
//     refresh that brought them back); one OMDb call per series looked at;
//   - its genres are saved with the "Genres" field locked, so that Jellyfin's refreshes keep them; a series whose
//     genres someone else locked, or whose whole metadata is locked, is left alone (an administrator's own choice);
//   - a series added less than an hour ago waits: Jellyfin may still be filling it in, and a lock now would keep
//     its genres from coming;
//   - saving a series gives its rating to its seasons and episodes that have none of their own (Jellyfin 12.1,
//     ItemUpdateController): the same rating they inherited, but a copy. When the series' rating changes later
//     (a full refresh, an edit), the series is saved again, for its episodes to follow: a child's limits go by them.

import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db.js';
import { JellyfinError, normalizeId, type JellyfinClient } from '../jellyfin.js';
import { OmdbError, type OmdbClient } from './omdb.js';
import { hasMergedGenre, refineSeriesGenres } from './rules.js';

const FIRST_RUN_MS = 60_000;
const INTERVAL_MS = 60 * 60_000;
/** A series younger than this may still be filling in. */
const SETTLE_MS = 60 * 60_000;

export interface SeriesGenresContext {
  db: Db;
  jellyfin: JellyfinClient;
  omdb: OmdbClient;
  log: FastifyBaseLogger;
  now: () => Date;
}

export interface PassResult {
  /** Series whose genres were saved. */
  written: number;
  /** Series saved again for their rating to reach their episodes. */
  resaved: number;
  /** Series looked at whose genres needed nothing. */
  unchanged: number;
  /** Why the pass stopped early, or null. */
  stopped: string | null;
}

interface Row {
  item_id: string;
  written: number;
  official_rating: string | null;
  custom_rating: string | null;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((g, i) => g === b[i]);

export class SeriesGenres {
  private running: Promise<PassResult> | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Bumped by every start and stop, so that a pass still running never revives an old schedule. */
  private generation = 0;
  private stopped = false;
  /** For the administrators' dashboard (admin/tasks.ts). */
  private lastRunAt: number | null = null;
  private nextAt: number | null = null;
  private lastError: string | null = null;

  constructor(private readonly ctx: SeriesGenresContext) {}

  /** When it last ran and runs next, whether it is running, why its last pass stopped early. */
  state() {
    return { lastRunAt: this.lastRunAt, nextAt: this.stopped ? null : this.nextAt, running: this.running !== null, lastError: this.lastError };
  }

  /** A pass in `firstMs`, then one every `intervalMs` after the previous is over; replaces any earlier schedule. */
  start(firstMs = FIRST_RUN_MS, intervalMs = INTERVAL_MS): void {
    this.stop();
    this.stopped = false;
    const generation = ++this.generation;
    const schedule = (ms: number) => {
      this.nextAt = this.ctx.now().getTime() + ms;
      this.timer = setTimeout(() => {
        void this.run().finally(() => {
          if (!this.stopped && generation === this.generation) schedule(intervalMs);
        });
      }, ms);
      // The schedule alone never keeps the process alive.
      this.timer.unref();
    };
    schedule(firstMs);
  }

  /** Stops the schedule; a running pass stops before its next series. */
  stop(): void {
    this.stopped = true;
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** One pass now, or the one running. Never rejects. */
  run(): Promise<PassResult> {
    if (this.running) return this.running;
    const pass = this.pass()
      .catch((err: unknown): PassResult => {
        this.ctx.log.error({ err }, 'series genres: the pass failed unexpectedly');
        return { written: 0, resaved: 0, unchanged: 0, stopped: 'unexpected error' };
      })
      .then((result) => {
        this.lastError = result.stopped && result.stopped !== 'stopped' ? result.stopped : null;
        return result;
      })
      .finally(() => {
        this.running = null;
        this.lastRunAt = this.ctx.now().getTime();
      });
    this.running = pass;
    return pass;
  }

  private async pass(): Promise<PassResult> {
    const { db, jellyfin, omdb, log } = this.ctx;
    const result: PassResult = { written: 0, resaved: 0, unchanged: 0, stopped: null };
    let series;
    try {
      series = await jellyfin.allItems(new URLSearchParams({
        includeItemTypes: 'Series', recursive: 'true', fields: 'Genres,ProviderIds,Settings,CustomRating,DateCreated',
      }));
    } catch (err) {
      if (!(err instanceof JellyfinError)) throw err;
      log.warn({ reason: err.message }, 'series genres: the series could not be listed; next pass in an hour');
      return { ...result, stopped: err.message };
    }
    const rows = new Map((db.prepare('SELECT item_id, written, official_rating, custom_rating FROM series_genres').all() as Row[]).map((r) => [r.item_id, r]));
    const now = this.ctx.now();
    let admin: string | null | undefined;

    for (const s of series) {
      if (this.stopped) return { ...result, stopped: 'stopped' };
      const id = normalizeId(s.Id) ?? s.Id;
      const row = rows.get(id);
      const mine = row?.written === 1;
      const genres = strings(s.Genres);
      // The whole item locked, or its genres by someone else: an administrator's choice.
      if (s.LockData === true || (strings(s.LockedFields).includes('Genres') && !mine)) continue;
      const created = typeof s.DateCreated === 'string' ? Date.parse(s.DateCreated) : NaN;
      const settled = Number.isNaN(created) || now.getTime() - created >= SETTLE_MS;
      const due = genres.length > 0 && settled && (!row || hasMergedGenre(genres));
      const ratingMoved = mine && (row.official_rating !== text(s.OfficialRating) || row.custom_rating !== text(s.CustomRating));
      if (!due && !ratingMoved) continue;

      let next: string[] | null = null;
      if (due) {
        const imdbId = Object.entries(s.ProviderIds ?? {}).find(([k]) => k.toLowerCase() === 'imdb')?.[1];
        let imdb: string[] | null = null;
        try {
          imdb = imdbId ? await omdb.genres(imdbId) : null;
        } catch (err) {
          if (!(err instanceof OmdbError)) throw err;
          if (err.refused) log.error({ reason: err.message }, "series genres: OMDb refused (OMDB_API_KEY, or the day's calls spent); next pass in an hour");
          else log.warn({ reason: err.message }, 'series genres: OMDb unreachable; next pass in an hour');
          return { ...result, stopped: err.message };
        }
        next = refineSeriesGenres(genres, imdb);
        if (sameList(next, genres)) {
          next = null;
          if (!row) {
            db.prepare('INSERT INTO series_genres (item_id, written, official_rating, custom_rating, checked_at) VALUES (?, 0, NULL, NULL, ?)').run(id, now.toISOString());
            result.unchanged++;
          }
          if (!ratingMoved) continue;
        }
      }

      if (admin === undefined) {
        admin = (await jellyfin.listUsers()).find((u) => u.Policy.IsAdministrator === true && u.Policy.IsDisabled !== true)?.Id ?? null;
        if (!admin) log.warn('series genres: no administrator to read the series as; next pass in an hour');
      }
      if (!admin) return { ...result, stopped: 'no administrator' };
      try {
        const saved = await this.save(id, admin, next ? { from: genres, to: next } : null);
        if (!saved) continue;
        db.prepare(`INSERT INTO series_genres (item_id, written, official_rating, custom_rating, checked_at) VALUES (?, 1, ?, ?, ?)
          ON CONFLICT (item_id) DO UPDATE SET written = 1, official_rating = excluded.official_rating, custom_rating = excluded.custom_rating,
          checked_at = excluded.checked_at`).run(id, saved.official, saved.custom, now.toISOString());
        if (next) {
          result.written++;
          log.info({ series: s.Name, from: genres, to: next }, 'series genres saved');
        } else {
          result.resaved++;
          log.info({ series: s.Name, officialRating: saved.official, customRating: saved.custom }, 'series saved again: its new rating reaches its episodes');
        }
      } catch (err) {
        if (!(err instanceof JellyfinError)) throw err;
        log.warn({ series: s.Name, reason: err.message }, 'series genres: the series could not be saved; next pass in an hour');
      }
    }
    if (result.written || result.resaved) log.info({ ...result }, 'series genres: pass done');
    return result;
  }

  /**
   * Saves a series as it is, with new genres (locked) when given: what Jellyfin answers for it, sent back. Null when
   * it is gone, or its genres changed since the listing (a refresh, an edit): the next pass sees it again.
   */
  private async save(id: string, admin: string, genres: { from: string[]; to: string[] } | null): Promise<{ official: string | null; custom: string | null } | null> {
    const item = await this.ctx.jellyfin.fullItem(id, admin);
    if (!item) return null;
    if (genres) {
      if (!sameList(strings(item.Genres), genres.from)) return null;
      item.Genres = genres.to;
      const locks = strings(item.LockedFields);
      item.LockedFields = locks.includes('Genres') ? locks : [...locks, 'Genres'];
    }
    // Left as they are: sent back, Jellyfin would rebuild them from their names, roles and kinds alone.
    delete item.People;
    await this.ctx.jellyfin.updateItem(id, item);
    return { official: text(item.OfficialRating), custom: text(item.CustomRating) };
  }
}
