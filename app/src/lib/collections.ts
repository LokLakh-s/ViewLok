// Collections (asked 20/10/2026, jellyfin-web's): Jellyfin's box sets, a saga's films together. Jellyfin makes them by
// itself from TMDB once two films of a saga are in the library (the Movies library's "Automatically add to collection",
// turned on with this version: the administrator's choice of 20/10/2026), and an administrator makes others
// (CollectionController, 12.1: administrators, or members allowed to manage collections - none here).

import type { JellyfinClient } from './jellyfin/client';
import type { BaseItem, QueryResult } from './jellyfin/types';

const id = (value: string) => encodeURIComponent(value);
const CARD = {
  fields: ['PrimaryImageAspectRatio', 'ChildCount'],
  enableImageTypes: ['Primary', 'Backdrop', 'Thumb'],
  imageTypeLimit: 1,
  enableUserData: true,
};

export const collectionsApi = {
  /** Every collection the member may see, by name. */
  all: (c: JellyfinClient, signal?: AbortSignal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Items', { query: { ...CARD, includeItemTypes: ['BoxSet'], recursive: true, sortBy: ['SortName'] }, signal }),
  /** A collection's titles, in their release order (jellyfin-web's). */
  items: (c: JellyfinClient, collectionId: string, signal?: AbortSignal) =>
    c.request<QueryResult<BaseItem>>('GET', '/Items', { query: { ...CARD, parentId: collectionId, sortBy: ['PremiereDate', 'ProductionYear', 'SortName'] }, signal }),
  /** GET /Items/{id}/Collections: those a title is in (LibraryController.GetItemCollections). */
  of: (c: JellyfinClient, itemId: string, signal?: AbortSignal) =>
    c.request<QueryResult<BaseItem>>('GET', `/Items/${id(itemId)}/Collections`, { query: { fields: ['PrimaryImageAspectRatio'] }, signal }),
  create: (c: JellyfinClient, name: string, ids: readonly string[]) =>
    c.request<{ Id: string }>('POST', '/Collections', { query: { name, ids: [...ids] } }),
  add: (c: JellyfinClient, collectionId: string, ids: readonly string[]) =>
    c.request<void>('POST', `/Collections/${id(collectionId)}/Items`, { query: { ids: [...ids] } }),
  remove: (c: JellyfinClient, collectionId: string, ids: readonly string[]) =>
    c.request<void>('DELETE', `/Collections/${id(collectionId)}/Items`, { query: { ids: [...ids] } }),
  /** The collection only: its titles stay in the library. */
  delete: (c: JellyfinClient, collectionId: string) => c.request<void>('DELETE', `/Items/${id(collectionId)}`),
};

/** What a collection holds: a film, a series, a video (a folder's own titles, not their files). */
export const collectable = (item: Pick<BaseItem, 'Type'>) => ['Movie', 'Series', 'Video', 'MusicVideo'].includes(String(item.Type));
