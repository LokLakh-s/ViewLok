// TMDB and TVDB, which Sonarr follows, do not always split a show the same way: TMDB lists "Monster: The Lizzie Borden
// Story" as a show of its own with one season, TVDB as season 4 of "Monster" (JellyCrowd 1.7-1.8's SeasonAlignment).
// Before Sonarr monitors anything, the seasons are compared by their episodes' air dates: aligned, mapped onto another
// series' season (series-mapping.ts), or refused rather than download the wrong season.

const DAY_MS = 86_400_000;
/** How far apart two first air dates may be and still be the same start (time zones, a pilot listed apart). */
export const START_TOLERANCE_MS = 31 * DAY_MS;
/**
 * How much later TVDB may start the show than TMDB (21/12/2026): one lists where it aired first, the other where it aired
 * at home. « Nourrices » aired in Belgium on 01/12/2026, on France 2 (TVDB's « Swapped ») from 06/01/2027.
 */
export const LATER_START_TOLERANCE_MS = 365 * DAY_MS;

export interface AiredEpisode {
  number: number;
  /** The UTC day (midnight), in ms. */
  day: number;
}

export type AiredSeasons = Map<number, AiredEpisode[]>;

/** A date (yyyy-MM-dd, or a full timestamp) to its UTC day; null when unreadable. */
export function parseDay(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const t = Date.parse(value.length === 10 ? `${value}T00:00:00Z` : value);
  return Number.isNaN(t) ? null : t - (((t % DAY_MS) + DAY_MS) % DAY_MS);
}

/**
 * StartTogether: a TVDB series that started long before the TMDB show is not that show: TMDB's season 1 is a later season
 * there. One that started later may be the same show first aired elsewhere (LATER_START_TOLERANCE_MS), up to a year;
 * not past that. An unknown date proves nothing.
 */
export function startTogether(tmdbFirstAirDate: unknown, tvdbFirstAired: unknown): boolean {
  const a = parseDay(tmdbFirstAirDate);
  const b = parseDay(tvdbFirstAired);
  return a === null || b === null || (a - b <= START_TOLERANCE_MS && b - a <= LATER_START_TOLERANCE_MS);
}

/** Sonarr's episode list per season: each dated episode's number and day (specials included). */
export function parseSonarrEpisodes(episodes: unknown): AiredSeasons {
  const seasons: AiredSeasons = new Map();
  if (!Array.isArray(episodes)) return seasons;
  for (const e of episodes as Record<string, unknown>[]) {
    const season = typeof e?.seasonNumber === 'number' ? e.seasonNumber : null;
    const number = typeof e?.episodeNumber === 'number' ? e.episodeNumber : null;
    const day = parseDay(e?.airDate);
    if (season === null || number === null || day === null) continue;
    seasons.set(season, [...(seasons.get(season) ?? []), { number, day }]);
  }
  return seasons;
}

// Two seasons are the same episodes when at least half of the shorter list airs on the same days (a day apart is the
// same airing, seen from another time zone).
function overlap(a: readonly number[], b: readonly number[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const matched = a.filter((day) => b.some((other) => Math.abs(day - other) <= DAY_MS)).length;
  return matched > 0 && matched * 2 >= Math.min(a.length, b.length);
}

const days = (episodes: readonly AiredEpisode[]) => episodes.map((e) => e.day);

/**
 * The same episodes aired elsewhere first (another country, another channel; 21/12/2026): as many, at least two, each
 * moved by the same number of days (a day either way). « Nourrices »: six episodes two by two, 36 days apart.
 */
export function shiftedTogether(a: readonly number[], b: readonly number[]): boolean {
  if (a.length < 2 || a.length !== b.length) return false;
  const x = [...a].sort((p, q) => p - q);
  const y = [...b].sort((p, q) => p - q);
  const shift = y[0]! - x[0]!;
  return x.every((d, k) => Math.abs(y[k]! - d - shift) <= DAY_MS);
}

/** A season's first episode within START_TOLERANCE_MS on both sides (`sonarr`: that season's episodes there). */
export function seasonStartsNear(tmdbDays: readonly number[], sonarr: readonly AiredEpisode[] | undefined): boolean {
  if (tmdbDays.length === 0 || !sonarr || sonarr.length === 0) return false;
  return Math.abs(Math.min(...tmdbDays) - Math.min(...sonarr.map((e) => e.day))) <= START_TOLERANCE_MS;
}

/**
 * The same show on both sides by its shape (21/12/2026): the same seasons (specials aside), each with as many episodes.
 * « Au nom du maintien de l'ordre »: one season of two episodes on both, aired on other days by ARTE. Only with the
 * season starting within a month on both sides (seasonStartsNear): a shape alone is too common.
 */
export function sameShape(tmdb: ReadonlyMap<number, number>, sonarr: ReadonlyMap<number, number>): boolean {
  const real = (m: ReadonlyMap<number, number>) => [...m].filter(([season, count]) => season > 0 && count > 0).sort(([a], [b]) => a - b);
  const [a, b] = [real(tmdb), real(sonarr)];
  return a.length > 0 && a.length === b.length && a.every(([season, count], k) => b[k]![0] === season && b[k]![1] === count);
}

export type Verdict = 'aligned' | 'unknown' | 'mismatch';

/**
 * Check: one TMDB season against Sonarr's seasons. Aligned when the season of the same number airs on the same days, or
 * on days all moved alike (shiftedTogether) while no other season airs them;
 * a mismatch (with the Sonarr season holding those episodes, if one does) when another does, or when that number
 * airs on other days; unknown when nothing is dated, or Sonarr does not list that season yet.
 */
export function checkSeason(tmdbSeason: number, tmdbDays: readonly number[], sonarr: AiredSeasons): { verdict: Verdict; elsewhere: number | null } {
  if (tmdbDays.length === 0) return { verdict: 'unknown', elsewhere: null };
  const same = sonarr.get(tmdbSeason);
  if (same && overlap(tmdbDays, days(same))) return { verdict: 'aligned', elsewhere: null };
  for (const [season, episodes] of sonarr) {
    if (season > 0 && season !== tmdbSeason && overlap(tmdbDays, days(episodes))) return { verdict: 'mismatch', elsewhere: season };
  }
  if (same && shiftedTogether(tmdbDays, days(same))) return { verdict: 'aligned', elsewhere: null };
  return { verdict: same && same.length > 0 ? 'mismatch' : 'unknown', elsewhere: null };
}

// Each TMDB episode Sonarr lists under the same number airs the same day (a day apart is the same airing).
function episodesAgree(tmdb: readonly AiredEpisode[], sonarr: readonly AiredEpisode[]): boolean {
  return tmdb.every((e) => {
    const listed = sonarr.find((x) => x.number === e.number);
    return !listed || Math.abs(listed.day - e.day) <= DAY_MS;
  });
}

/**
 * MapSeasons: which Sonarr season holds each TMDB season - the one of the same number when it airs on the same days,
 * else the only other one that does. Every TMDB season must be dated and found, no two in the same Sonarr season, and
 * each TMDB episode Sonarr lists must air the same day under the same number (episode numbers are kept). Null when
 * they cannot be matched safely.
 */
export function mapSeasons(tmdb: AiredSeasons, sonarr: AiredSeasons): Map<number, number> | null {
  const map = new Map<number, number>();
  for (const [season, episodes] of tmdb) {
    if (episodes.length === 0) return null;
    const tmdbDays = days(episodes);
    let target: number;
    const same = sonarr.get(season);
    if (same && overlap(tmdbDays, days(same))) target = season;
    else {
      const others = [...sonarr.entries()].filter(([s, e]) => s > 0 && s !== season && overlap(tmdbDays, days(e))).map(([s]) => s);
      if (others.length !== 1) return null;
      target = others[0]!;
    }
    if (!episodesAgree(episodes, sonarr.get(target)!)) return null;
    map.set(season, target);
  }
  return map.size > 0 && new Set(map.values()).size === map.size ? map : null;
}

/** Holds: each mapped TMDB season still airs on the same days as its Sonarr season (one TMDB has not dated proves nothing). */
export function holds(pairs: readonly { tmdbSeason: number; sonarrSeason: number }[], tmdb: AiredSeasons, sonarr: AiredSeasons): boolean {
  return pairs.every(({ tmdbSeason, sonarrSeason }) => {
    const episodes = tmdb.get(tmdbSeason);
    if (!episodes || episodes.length === 0) return true;
    const listed = sonarr.get(sonarrSeason);
    return !!listed && overlap(days(episodes), days(listed));
  });
}

/**
 * WithinRun: whether a TVDB series not in Sonarr yet could hold the requested episodes - they air within its run (first
 * to last air date, give or take a month). A cheap test before adding it to Sonarr just to compare its episodes.
 */
export function withinRun(tmdb: AiredSeasons, tvdbFirstAired: unknown, tvdbLastAired: unknown): boolean {
  const all = [...tmdb.values()].flat().map((e) => e.day);
  const first = parseDay(tvdbFirstAired);
  if (all.length === 0 || first === null) return false;
  const last = parseDay(tvdbLastAired);
  return Math.min(...all) >= first - START_TOLERANCE_MS && (last === null || Math.max(...all) <= last + START_TOLERANCE_MS);
}
