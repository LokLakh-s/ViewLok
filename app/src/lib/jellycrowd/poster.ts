// Where a JellyCrowd title's poster comes from, in order: TMDB's (the path JellyCrowd
// hands out), then, for a title already in the library, Jellyfin's own Primary image. Real
// data has titles without a TMDB path (JellyCrowd's page shows a placeholder there): the
// library usually has their picture. The placeholder comes only when both are missing or fail.

import { jellyfinUrl } from '../config';
import { imageUrl } from '../jellyfin/urls';
import { posterUrl } from './images';

export function posterSources(path: string | null | undefined, jellyfinItemId: string | null | undefined, px: number): string[] {
  const sources: string[] = [];
  const tmdb = posterUrl(path, px);
  if (tmdb) sources.push(tmdb);
  if (jellyfinItemId) sources.push(imageUrl(jellyfinUrl(), { itemId: jellyfinItemId, type: 'Primary' }, { maxWidth: px }));
  return sources;
}
