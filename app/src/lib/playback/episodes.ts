// The episodes around the one playing: GET /Shows/{seriesId}/Episodes?adjacentTo={id}
// answers the episodes on each side of it, in the series' order (seasons, then
// episodes), missing ones left out.

import type { BaseItem } from '../jellyfin/types';
import type { Query } from '../jellyfin/urls';

/** How long the "Épisode suivant" card counts down before playing it. */
export const NEXT_EPISODE_COUNTDOWN_SECONDS = 10;

export function adjacentEpisodesQuery(itemId: string): Query {
  return {
    adjacentTo: itemId,
    isMissing: false,
    fields: ['Overview', 'PrimaryImageAspectRatio'],
    enableImageTypes: ['Primary', 'Thumb'],
    imageTypeLimit: 1,
    enableUserData: true,
  };
}

/** The episode right after `currentId` in the answer, if there is one to play. */
export function nextEpisode(episodes: BaseItem[], currentId: string): BaseItem | null {
  const at = episodes.findIndex((e) => e.Id === currentId);
  if (at === -1) return null;
  const next = episodes[at + 1];
  if (!next || next.IsFolder || (next.MediaType && next.MediaType !== 'Video')) return null;
  return next;
}

/** The episode right before `currentId` in the answer, if there is one to play (Shift+P). */
export function previousEpisode(episodes: BaseItem[], currentId: string): BaseItem | null {
  const at = episodes.findIndex((e) => e.Id === currentId);
  if (at <= 0) return null;
  const previous = episodes[at - 1]!;
  if (previous.IsFolder || (previous.MediaType && previous.MediaType !== 'Video')) return null;
  return previous;
}
