// Playlists (asked 20/10/2026, jellyfin-web's; decided that day: private, shared with friends only): Jellyfin keeps them
// (PlaylistsController, 12.1), each its owner's; ViewLok's server shares one with a friend (Jellyfin's share, read only)
// and says which friends' playlists the member may see (gateway/src/social/playlists.ts): a playlist made public or
// shared elsewhere (jellyfin-web) is not shown, nor one of a former friend.
//
// Jellyfin's rules, read in its source: the owner adds, removes, moves, renames and deletes (Playlist.CanDelete: the
// owner or an administrator); GET /Playlists/{id}/Users/{me} answers the owner {CanEdit: true}, a member it is shared
// with their share, anyone else 403/404.

import type { JellyCrowdClient } from './jellycrowd/client';
import type { JellyfinClient } from './jellyfin/client';
import type { BaseItem, QueryResult } from './jellyfin/types';

/** A playlist's entry: the item, and its place in the playlist (an item may be there twice). */
export type PlaylistEntry = BaseItem & { PlaylistItemId?: string };

/** A friend's playlist the member may see (ViewLok's server). */
export interface SharedPlaylistDto {
  PlaylistId: string;
  OwnerId: string;
  OwnerName: string;
}

/** A friend a playlist is shared with. */
export interface PlaylistShareDto {
  UserId: string;
  Name: string;
}

const id = (value: string) => encodeURIComponent(value);
const CARD = {
  fields: ['PrimaryImageAspectRatio', 'ChildCount', 'CumulativeRunTimeTicks'],
  enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
  imageTypeLimit: 1,
  enableUserData: true,
};

export const playlistsApi = {
  /** Every playlist Jellyfin lets the member see (theirs, shared with them, public ones). */
  visible: (c: JellyfinClient, signal?: AbortSignal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Items', { query: { ...CARD, includeItemTypes: ['Playlist'], recursive: true, sortBy: ['SortName'] }, signal }),
  /** GET /Playlists/{id}/Users/{me}: CanEdit for the owner; 403 or 404 when it is not theirs nor shared with them. */
  permission: (c: JellyfinClient, playlistId: string, userId: string, signal?: AbortSignal) =>
    c.request<{ UserId?: string; CanEdit?: boolean }>('GET', `/Playlists/${id(playlistId)}/Users/${id(userId)}`, { signal }),
  /** A playlist's entries, in order. */
  entries: (c: JellyfinClient, playlistId: string, signal?: AbortSignal) =>
    c.request<QueryResult<PlaylistEntry>>('GET', `/Playlists/${id(playlistId)}/Items`, { query: CARD, signal }),
  /** POST /Playlists: a new one, of videos, private (shares only through ViewLok's server). */
  create: (c: JellyfinClient, name: string, ids: readonly string[]) =>
    c.request<{ Id: string }>('POST', '/Playlists', { body: { Name: name, Ids: ids, MediaType: 'Video', IsPublic: false } }),
  add: (c: JellyfinClient, playlistId: string, ids: readonly string[]) =>
    c.request<void>('POST', `/Playlists/${id(playlistId)}/Items`, { query: { ids: [...ids] } }),
  /** Entries out, by their PlaylistItemId. */
  remove: (c: JellyfinClient, playlistId: string, entryIds: readonly string[]) =>
    c.request<void>('DELETE', `/Playlists/${id(playlistId)}/Items`, { query: { entryIds: [...entryIds] } }),
  move: (c: JellyfinClient, playlistId: string, entryId: string, index: number) =>
    c.request<void>('POST', `/Playlists/${id(playlistId)}/Items/${id(entryId)}/Move/${index}`),
  /** Only the name: Jellyfin leaves the items and shares as they are (PlaylistManager.UpdatePlaylist). */
  rename: (c: JellyfinClient, playlistId: string, name: string) =>
    c.request<void>('POST', `/Playlists/${id(playlistId)}`, { body: { Name: name } }),
  /** The owner deletes it (Playlist.CanDelete). */
  delete: (c: JellyfinClient, playlistId: string) => c.request<void>('DELETE', `/Items/${id(playlistId)}`),
};

/** ViewLok's server: friends' playlists, and sharing one's own. */
export const playlistSharesApi = {
  shared: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<SharedPlaylistDto[]>('/Playlists/Shared', undefined, signal),
  shares: (c: JellyCrowdClient, playlistId: string, signal?: AbortSignal) => c.get<PlaylistShareDto[]>(`/Playlists/${id(playlistId)}/Shares`, undefined, signal),
  share: (c: JellyCrowdClient, playlistId: string, userId: string) => c.post<void>(`/Playlists/${id(playlistId)}/Shares/${id(userId)}`, {}),
  unshare: (c: JellyCrowdClient, playlistId: string, userId: string) => c.post<void>(`/Playlists/${id(playlistId)}/Shares/${id(userId)}/Remove`, {}),
};

/** The member's playlists, and their friends' they may see, each with its owner. */
export interface PlaylistShelf {
  mine: BaseItem[];
  shared: { playlist: BaseItem; ownerId: string; ownerName: string }[];
}

/** Jellyfin writes ids with or without dashes, in either case: compared bare. */
export const bareId = (s: string) => s.replace(/-/g, '').toLowerCase();

/**
 * Sorts what Jellyfin shows into the member's own playlists (`owned`: the ids Jellyfin says they own) and their friends'
 * (ViewLok's server's list); any other is left out (made public or shared elsewhere, a former friend's).
 */
export function shelve(visible: readonly BaseItem[], owned: ReadonlySet<string>, shared: readonly SharedPlaylistDto[]): PlaylistShelf {
  const mine: BaseItem[] = [];
  const friends: PlaylistShelf['shared'] = [];
  for (const playlist of visible) {
    if (owned.has(bareId(playlist.Id))) {
      mine.push(playlist);
      continue;
    }
    const share = shared.find((s) => bareId(s.PlaylistId) === bareId(playlist.Id));
    if (share) friends.push({ playlist, ownerId: share.OwnerId, ownerName: share.OwnerName });
  }
  return { mine, shared: friends };
}

/** Whether an answer of GET /Playlists/{id}/Users/{me} says the member owns it (we never give anyone else CanEdit). */
export const ownsPlaylist = (permission: { UserId?: string; CanEdit?: boolean } | null, userId: string) =>
  !!permission && permission.CanEdit === true && !!permission.UserId && bareId(permission.UserId) === bareId(userId);

/** A playlist's name as typed: trimmed, 1 to 100 characters; null when empty. */
export function readPlaylistName(text: string): string | null {
  const name = text.trim().replace(/\s+/g, ' ');
  return name ? name.slice(0, 100) : null;
}

/** The place an entry moves to: one up or down, to the top or the bottom; null when it stays. */
export function movedIndex(index: number, count: number, where: 'up' | 'down' | 'top' | 'bottom'): number | null {
  const to = where === 'up' ? index - 1 : where === 'down' ? index + 1 : where === 'top' ? 0 : count - 1;
  return to < 0 || to >= count || to === index ? null : to;
}
