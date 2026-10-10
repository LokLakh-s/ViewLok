// The app's addresses, in one place. The browse screens send to the player
// (/player/[id], src/app/player/[id].tsx) with where to start.

import type { Href } from 'expo-router';

export const itemHref = (id: string) => `/item/${encodeURIComponent(id)}` as Href;
/** A season: its series' page, open on it. */
export const seasonHref = (seriesId: string, seasonId: string) => `/item/${encodeURIComponent(seriesId)}?season=${encodeURIComponent(seasonId)}` as Href;
export const libraryHref = (id: string) => `/library/${encodeURIComponent(id)}` as Href;
/** A playlist's page (lib/playlists.ts), and the pages listing playlists and collections (20/10/2026). */
export const playlistHref = (id: string) => `/playlist/${encodeURIComponent(id)}` as Href;
export const playlistsHref = '/playlists' as Href;
export const collectionsHref = '/collections' as Href;
export const searchHref = (query?: string) => (query ? `/search?q=${encodeURIComponent(query)}` : '/search') as Href;

/**
 * The player for an item; `startTicks` (Jellyfin's unit, 10,000,000 per second) when
 * resuming, left out to start from the beginning; `queue`: the play queue it is in, and its place there
 * (lib/playback/queue.ts).
 */
export function playerHref(id: string, startTicks?: number, queue?: { key: string; at: number }): Href {
  const params = [
    startTicks && startTicks > 0 ? `startTicks=${Math.floor(startTicks)}` : null,
    queue ? `queue=${encodeURIComponent(queue.key)}&at=${queue.at}` : null,
  ].filter(Boolean);
  return `/player/${encodeURIComponent(id)}${params.length ? `?${params.join('&')}` : ''}` as Href;
}

/** « Regarder ensemble »: the player making a group with this video ("new"), or joining a friend's group. */
export function togetherHref(id: string, group: 'new' | string, startTicks?: number): Href {
  const start = startTicks && startTicks > 0 ? `&startTicks=${Math.floor(startTicks)}` : '';
  return `/player/${encodeURIComponent(id)}?together=${encodeURIComponent(group)}${start}` as Href;
}

/** A live TV channel in the player ("TV en direct"): no intro, no resuming, the channels around it. */
export const liveHref = (channelId: string) => `/player/${encodeURIComponent(channelId)}?live=1` as Href;
