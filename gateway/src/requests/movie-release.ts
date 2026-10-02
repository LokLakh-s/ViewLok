// When a requested movie can be found (JellyCrowd 1.7's MovieAvailability and MovieReleaseRefresher).
//
// Until 21/12/2026: its home release, by the rule Radarr applies to the "released" availability every movie was added
// with (its digital or physical release, else its cinema release plus 90 days); 7 of 15 movies were in production when
// they were still scheduled on their cinema date.
//
// Since (asked: « chercher dès la sortie cinéma »; Avengers and Dune, out in cinemas on 15/12, were scheduled on
// 15/03): a movie is searched from its first release anywhere, cinema included, and added to Radarr "in cinemas"
// (servarr/parse.ts). Its quality profile still takes no CAM, TS nor screener, so only a real WEB, Blu-ray or HDTV
// release is taken, whenever one comes out. The home release stays its expected date: the request is "not found" only
// 14 days after it (scope.ts, searchStartedAt), and the app shows it "not out yet" until then (parse.ts, movieState).

import type { FastifyBaseLogger } from 'fastify';
import type { CachingTmdbClient } from '../tmdb.js';
import type { RequestRecord } from './model.js';
import type { RequestStore } from './store.js';

const DAY_MS = 86_400_000;
/** How long after its cinema release Radarr deems a movie out when no home release is listed. */
export const CINEMA_TO_HOME_MS = 90 * DAY_MS;

export interface MovieRelease {
  status: string | null;
  theatrical: number | null;
  digital: number | null;
  physical: number | null;
}

const earliest = (a: number | null, b: number) => (a === null || b < a ? b : a);

/** ParseMovieRelease: the earliest cinema (types 2, 3), digital (4, 6) and physical (5) day in any country. */
export function parseMovieRelease(json: unknown): MovieRelease {
  const root = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
  const release: MovieRelease = { status: typeof root.status === 'string' ? root.status : null, theatrical: null, digital: null, physical: null };
  const countries = (root.release_dates as { results?: unknown } | undefined)?.results;
  if (!Array.isArray(countries)) return release;
  for (const country of countries) {
    const entries = (country as { release_dates?: unknown })?.release_dates;
    if (!Array.isArray(entries)) continue;
    for (const e of entries as { type?: unknown; release_date?: unknown }[]) {
      if (typeof e?.type !== 'number' || typeof e.release_date !== 'string') continue;
      const parsed = Date.parse(e.release_date);
      if (Number.isNaN(parsed)) continue;
      const day = parsed - (parsed % DAY_MS); // the day is what counts: TMDB stamps releases at midnight UTC anyway
      if (e.type === 2 || e.type === 3) release.theatrical = earliest(release.theatrical, day);
      else if (e.type === 4 || e.type === 6) release.digital = earliest(release.digital, day);
      else if (e.type === 5) release.physical = earliest(release.physical, day);
    }
  }
  return release;
}

/** HomeRelease: the earliest digital or physical release, else the cinema release plus 90 days, else unknown. */
export function homeRelease(r: MovieRelease): number | null {
  if (r.digital !== null && r.physical !== null) return Math.min(r.digital, r.physical);
  return r.digital ?? r.physical ?? (r.theatrical !== null ? r.theatrical + CINEMA_TO_HOME_MS : null);
}

/** SearchFrom (21/12/2026): its first release anywhere, cinema, digital or physical; null: no date at all. */
export function searchFrom(r: MovieRelease): number | null {
  const days = [r.theatrical, r.digital, r.physical].filter((d): d is number => d !== null);
  return days.length > 0 ? Math.min(...days) : null;
}

/** IsUnannounced: not released and no date at all yet (announced, in production…): it cannot be found until it has one. */
export const isUnannounced = (r: MovieRelease) => searchFrom(r) === null && !!r.status && r.status.toLowerCase() !== 'released';

/**
 * Reschedule: the request's new time from its first release (searchFrom) - that date while ahead; otherwise now at the
 * latest (a date moved earlier makes it due at once, one already passed leaves it as it is). Null when unknown or
 * unchanged.
 */
export function rescheduleOnRelease(r: Pick<RequestRecord, 'desiredAt'>, release: MovieRelease, now: Date): Date | null {
  const home = searchFrom(release);
  if (home === null) return null;
  let target: number;
  if (home > now.getTime()) target = home;
  else if (r.desiredAt !== null && Date.parse(r.desiredAt) <= now.getTime()) return null;
  else target = now.getTime();
  return r.desiredAt !== null && Date.parse(r.desiredAt) === target ? null : new Date(target);
}

/** MovieReleaseRefresher: before each dispatch pass, the movies still waiting follow their releases as TMDB moves them. */
export class MovieReleaseRefresher {
  constructor(
    private readonly store: RequestStore,
    private readonly tmdb: CachingTmdbClient,
    private readonly log: FastifyBaseLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Resolves with how many requests moved. */
  async refresh(): Promise<number> {
    const waiting = this.store.all().filter((r) => (r.status === 'Pending' || r.status === 'Approved') && r.mediaType === 'movie' && r.deletionRequestedAt === null);
    const byMovie = new Map<number, RequestRecord[]>();
    for (const r of waiting) byMovie.set(r.tmdbId, [...(byMovie.get(r.tmdbId) ?? []), r]);
    const now = this.now();
    let moved = 0;
    for (const [tmdbId, group] of byMovie) {
      let release: MovieRelease;
      try {
        release = parseMovieRelease(await this.tmdb.movieRelease(tmdbId));
      } catch {
        continue; // TMDB unreachable: next pass
      }
      const unannounced = isUnannounced(release);
      const homeAt = homeRelease(release);
      const home = homeAt === null ? null : new Date(homeAt).toISOString();
      for (const r of group) {
        const desiredAt = rescheduleOnRelease(r, release, now);
        if (desiredAt === null && unannounced === r.awaitingReleaseDate && home === r.homeReleaseAt) continue;
        this.store.scheduleRelease(r.id, desiredAt, unannounced, homeAt === null ? null : new Date(homeAt));
        moved++;
        this.log.info({
          requestId: r.id, title: r.title, from: unannounced ? 'unannounced' : (desiredAt ?? (r.desiredAt ? new Date(r.desiredAt) : null))?.toISOString(), home,
        }, 'movie request follows its releases');
      }
    }
    return moved;
  }
}
