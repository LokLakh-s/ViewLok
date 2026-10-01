// What an app reads of this server before anyone signs in (GET /server): that it is one, its version, where the members'
// browsers and phones reach Jellyfin, and which Jellyfin it is, so that an app pointed at another is told so. Nothing
// Jellyfin does not already tell anyone (GET /System/Info/Public).

import { readFileSync } from 'node:fs';
import type { FastifyBaseLogger } from 'fastify';
import { siteName } from './brand/site.js';
import type { JellyfinClient } from './jellyfin.js';

/** The gateway's version (package.json). */
export const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

export interface ServerAnswer {
  Name: string;
  Version: string;
  /** JELLYFIN_PUBLIC_URL; null: not set, the app asks for it. */
  JellyfinUrl: string | null;
  /** Null: Jellyfin has not answered yet. */
  JellyfinId: string | null;
  JellyfinVersion: string | null;
}

/** How long Jellyfin's answer is kept: an update shows within this time. */
const KEPT_MS = 60_000;

export class ServerInfo {
  private known: { id: string; version: string } | null = null;
  private askedAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly o: { jellyfin: Pick<JellyfinClient, 'publicInfo'>; publicUrl: string; now: () => Date; log: Pick<FastifyBaseLogger, 'warn'> }) {}

  async get(): Promise<ServerAnswer> {
    const at = this.o.now().getTime();
    if (Math.abs(at - this.askedAt) >= KEPT_MS) {
      try {
        this.known = await this.o.jellyfin.publicInfo();
        this.askedAt = at;
      } catch (err) {
        // What it said last stands; asked again at the next call.
        this.o.log.warn({ reason: (err as Error).message }, 'Jellyfin does not say its version');
      }
    }
    return { Name: siteName(), Version: VERSION, JellyfinUrl: this.o.publicUrl || null, JellyfinId: this.known?.id ?? null, JellyfinVersion: this.known?.version ?? null };
  }
}
