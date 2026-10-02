// "Disponible" for the member asking (decided 02/10/2026, departure from JellyCrowd's point 14): JellyCrowd
// marked a catalogue title available as soon as it was in any library. A member who does not see everything
// (a child, an account limited to some libraries, by tags or by rating) now gets it only for the titles Jellyfin
// shows them; the others read as not there yet.
//
// Checked on Jellyfin 12.1: GET /Items?ids= ignores the user's access even with userId; the list of a user's
// items (userId, no ids) is filtered. So the titles a restricted member sees are listed once and kept a minute.

import type { CatalogItem } from './parse.js';
import { normalizeId, type JellyfinClient, type UserPolicy } from '../jellyfin.js';

const TTL_MS = 60_000;
const MAX_MEMBERS = 500;
const PAGE = 500;

/** Whether Jellyfin may hide part of the library from this member. */
export function seesPartOfLibrary(policy: UserPolicy | null | undefined): boolean {
  if (!policy || policy.IsAdministrator === true) return false;
  const listed = (v: unknown) => Array.isArray(v) && v.length > 0;
  return policy.EnableAllFolders === false || listed(policy.BlockedTags) || listed(policy.AllowedTags)
    || typeof policy.MaxParentalRating === 'number' || listed(policy.BlockUnratedItems);
}

export class MemberLibrary {
  private readonly cache = new Map<string, { at: number; ids: Set<string> }>();

  constructor(private readonly jellyfin: JellyfinClient, private readonly now: () => number = Date.now) {}

  /** The movies and shows this member sees (ids, normalized). */
  private async visibleIds(userId: string): Promise<Set<string>> {
    const hit = this.cache.get(userId);
    if (hit && this.now() - hit.at < TTL_MS) return hit.ids;
    const ids = new Set<string>();
    for (let start = 0; ; start += PAGE) {
      const query = new URLSearchParams({
        userId, recursive: 'true', includeItemTypes: 'Movie,Series', enableImages: 'false', enableUserData: 'false',
        startIndex: String(start), limit: String(PAGE),
      });
      const { items, total } = await this.jellyfin.items(query);
      for (const item of items) ids.add(normalizeId(item.Id) ?? item.Id);
      if (items.length === 0 || start + items.length >= total) break;
    }
    if (this.cache.size >= MAX_MEMBERS) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(userId, { at: this.now(), ids });
    return ids;
  }

  /** Whether this member sees one movie or show of the library. Jellyfin unreachable: yes, as markFor. */
  async sees(viewer: { id: string; policy: UserPolicy | null | undefined }, itemId: string): Promise<boolean> {
    if (!seesPartOfLibrary(viewer.policy)) return true;
    try {
      return (await this.visibleIds(viewer.id)).has(normalizeId(itemId) ?? itemId);
    } catch {
      return true;
    }
  }

  /**
   * The catalogue's answer with "available" as this member sees it. Jellyfin unreachable: left as the index
   * says (JellyCrowd's behaviour), rather than failing the catalogue.
   */
  async markFor<T extends CatalogItem | CatalogItem[] | null>(viewer: { id: string; policy: UserPolicy | null | undefined }, data: T): Promise<T> {
    if (!data || !seesPartOfLibrary(viewer.policy)) return data;
    const items = Array.isArray(data) ? data : [data as CatalogItem];
    if (!items.some((i) => i.JellyfinItemId)) return data;
    let visible: Set<string>;
    try {
      visible = await this.visibleIds(viewer.id);
    } catch {
      return data;
    }
    for (const item of items) {
      if (item.JellyfinItemId && !visible.has(normalizeId(item.JellyfinItemId) ?? item.JellyfinItemId)) {
        item.JellyfinItemId = null;
        item.Available = false;
        if (item.SagaPart) item.EpisodeItemId = null;
      }
    }
    return data;
  }
}
