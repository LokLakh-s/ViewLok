// Which library (Jellyfin's virtual folder: Films, Séries, Documentaires…) each movie and series is in, for the
// administrators' "Médias" filter (asked 20/10/2026). The library index does not keep it: Jellyfin is asked, one call
// per library and the ids only, and the answer kept a minute (the screen reads the list again after each change).
// A library Jellyfin cannot list is left out; nothing at all when the libraries cannot be read.

import type { FastifyBaseLogger } from 'fastify';
import { JellyfinError, normalizeId, type JellyfinClient } from '../jellyfin.js';

export interface LibraryRef {
  id: string;
  name: string;
}

const KEEP_MS = 60_000;

export class LibraryMembership {
  private cached: { at: number; map: Map<string, LibraryRef> } | null = null;

  constructor(private readonly jellyfin: Pick<JellyfinClient, 'libraries' | 'allItems'>, private readonly now: () => number, private readonly log: FastifyBaseLogger) {}

  /** Movie and series item ids (normalized) → their library. */
  async map(): Promise<Map<string, LibraryRef>> {
    if (this.cached && this.now() - this.cached.at < KEEP_MS) return this.cached.map;
    const map = new Map<string, LibraryRef>();
    let libraries: { id: string; name: string }[];
    try {
      libraries = await this.jellyfin.libraries();
    } catch (err) {
      if (!(err instanceof JellyfinError)) throw err;
      this.log.warn({ reason: err.message }, 'media libraries: the libraries could not be read');
      return map;
    }
    for (const lib of libraries) {
      try {
        const items = await this.jellyfin.allItems(new URLSearchParams({
          parentId: lib.id, recursive: 'true', includeItemTypes: 'Movie,Series', enableImages: 'false', enableUserData: 'false',
        }));
        for (const item of items) {
          const id = normalizeId(String(item.Id ?? ''));
          if (id && !map.has(id)) map.set(id, { id: normalizeId(lib.id) ?? lib.id, name: lib.name });
        }
      } catch (err) {
        if (!(err instanceof JellyfinError)) throw err;
        this.log.warn({ library: lib.name, reason: err.message }, 'media libraries: a library could not be listed');
      }
    }
    this.cached = { at: this.now(), map };
    return map;
  }
}
