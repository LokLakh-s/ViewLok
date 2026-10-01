// Where each season of a series stands for this member (asked 07/10/2026: « une vue claire sur ce qui est dispo et
// ce qu'il faut demander »): in the library entirely, in part, asked for already, not out yet, or to request. From
// ViewLok's server: TMDB's seasons with the episodes out so far and those in the library as the member sees them
// (GET Catalog/Seasons: AiredEpisodes, PresentEpisodes); the member's own requests say what is asked for.
// Pure, tested in test/jellycrowd.test.ts.

import { isActive, titleStatus, type StatusLabel } from './status';
import type { RequestRecord, Season } from './types';

export type SeasonState = 'available' | 'partial' | 'requested' | 'upcoming' | 'missing';

export interface SeasonLine {
  season: Season;
  state: SeasonState;
  /** Episodes in the library. */
  present: number;
  /** Episodes out so far (all of them once the season has aired); null when unknown. */
  out: number | null;
  /** TMDB's count of the season's episodes, out or announced; null when unknown. */
  total: number | null;
  /** This member's live request covering the season (the whole series, the season, or some of its episodes). */
  request: StatusLabel | null;
}

const count = (n: number | null | undefined) => (typeof n === 'number' && n >= 0 ? n : null);

/** The member's live requests of this series that cover a season. */
function requestsOf(mine: readonly RequestRecord[], tmdbId: number, season: number): RequestRecord[] {
  return mine.filter((r) => r.MediaType === 'tv' && r.TmdbId === tmdbId && isActive(r) && (r.Season == null || r.Season === season));
}

/**
 * One line per season (the specials left out, as the request dialog does). In the library entirely wins; then the
 * member's request (in progress: approved, pending, held); then not out yet; then in part; else to request.
 */
export function seasonLines(seasons: readonly Season[], mine: readonly RequestRecord[], tmdbId: number, today: string): SeasonLine[] {
  return seasons.filter((s) => s.SeasonNumber !== 0).map((season) => {
    const present = count(season.PresentEpisodes) ?? 0;
    const total = count(season.EpisodeCount);
    const aired = count(season.AiredEpisodes);
    // Without the server's count of episodes out: a season dated later is not out; else TMDB's count.
    const out = aired ?? (season.AirDate && season.AirDate > today ? 0 : total);
    const status = titleStatus(requestsOf(mine, tmdbId, season.SeasonNumber));
    const request = status && status !== 'denied' && status !== 'available' ? status : null;
    // Every episode out is there (a season still airing included).
    const complete = present > 0 && present >= (out ?? 0);
    const state: SeasonState = complete ? 'available'
      : request ? 'requested'
        : out === 0 ? 'upcoming'
          : present > 0 ? 'partial'
            : 'missing';
    return { season, state, present, out, total, request };
  });
}

/** What a member can still ask for: not complete, not asked for already. */
export const isRequestable = (line: SeasonLine) => line.state === 'partial' || line.state === 'missing' || line.state === 'upcoming';

/** How many seasons stand each way. */
export function seasonTally(lines: readonly SeasonLine[]): Record<SeasonState, number> {
  const tally: Record<SeasonState, number> = { available: 0, partial: 0, requested: 0, upcoming: 0, missing: 0 };
  for (const l of lines) tally[l.state]++;
  return tally;
}
