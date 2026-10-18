// Which libraries a member sees, by name (11/11/2026, for the bricks that name libraries): Jellyfin's policy, every
// library or the folders ticked. A name Jellyfin does not know is kept: the brick's own business.

import type { JellyfinClient, UserPolicy } from '../jellyfin.js';

const TTL_MS = 5 * 60_000;
const norm = (id: string) => id.replace(/-/g, '').toLowerCase();

export class SeenLibraries {
  private cached: { list: { id: string; name: string }[]; at: number } | null = null;

  constructor(private readonly jellyfin: Pick<JellyfinClient, 'libraries'>, private readonly now: () => number = Date.now) {}

  private async libraries(): Promise<{ id: string; name: string }[]> {
    if (this.cached && this.now() - this.cached.at < TTL_MS) return this.cached.list;
    try {
      this.cached = { list: (await this.jellyfin.libraries()).map((l) => ({ id: norm(l.id), name: l.name })), at: this.now() };
    } catch (err) {
      if (!this.cached) throw err;
    }
    return this.cached.list;
  }

  /** The names among `names` the member sees (administrators and EnableAllFolders: all). Throws when Jellyfin fails, never known. */
  async filter(policy: Pick<UserPolicy, 'EnableAllFolders' | 'EnabledFolders'> | null | undefined, isAdmin: boolean, names: readonly string[]): Promise<string[]> {
    if (isAdmin || policy?.EnableAllFolders !== false) return [...names];
    const enabled = new Set((policy.EnabledFolders ?? []).map(norm));
    const byName = new Map((await this.libraries()).map((l) => [l.name.trim().toLocaleLowerCase(), l.id]));
    return names.filter((name) => {
      const id = byName.get(name.trim().toLocaleLowerCase());
      return id === undefined || enabled.has(id);
    });
  }
}
