// The pure rules of what a request covers, reserves and when it is due, ported from JellyCrowd
// 1.6.0.0 (JC/Services/…, line references below). No I/O here: everything is tested on its own.

import { parseReleaseDate } from '../catalog/service.js';
import type { Episode, Season } from '../catalog/parse.js';
import type { RequestRecord, Scope } from './model.js';

/** A (season, episode) pair (JC/Models/EpisodeKey.cs). */
export interface EpisodeKey {
  season: number;
  episode: number;
}

export const episodeKey = (k: EpisodeKey) => `${k.season}:${k.episode}`;

// ---- scopes (RequestScope.cs, MediaScope.cs)

/**
 * RequestScope.Contains (RequestScope.cs:59-79): a whole series covers every season and episode
 * of it, a whole season each of its episodes; containment is reflexive.
 */
export function contains(a: Scope, b: Scope): boolean {
  if (a.tmdbId !== b.tmdbId || a.mediaType !== b.mediaType) return false;
  if (a.season === null) return true;
  if (a.season !== b.season) return false;
  return a.episode === null || a.episode === b.episode;
}

/** MediaScope.Overlaps (MediaScope.cs:20-36): the two scopes share at least one episode. */
export function overlaps(seasonA: number | null, episodeA: number | null, seasonB: number | null, episodeB: number | null): boolean {
  if (seasonA === null || seasonB === null) return true;
  if (seasonA !== seasonB) return false;
  return episodeA === null || episodeB === null || episodeA === episodeB;
}

/**
 * RequestScope.StillWantedByOthers (RequestScope.cs:39-51): the scopes of the title's other
 * requests that are neither denied nor flagged for deletion (pending ones included).
 */
export function stillWantedByOthers(all: readonly RequestRecord[], request: RequestRecord): Scope[] {
  return all
    .filter((r) => r.id !== request.id && r.tmdbId === request.tmdbId && r.mediaType === request.mediaType
      && r.status !== 'Denied' && r.deletionRequestedAt === null)
    .map((r) => ({ mediaType: r.mediaType, tmdbId: r.tmdbId, season: r.season, episode: r.episode }));
}

/**
 * Whether a child wants the title (ViewLok's own, decided 02/10): an active request of a child account, this
 * one or another; the title then belongs in the Enfants folder (servarr/download-client.ts).
 */
export function wantedByChild(all: readonly RequestRecord[], request: RequestRecord, isChild: (userId: string) => boolean): boolean {
  return all.some((r) => r.tmdbId === request.tmdbId && r.mediaType === request.mediaType
    && r.status !== 'Denied' && r.deletionRequestedAt === null && isChild(r.userId));
}

/**
 * QuotaClaims.Deduplicate (QuotaClaims.cs:20-56): a claim strictly covered by a broader one is
 * left out, and the same scope is counted once, so every byte is billed once (lesson 23).
 */
export function deduplicate<T extends Scope>(claims: readonly T[]): T[] {
  const kept: T[] = [];
  const seen = new Set<string>();
  claims.forEach((c, i) => {
    const covered = claims.some((d, j) => i !== j && contains(d, c) && !contains(c, d));
    const key = `${c.mediaType}|${c.tmdbId}|${c.season}|${c.episode}`;
    if (!covered && !seen.has(key)) {
      seen.add(key);
      kept.push(c);
    }
  });
  return kept;
}

// ---- coverage and footprint (RequestCoverage.cs, RequestFootprint.cs)

export interface CoverageDecision {
  alreadyCovered: boolean;
  episodesToReserve: number;
}

/**
 * RequestCoverage.Evaluate (RequestCoverage.cs:25-53), episode by episode (lesson 21): covered
 * when every wanted episode is on its way (in flight) or owned and on disk; reserves only the
 * episodes neither on disk nor on their way.
 */
export function evaluateCoverage(wanted: readonly EpisodeKey[], present: readonly EpisodeKey[], inFlight: readonly EpisodeKey[], owned: readonly EpisodeKey[]): CoverageDecision {
  const onDisk = new Set(present.map(episodeKey));
  const coming = new Set(inFlight.map(episodeKey));
  const mine = new Set(owned.map(episodeKey));
  let alreadyCovered = wanted.length > 0;
  let toReserve = 0;
  for (const k of wanted) {
    const key = episodeKey(k);
    const flying = coming.has(key);
    if (!flying && !(mine.has(key) && onDisk.has(key))) alreadyCovered = false;
    if (!flying && !onDisk.has(key)) toReserve++;
  }
  return { alreadyCovered, episodesToReserve: toReserve };
}

/**
 * RequestFootprint.EpisodesCovered (RequestFootprint.cs:26-56): one for a movie or an episode;
 * a season's or a whole series' (specials left out) episode count, one when unknown. The
 * reservation counts every episode of the scope (lesson 20).
 */
export function episodesCovered(mediaType: string, season: number | null, episode: number | null, seasons: readonly Season[] | null): number {
  if (mediaType !== 'tv' || episode !== null) return 1;
  if (!seasons || seasons.length === 0) return 1;
  let total = 0;
  for (const s of seasons) {
    if (season !== null) {
      if (s.SeasonNumber === season) total += s.EpisodeCount ?? 0;
    } else if (s.SeasonNumber > 0) {
      total += s.EpisodeCount ?? 0;
    }
  }
  return total > 0 ? total : 1;
}

// ---- dates (RequestScheduling.cs)

export { parseReleaseDate };

/**
 * RequestScheduling.ResolveDesiredAt (:21-31): the later of the wanted time (or now) and the
 * release when it is still to come.
 */
export function resolveDesiredAt(releaseDate: string | null, requestedDesired: string | null, now: Date): Date {
  const base = requestedDesired !== null ? new Date(requestedDesired) : now;
  const release = parseReleaseDate(releaseDate);
  if (release && release.getTime() > now.getTime() && release.getTime() > base.getTime()) return release;
  return base;
}

/**
 * RequestScheduling.RealignOnReleaseDate (:55-70): a newly learned air date moves a request; a
 * future one becomes its time, a past one leaves an already-due request as it is, else now.
 * Null when nothing changes (no date, or the same as recorded).
 */
export function realignOnReleaseDate(request: Pick<RequestRecord, 'releaseDate' | 'desiredAt'>, releaseDate: string | null, now: Date): Date | null {
  const release = parseReleaseDate(releaseDate);
  const recorded = parseReleaseDate(request.releaseDate);
  if (!release || (recorded !== null && release.getTime() === recorded.getTime())) return null;
  if (release.getTime() > now.getTime()) return release;
  if (request.desiredAt !== null && Date.parse(request.desiredAt) <= now.getTime()) return new Date(request.desiredAt);
  return now;
}

// ---- dispatch eligibility (DownloadEligibility.cs)

/** IsDue (:19-26): approved, not sent yet, its time come. */
export function isDue(r: RequestRecord, now: Date): boolean {
  return r.status === 'Approved' && r.dispatchedAt === null && (r.desiredAt === null || Date.parse(r.desiredAt) <= now.getTime());
}

/** IsAwaitingRelease (:34-38): its time still ahead, or a movie with no release date at all yet (JellyCrowd 1.7). */
export const isAwaitingRelease = (r: RequestRecord, now: Date) => r.awaitingReleaseDate || (r.desiredAt !== null && Date.parse(r.desiredAt) > now.getTime());

/** « Relancer la recherche »: an approved request whose title is out (ViewLok's own, 02/11/2026: dispatcher.retry). */
export const isRetriable = (r: RequestRecord, now: Date) => r.status === 'Approved' && !isAwaitingRelease(r, now);

/**
 * IsDispatchRetryDue (JellyCrowd 1.7): a request whose dispatch keeps failing is retried at a growing interval - at
 * every pass the first hour, hourly until a day, then every 6 hours - instead of every 5 minutes for ever.
 */
export function isDispatchRetryDue(r: RequestRecord, now: Date): boolean {
  if (!r.dispatchError || r.dispatchAttemptedAt === null) return true;
  const last = Date.parse(r.dispatchAttemptedAt);
  const failingFor = now.getTime() - Date.parse(r.dispatchFailingSince ?? r.dispatchAttemptedAt);
  const wait = failingFor < 3600_000 ? 0 : failingFor < 86_400_000 ? 3600_000 : 6 * 3600_000;
  return now.getTime() - last >= wait;
}

/**
 * SearchStartedAt (:48-53): the later of the sending (or the creation) and the wanted time; for a movie, of its expected
 * release at home too (21/12/2026: searched from its cinema release, a movie is not "not found" while it is in cinemas).
 */
export function searchStartedAt(r: RequestRecord): number {
  const start = Date.parse(r.dispatchedAt ?? r.requestedAt);
  const later = [r.desiredAt, r.homeReleaseAt].flatMap((x) => (x === null ? [] : [Date.parse(x)])).filter((t) => !Number.isNaN(t));
  return Math.max(start, ...later);
}

/**
 * IsNotFoundPremature (:65-75): a "not found" stamped before the search window ran out, while
 * the window still runs (lesson 34).
 */
export function isNotFoundPremature(r: RequestRecord, now: Date, windowMs: number): boolean {
  if (r.notFoundNotifiedAt === null) return false;
  const start = searchStartedAt(r);
  return Date.parse(r.notFoundNotifiedAt) - start < windowMs && now.getTime() - start <= windowMs;
}

// ---- seasons (SeasonCompletion.cs)

const utcDay = (t: number) => Math.floor(t / 86_400_000);

/**
 * SeasonCompletion.AiredEpisodes (:31-46): the episodes of the scope whose TMDB air date
 * (yyyy-MM-dd exactly) is today or earlier, UTC; specials left out of a whole series.
 */
export function airedEpisodes(episodes: readonly Episode[], now: Date, season: number | null): EpisodeKey[] {
  const out = new Map<string, EpisodeKey>();
  for (const e of episodes) {
    const inScope = season !== null ? e.SeasonNumber === season : e.SeasonNumber > 0;
    const date = e.AirDate && /^\d{4}-\d{2}-\d{2}$/.test(e.AirDate) ? Date.parse(`${e.AirDate}T00:00:00Z`) : NaN;
    if (inScope && !Number.isNaN(date) && utcDay(date) <= utcDay(now.getTime())) {
      const k = { season: e.SeasonNumber, episode: e.EpisodeNumber };
      out.set(episodeKey(k), k);
    }
  }
  return [...out.values()];
}

/**
 * SeasonCompletion.ShouldPromote (:54-87): a season or series is delivered when every aired
 * episode is there, or when some are and none arrived for the grace period (lesson 31).
 */
export function shouldPromote(present: readonly EpisodeKey[], aired: readonly EpisodeKey[] | null, progressAt: string | null, now: Date, graceMs: number): boolean {
  if (present.length === 0) return false;
  if (aired && aired.length > 0) {
    const onDisk = new Set(present.map(episodeKey));
    if (aired.every((k) => onDisk.has(episodeKey(k)))) return true;
  }
  return progressAt !== null && now.getTime() - Date.parse(progressAt) >= graceMs;
}

// ---- the reservation (QuotaService.cs)

/**
 * IsReserving (QuotaService.cs:223-227): in flight, not held for quota (lesson 17), due (lesson
 * 18), and not "not found with nothing arrived".
 */
export function isReserving(r: RequestRecord, now: Date): boolean {
  return (r.status === 'Pending' || r.status === 'Approved')
    && !r.heldForQuota
    && (r.desiredAt === null || Date.parse(r.desiredAt) <= now.getTime())
    && !(r.notFoundNotifiedAt !== null && r.presentEpisodes === 0);
}
