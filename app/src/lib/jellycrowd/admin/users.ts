// Members' names: JellyCrowd's records carry user ids, Jellyfin's GET /Users has the
// names (JellyCrowd's own admin page does the same, through ApiClient.getUsers()).

import type { User } from '../../jellyfin/types';

const key = (id: string) => id.replace(/-/g, '').toLowerCase();

export interface Member {
  id: string;
  name: string;
  /** Their picture's tag on Jellyfin, for an avatar (ui/admin/accounts/Avatar.tsx); null without one. */
  imageTag?: string | null;
}

/** Every account, by name. */
export function membersOf(users: readonly User[]): Member[] {
  return users.map((u) => ({ id: u.Id, name: u.Name ?? u.Id, imageTag: u.PrimaryImageTag ?? null })).sort((a, b) => a.name.localeCompare(b.name));
}

/** A lookup from id to name; `fallback` for an id no account has (a deleted one). */
export function nameLookup(users: readonly User[], fallback: string): (id: string | null | undefined) => string {
  const names = new Map(users.map((u) => [key(u.Id), u.Name ?? u.Id]));
  return (id) => (id ? names.get(key(id)) ?? fallback : fallback);
}
