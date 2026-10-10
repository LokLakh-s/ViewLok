// The links a brick adds under a title's summary (bricks/types.ts, useTitleLinks): the title as the brick is told of it.

import type { CatalogItem } from './jellycrowd/types';
import type { BaseItem } from './jellyfin/types';

/** The kinds of library item that have such links: a film, a series (a season's or an episode's are its series'). */
const KINDS = new Set(['Movie', 'Series', 'Season', 'Episode']);

/** What a brick is told of the title shown: a library item, or a catalogue title as its page knows it. */
export type TitleSource =
  | { itemId: string }
  | { mediaType: 'movie' | 'tv'; name: string; originalName?: string | null; year?: number | null; tmdbId?: number | null; imdbId?: string | null };

/** A library item's source; null for a kind that has none. */
export const librarySource = (item: Pick<BaseItem, 'Id' | 'Type'> | null | undefined): TitleSource | null =>
  item && KINDS.has(item.Type ?? '') ? { itemId: item.Id } : null;

/** A catalogue title's source (not in the library: Explorer, a request); one in the library is asked by its item. */
export function catalogSource(
  item: Pick<CatalogItem, 'TmdbId' | 'Title' | 'OriginalTitle' | 'ReleaseDate' | 'ImdbId' | 'JellyfinItemId'>, mediaType: string,
): TitleSource | null {
  if (item.JellyfinItemId) return { itemId: item.JellyfinItemId };
  if ((mediaType !== 'movie' && mediaType !== 'tv') || !item.Title?.trim()) return null;
  const year = Number((item.ReleaseDate ?? '').slice(0, 4));
  return {
    mediaType, name: item.Title.trim(), originalName: item.OriginalTitle?.trim() || null,
    year: Number.isInteger(year) && year > 0 ? year : null, tmdbId: item.TmdbId || null, imdbId: item.ImdbId || null,
  };
}
