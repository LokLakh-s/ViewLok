// The pictures of "Mon activité" (asked 15/10/2026: its history had none): a movie's poster, an episode's series'.
// ViewLok's server gives each line its item and series (gateway/src/activity/routes.ts, stats.ts); JellyCrowd's, until
// the changeover, names only: those are then found in the member's library by name (a movie by its title, an episode
// by its series'), only when one title alone bears it - never a guess between two.
//
// Pure; tested in test/history-pictures.test.ts.

import type { BaseItem } from './jellyfin/types';
import { posterImage, type ImageRef } from './jellyfin/urls';
import type { Query } from './jellyfin/urls';

/** A line of the history, the recent plays or a top list, as far as its picture goes. */
export interface PictureSubject {
  itemId?: string | null;
  seriesId?: string | null;
  /** "Movie", "Episode", "Series". */
  type: string;
  /** The movie's (or series') name; an episode's own. */
  name: string;
  /** An episode's series. */
  seriesName?: string | null;
}

/** The library's movies and series, for their names and posters (the member's own view). */
export const libraryNamesQuery = (): Query => ({
  includeItemTypes: ['Movie', 'Series'],
  recursive: true,
  enableImageTypes: ['Primary'],
  imageTypeLimit: 1,
  enableUserData: false,
  enableTotalRecordCount: false,
});

const norm = (name: string) => name.trim().toLocaleLowerCase();
const keyOf = (type: 'Movie' | 'Series', name: string) => `${type}:${norm(name)}`;

/** The titles by kind and name; a name two titles of a kind bear is null (not chosen between). */
export function libraryByName(items: readonly BaseItem[]): Map<string, BaseItem | null> {
  const out = new Map<string, BaseItem | null>();
  for (const item of items) {
    if ((item.Type !== 'Movie' && item.Type !== 'Series') || !item.Name?.trim()) continue;
    const key = keyOf(item.Type, item.Name);
    out.set(key, out.has(key) ? null : item);
  }
  return out;
}

/** "The Office · S2E5" (JellyCrowd's label of an episode, catalog.lib.js) → "The Office"; anything else as it is. */
export function seriesOfLabel(label: string): string {
  const m = /^(.*?) · S\d+E\d+(?: · .*)?$/.exec(label);
  return m ? m[1]! : label;
}

const isEpisode = (type: string) => type.toLowerCase() === 'episode';

/** Whether the line's picture needs the library's names (the server gave no id). */
export const needsNames = (s: PictureSubject) => !(isEpisode(s.type) ? s.seriesId || s.itemId : s.itemId);

/** The line's picture: by the ids the server gave, else by name (null: none known). */
export function historyPicture(s: PictureSubject, byName: ReadonlyMap<string, BaseItem | null> | null): ImageRef | null {
  const episode = isEpisode(s.type);
  // An episode's own picture is a 16:9 still: its series' poster first.
  const id = episode ? s.seriesId || s.itemId : s.itemId;
  if (id) return { itemId: id, type: 'Primary' };
  const name = episode ? s.seriesName : s.name;
  const hit = name && byName ? byName.get(keyOf(episode || s.type === 'Series' ? 'Series' : 'Movie', name)) : null;
  return hit ? posterImage(hit) : null;
}
