// The sagas of films in the library, for the app (asked 22/10/2026: « La Révolution française » showed in Séries, « ce
// sont bien deux films » ; decided with the administrator: in ViewLok only, Jellyfin and Sonarr keep a series). A series
// of the library is a saga when it has MAX_PARTS episodes or fewer and TMDB has its twin film (sagas.ts) of
// TWIN_MIN_RUNTIME minutes or more, PART_MIN_RUNTIME a part (cutInParts): the film cut in parts for television; not
// « YAGA », eight half-hour episodes (12/11/2026). The app (lib/sagas.ts) shows each part present
// as a film, numbered as TMDB orders them, in the library where the films go (the one at Radarr's root folder), and
// leaves the series out of the series.
//
// Each series is checked once a day (TMDB's answers are cached besides); a check TMDB could not answer is tried again
// RETRY_MS later. A call waits for the checks still to do: the first after a restart takes a few seconds.

import type { FastifyBaseLogger } from 'fastify';
import { JellyfinError, normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import type { SettingsStore } from '../settings.js';
import type { CatalogService } from './service.js';

export interface SagaPart {
  ItemId: string;
  /** Its place in the saga, from 1. */
  Number: number;
  SeasonNumber: number;
  EpisodeNumber: number;
}

export interface LibrarySaga {
  /** The series' item. */
  SeriesId: string;
  TmdbId: number;
  /** The twin film's TMDB id. */
  FilmTmdbId: number;
  /** The parts in the library, in order. */
  Parts: SagaPart[];
}

export interface LibrarySagas {
  /** The library the films go to (its folder is Radarr's root folder); null when none is. */
  FilmsLibraryId: string | null;
  Sagas: LibrarySaga[];
}

export const CHECK_MS = 24 * 3600_000;
export const RETRY_MS = 10 * 60_000;
const LIBRARIES_MS = 10 * 60_000;
/** Series checked at once. */
const PARALLEL = 4;

type Check = { at: number; saga: Awaited<ReturnType<CatalogService['sagaOf']>> };

/** A folder's last names, compared from the end: "/data/media/mov" (Radarr's) is "/media/mov" (Jellyfin's). */
export function sameFolder(a: string, b: string): boolean {
  const parts = (p: string) => p.split(/[\\/]+/).filter(Boolean);
  const x = parts(a);
  const y = parts(b);
  const n = Math.min(x.length, y.length);
  if (n === 0) return false;
  for (let i = 1; i <= n; i++) if (x[x.length - i] !== y[y.length - i]) return false;
  return true;
}

export class SagaRegistry {
  private readonly checks = new Map<number, Check>();
  private running: Promise<void> | null = null;
  private films: { at: number; id: string | null } | null = null;

  constructor(private readonly d: {
    catalog: Pick<CatalogService, 'sagaOf'>;
    index: LibraryIndex;
    jellyfin: Pick<JellyfinClient, 'libraries'>;
    settings: Pick<SettingsStore, 'get'>;
    log: FastifyBaseLogger;
    now: () => number;
  }) {}

  async list(): Promise<LibrarySagas> {
    await this.refresh();
    const sagas: LibrarySaga[] = [];
    for (const tmdbId of this.d.index.listSeriesTmdbIds()) {
      const saga = this.checks.get(tmdbId)?.saga;
      const seriesId = saga ? this.d.index.findItemId('tv', tmdbId) : null;
      if (!saga || !seriesId) continue;
      const parts = saga.parts.flatMap((p, i) => {
        const itemId = this.d.index.findEpisodeItemId(tmdbId, p.season, p.episode);
        return itemId ? [{ ItemId: itemId, Number: i + 1, SeasonNumber: p.season, EpisodeNumber: p.episode }] : [];
      });
      if (parts.length) sagas.push({ SeriesId: seriesId, TmdbId: tmdbId, FilmTmdbId: saga.film, Parts: parts });
    }
    return { FilmsLibraryId: await this.filmsLibrary(), Sagas: sagas };
  }

  /** The series not checked lately, checked (one run at a time). */
  private refresh(): Promise<void> {
    this.running ??= this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run(): Promise<void> {
    const now = this.d.now();
    const due = this.d.index.listSeriesTmdbIds().filter((id) => {
      const c = this.checks.get(id);
      return !c || now - c.at >= CHECK_MS;
    });
    for (let i = 0; i < due.length; i += PARALLEL) {
      await Promise.all(due.slice(i, i + PARALLEL).map(async (id) => {
        try {
          this.checks.set(id, { at: now, saga: await this.d.catalog.sagaOf(id) });
        } catch (err) {
          // Known again RETRY_MS from now; what was known stays meanwhile.
          this.checks.set(id, { at: now - CHECK_MS + RETRY_MS, saga: this.checks.get(id)?.saga ?? null });
          this.d.log.warn({ tmdbId: id, reason: err instanceof Error ? err.message : String(err) }, 'sagas: a series could not be checked');
        }
      }));
    }
  }

  /** The library at Radarr's root folder, kept a while; null when there is none, or Jellyfin cannot say. */
  private async filmsLibrary(): Promise<string | null> {
    const now = this.d.now();
    if (this.films && now - this.films.at < LIBRARIES_MS) return this.films.id;
    const root = String(this.d.settings.get('RadarrRootFolderPath') ?? '').trim();
    let id: string | null = null;
    if (root) {
      try {
        const found = (await this.d.jellyfin.libraries()).find((l) => (l.locations ?? []).some((loc) => sameFolder(loc, root)));
        id = found ? normalizeId(found.id) ?? found.id : null;
      } catch (err) {
        if (!(err instanceof JellyfinError)) throw err;
        this.d.log.warn({ reason: err.message }, 'sagas: the libraries could not be read');
        return null;
      }
    }
    this.films = { at: now, id };
    return id;
  }
}
