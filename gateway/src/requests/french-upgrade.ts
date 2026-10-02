// « Priorité au MULTI VFF » (26/10/2026): Radarr and Sonarr wait 48 h before taking a release without French (their
// delay profile, which a French one skips), then take the original version alone rather than nothing. This task looks
// again each day, for 30 days after a request became available, for the French those files lack: a MULTi or VFF
// release found since replaces them (Wynonna Earp's only MULTi season pack had no seeders the day it was asked for).
// Since 25/12/2026 (« toujours la VO et la VF »), the original language those files lack too: a « MULTi » may hold French
// and English alone (servarr/original-language.ts).

import type { FastifyBaseLogger } from 'fastify';
import { titleKey, type KeyedLock } from './locks.js';
import { scopeOf, type Scope } from './model.js';
import type { RequestStore } from './store.js';

export const FRENCH_SEARCH_DAYS = 30;

export interface FrenchSearcher {
  searchLacking(r: Scope): Promise<number>;
}

export class FrenchUpgrade {
  constructor(private readonly o: {
    store: RequestStore; client: FrenchSearcher; titles: KeyedLock; log: FastifyBaseLogger; now: () => Date;
  }) {}

  /** One pass: each scope once, however many members own it. Answers how many files were searched for. */
  async run(): Promise<number> {
    const since = this.o.now().getTime() - FRENCH_SEARCH_DAYS * 86_400_000;
    const scopes = new Map<string, Scope>();
    for (const r of this.o.store.all()) {
      if (r.status !== 'Available' || r.deletionRequestedAt !== null || r.availableAt === null || Date.parse(r.availableAt) < since) continue;
      scopes.set(`${r.mediaType}:${r.tmdbId}:${r.season ?? ''}:${r.episode ?? ''}`, scopeOf(r));
    }
    let searched = 0;
    for (const scope of scopes.values()) {
      try {
        searched += await this.o.titles.run(titleKey(scope.mediaType, scope.tmdbId), () => this.o.client.searchLacking(scope));
      } catch (err) {
        this.o.log.debug({ tmdbId: scope.tmdbId, err: (err as Error).message }, 'french upgrade: not searched');
      }
    }
    if (searched > 0) this.o.log.info({ searched }, 'french upgrade: files without French or their original language searched again');
    return searched;
  }
}
