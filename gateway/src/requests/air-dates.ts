// Episode air dates read again before each dispatch pass, as JellyCrowd's EpisodeAirDateRefresher
// does (JC/Services/EpisodeAirDateRefresher.cs:39-85): the pending or approved episode requests
// not flagged for deletion, one TMDB list per season (12 h cache, en-US like the reconciler); a
// date TMDB publishes or moves realigns the request (RequestScheduling.RealignOnReleaseDate, lesson 33).

import type { FastifyBaseLogger } from 'fastify';
import { parseEpisodes } from '../catalog/parse.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { RequestRecord } from './model.js';
import { realignOnReleaseDate } from './scope.js';
import type { RequestStore } from './store.js';

export class EpisodeAirDateRefresher {
  constructor(
    private readonly store: RequestStore,
    private readonly tmdb: CachingTmdbClient,
    private readonly log: FastifyBaseLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** RefreshAsync: resolves with how many requests moved. */
  async refresh(): Promise<number> {
    const waiting = this.store.all().filter((r) => (r.status === 'Pending' || r.status === 'Approved') && r.mediaType === 'tv'
      && r.season !== null && r.episode !== null && r.deletionRequestedAt === null);
    const now = this.now();
    const bySeason = new Map<string, RequestRecord[]>();
    for (const r of waiting) {
      const key = `${r.tmdbId}:${r.season}`;
      bySeason.set(key, [...(bySeason.get(key) ?? []), r]);
    }
    let moved = 0;
    for (const group of bySeason.values()) {
      const first = group[0]!;
      let airDates: Map<number, string | null>;
      try {
        airDates = new Map();
        // GetAirDatesAsync (:88-108): TryAdd, the first listing of a number wins.
        for (const e of parseEpisodes(await this.tmdb.seasonEpisodes(first.tmdbId, first.season!, 'en-US'))) {
          if (!airDates.has(e.EpisodeNumber)) airDates.set(e.EpisodeNumber, e.AirDate ?? null);
        }
      } catch {
        continue; // TMDB unreachable: next pass.
      }
      for (const r of group) {
        const airDate = airDates.get(r.episode!) ?? null;
        if (airDate === null) continue;
        const desiredAt = realignOnReleaseDate(r, airDate, now);
        if (desiredAt === null) continue;
        this.store.reschedule(r.id, airDate, desiredAt);
        moved++;
        this.log.info({ requestId: r.id, season: r.season, episode: r.episode, airDate, previous: r.releaseDate ?? 'unknown' }, 'episode request rescheduled on its air date');
      }
    }
    return moved;
  }
}
