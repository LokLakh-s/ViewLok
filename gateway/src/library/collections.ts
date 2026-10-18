// « Collections » (the administrator's switch, 21/10/2026, off by default: CollectionsEnabled): on, Jellyfin gathers a
// saga's films in a collection by itself after a scan (its film libraries' "Automatically add to collection"); off, it
// does not. Kept in step when the settings are saved, and at start (a setting changed while the gateway was down).

import type { FastifyBaseLogger } from 'fastify';
import type { JellyfinClient } from '../jellyfin.js';
import type { SettingsStore } from '../settings.js';

export function autoCollections(o: { jellyfin: JellyfinClient; settings: SettingsStore; log: FastifyBaseLogger }): () => Promise<void> {
  return async () => {
    const on = o.settings.get('CollectionsEnabled') === true;
    try {
      const changed = await o.jellyfin.setAutoCollections(on);
      if (changed.length) o.log.info({ on, libraries: changed }, 'collections: Jellyfin\'s automatic collections switched');
    } catch (err) {
      o.log.warn({ err: (err as Error).message }, 'collections: Jellyfin\'s automatic collections could not be switched');
    }
  };
}
