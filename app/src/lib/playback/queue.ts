// A play queue (asked 20/10/2026, jellyfin-web's): « Tout lire à partir d'ici » on a card of a list, « Lire » and « Lecture
// aléatoire » on a playlist or a collection, « Lire » on a selection. The player plays its videos one after the other, as
// it plays a series' episodes: its "next" and "previous" are the queue's, the card « À suivre » at the end of each.
//
// The queue lives in the tab (it survives a reload, not a new tab): the player's address names it and where in it the
// video is (?queue=…&at=…), so that a video twice in a playlist is not lost track of.

import { api } from '../jellyfin/api';
import type { JellyfinClient } from '../jellyfin/client';
import type { BaseItem } from '../jellyfin/types';
import { tabStore, type KeyValueStore } from '../storage';

const STORE_KEY = 'lokview.queue';
/** A queue this long at most (a big playlist): the rest is left out. */
export const QUEUE_MAX = 500;

export interface QueueSpot {
  key: string;
  /** The video's place in the queue. */
  at: number;
}

interface Stored {
  key: string;
  ids: string[];
}

/** A video the player plays: not a folder (a series, a season, a collection), a video. */
export const isPlayable = (item: Pick<BaseItem, 'IsFolder' | 'MediaType'>) => !item.IsFolder && item.MediaType === 'Video';

/** Keeps a new queue (the tab has one at a time) and says its key. */
export function makeQueue(ids: readonly string[], store: KeyValueStore = tabStore, random = Math.random): string {
  const key = Math.floor(random() * 2 ** 32).toString(36);
  store.set(STORE_KEY, JSON.stringify({ key, ids: ids.slice(0, QUEUE_MAX) } satisfies Stored));
  return key;
}

/** The queue of that key, or null (another tab's, an old one, none). */
export function readQueue(key: string, store: KeyValueStore = tabStore): string[] | null {
  try {
    const stored = JSON.parse(store.get(STORE_KEY) ?? 'null') as Stored | null;
    return stored && stored.key === key && Array.isArray(stored.ids) ? stored.ids.filter((id) => typeof id === 'string') : null;
  } catch {
    return null;
  }
}

/** The videos of a list from one of them on, in the list's order (folders left out); null when it is not in it. */
export function fromHere(items: readonly BaseItem[], itemId: string): string[] | null {
  const at = items.findIndex((i) => i.Id === itemId);
  if (at === -1) return null;
  return items.slice(at).filter(isPlayable).map((i) => i.Id);
}

/** The same videos in a random order (Fisher–Yates). */
export function shuffled<T>(list: readonly T[], random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Where the video stands in its queue: the next one's and the previous one's ids and places. */
export function queueNeighbours(ids: readonly string[], at: number, itemId: string): { next: QueueEntry | null; previous: QueueEntry | null } | null {
  if (ids[at] !== itemId) return null;
  return {
    next: at + 1 < ids.length ? { id: ids[at + 1]!, at: at + 1 } : null,
    previous: at > 0 ? { id: ids[at - 1]!, at: at - 1 } : null,
  };
}

export interface QueueEntry {
  id: string;
  at: number;
}

/**
 * The videos of titles, in their order: a film or an episode as it is, a series' or a season's episodes in the series'
 * order (specials left out), a collection's titles' (a selection's « Lire », a collection's).
 */
export async function videosOf(c: JellyfinClient, items: readonly BaseItem[], signal?: AbortSignal): Promise<string[]> {
  const out: string[] = [];
  for (const item of items) {
    if (out.length >= QUEUE_MAX) break;
    if (isPlayable(item)) {
      out.push(item.Id);
      continue;
    }
    const kind = String(item.Type);
    if (kind !== 'Series' && kind !== 'Season' && kind !== 'BoxSet') continue;
    const collection = kind === 'BoxSet';
    const inside = await api.items(c, {
      parentId: item.Id, recursive: true, isMissing: false,
      includeItemTypes: collection ? ['Movie', 'Episode', 'Video', 'MusicVideo'] : ['Episode'],
      sortBy: collection ? ['PremiereDate', 'ProductionYear', 'SortName'] : ['ParentIndexNumber', 'IndexNumber', 'SortName'],
      enableUserData: false, enableImages: false,
    }, signal);
    out.push(...inside.Items.filter((i) => isPlayable(i) && i.ParentIndexNumber !== 0).map((i) => i.Id));
  }
  return out.slice(0, QUEUE_MAX);
}
