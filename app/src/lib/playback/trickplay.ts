// The pictures over the position bar (jellyfin-web's "trickplay", asked 20/10/2026 with the rest of its parity): Jellyfin
// cuts each video into small pictures, one every few seconds, laid out as tiles of pictures (its nightly "Generate
// Trickplay Images" task; TrickplayOptions on this server: 320 px wide, one every 10 s, 10 × 10 a tile). The item says
// how, per media source and width (GET /Items/{id}, its Trickplay field). A tile is
// GET /Videos/{id}/Trickplay/{width}/{index}.jpg?mediaSourceId= (TrickplayController, [Authorize]: the member's header,
// so the web fetches it, the phone sends it with the image); the encoder pads the last tile to a full grid
// (TrickplayManager), so every tile has the same size. Which picture a moment shows: jellyfin-web's
// updateTrickplayBubbleHtml.

import type { BaseItem } from '../jellyfin/types';

/** One width of a source's pictures (MediaBrowser.Model.Entities.TrickplayInfoDto). */
export interface TrickplayInfo {
  Width: number;
  Height: number;
  TileWidth: number;
  TileHeight: number;
  ThumbnailCount: number;
  /** Ms between two pictures. */
  Interval: number;
  Bandwidth?: number;
}

/** What the bar needs to show the picture of a moment. */
export interface TrickplayPlan {
  itemId: string;
  mediaSourceId: string;
  /** One picture's size, in the tile's pixels. */
  width: number;
  height: number;
  /** Pictures across and down a tile. */
  columns: number;
  rows: number;
  count: number;
  intervalMs: number;
}

/** Where a moment's picture is: which tile, and its top left corner in it (pixels). */
export interface TrickplaySpot {
  tile: number;
  x: number;
  y: number;
}

/** Jellyfin writes ids with or without dashes, in either case: compared bare. */
const bare = (id: string) => id.replace(/-/g, '').toLowerCase();

/**
 * The plan of an item's pictures for a media source (its first one when the source has none of its own): the widest
 * not over `maxWidth`, else the narrowest; null when Jellyfin made none (not yet, or none for this kind of video).
 */
export function trickplayPlan(item: BaseItem | null, mediaSourceId: string | null | undefined, maxWidth = 320): TrickplayPlan | null {
  const all = (item as (BaseItem & { Trickplay?: Record<string, Record<string, TrickplayInfo>> }) | null)?.Trickplay;
  if (!item || !all) return null;
  const entries = Object.entries(all);
  const wanted = mediaSourceId ? bare(mediaSourceId) : null;
  const [sourceId, widths] = entries.find(([id]) => wanted !== null && bare(id) === wanted) ?? entries[0] ?? [];
  if (!sourceId || !widths) return null;
  const usable = Object.values(widths).filter((i) => i && i.Width > 0 && i.Height > 0 && i.TileWidth > 0 && i.TileHeight > 0 && i.ThumbnailCount > 0 && i.Interval > 0);
  if (!usable.length) return null;
  usable.sort((a, b) => a.Width - b.Width);
  const info = [...usable].reverse().find((i) => i.Width <= maxWidth) ?? usable[0]!;
  return {
    itemId: item.Id, mediaSourceId: sourceId, width: info.Width, height: info.Height, columns: info.TileWidth, rows: info.TileHeight,
    count: info.ThumbnailCount, intervalMs: info.Interval,
  };
}

/** The picture of a moment (seconds), the last one past the end. */
export function trickplaySpot(plan: TrickplayPlan, seconds: number): TrickplaySpot {
  const picture = Math.min(plan.count - 1, Math.max(0, Math.floor((Math.max(0, seconds) * 1000) / plan.intervalMs)));
  const perTile = plan.columns * plan.rows;
  const inTile = picture % perTile;
  return { tile: Math.floor(picture / perTile), x: (inTile % plan.columns) * plan.width, y: Math.floor(inTile / plan.columns) * plan.height };
}

/** The server-relative address of a tile (the member's header goes with it). */
export function trickplayTilePath(plan: TrickplayPlan, tile: number): string {
  return `/Videos/${encodeURIComponent(plan.itemId)}/Trickplay/${plan.width}/${tile}.jpg?mediaSourceId=${encodeURIComponent(plan.mediaSourceId)}`;
}

/** How many tiles the video has. */
export const trickplayTiles = (plan: TrickplayPlan) => Math.ceil(plan.count / (plan.columns * plan.rows));
