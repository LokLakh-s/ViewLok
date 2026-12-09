// Who calls the member API: the Jellyfin user of the token the app already sends with every
// Jellyfin call (Authorization: MediaBrowser …, Token="…"), as JellyCrowd read it from
// Jellyfin's authorization context (JC/Services/CurrentUserAccessor.cs:25-40). The gateway asks
// Jellyfin (GET /Users/Me, with the app's own header) and keeps the answer a short while, so
// that a page firing ten calls costs Jellyfin one.
//
// An administrator is a user whose policy says so: JellyCrowd checked the "Administrator" role,
// which Jellyfin gives exactly to those users (CurrentUserAccessor.cs:32-40).
//
// The token never leaves memory: the cache is keyed by its SHA-256, and nothing is logged.

import { createHash } from 'node:crypto';
import { normalizeId, type JellyfinClient, type UserPolicy } from '../jellyfin.js';

export interface Caller {
  /** Jellyfin user id, normalized. */
  id: string;
  /** Jellyfin user name (JellyCrowd's "Username"). */
  name: string;
  isAdmin: boolean;
  /** Parental control and the rest of the user's policy, as Jellyfin answered. */
  policy: UserPolicy;
}

/** The token of a MediaBrowser Authorization header, or null. */
export function tokenOf(header: string | undefined): string | null {
  if (!header) return null;
  if (!/^\s*(MediaBrowser|Emby)\s/i.test(header)) return null;
  const m = /(?:^|[\s,])Token\s*=\s*"([^"]*)"/i.exec(header);
  const token = m?.[1]?.trim();
  return token ? token : null;
}

interface Entry {
  caller: Caller | null;
  expires: number;
}

export interface CallerResolverOptions {
  jellyfin: JellyfinClient;
  now?: () => number;
  /** How long an answer is kept (default 30 s). */
  ttlMs?: number;
  /** At most this many tokens are kept (default 1 000). */
  maxEntries?: number;
}

export class CallerResolver {
  private readonly cache = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(private readonly options: CallerResolverOptions) {
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? 30_000;
    this.maxEntries = options.maxEntries ?? 1000;
  }

  /**
   * The caller of a request, or null when the header carries no token or Jellyfin refuses it.
   * Throws when Jellyfin cannot answer (the caller is then unknown, not refused).
   */
  async resolve(authorization: string | undefined): Promise<Caller | null> {
    const token = tokenOf(authorization);
    if (!token) return null;
    const key = createHash('sha256').update(token).digest('hex');
    const now = this.now();
    const hit = this.cache.get(key);
    if (hit && hit.expires > now) return hit.caller;

    const user = await this.options.jellyfin.me(authorization!);
    const id = user ? normalizeId(user.Id) : null;
    const caller: Caller | null = user && id
      ? { id, name: user.Name, isAdmin: user.Policy.IsAdministrator === true, policy: user.Policy }
      : null;
    this.store(key, { caller, expires: now + this.ttlMs });
    return caller;
  }

  /** Forgets every answer (e.g. after a change of a user's administrator flag). */
  clear(): void {
    this.cache.clear();
  }

  private store(key: string, entry: Entry): void {
    if (this.cache.size >= this.maxEntries) {
      const now = this.now();
      for (const [k, v] of this.cache) if (v.expires <= now) this.cache.delete(k);
      // Still full: drop the oldest (Map keeps insertion order).
      while (this.cache.size >= this.maxEntries) this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(key, entry);
  }
}
