// URLs on the Jellyfin server: API calls and images. Images need no token (Jellyfin
// serves them to anyone who knows the item id), so they are plain <img> sources.

import type { BaseItem, ImageType } from './types';

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[];
export type Query = Record<string, QueryValue>;

/**
 * `base` + `path` + the query string. Empty values are left out; lists are joined with
 * commas, as Jellyfin's comma-delimited parameters expect (fields, includeItemTypes…).
 */
export function buildUrl(base: string, path: string, query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return `${base.replace(/\/+$/, '')}${path}${qs ? `?${qs}` : ''}`;
}

/** One image of one item; `tag` (from the item) lets Jellyfin and the browser cache it for good. */
export interface ImageRef {
  itemId: string;
  type: ImageType;
  tag?: string;
}

/** Image sizes asked of the server, so that cards of nearly equal size share the cached file. */
const SIZE_STEPS = [120, 180, 240, 320, 400, 480, 640, 800, 960, 1280, 1600, 1920, 2560];

/** The smallest size step at least `px` wide (or the largest one). */
export function sizeStep(px: number): number {
  return SIZE_STEPS.find((s) => s >= px) ?? SIZE_STEPS[SIZE_STEPS.length - 1]!;
}

export function imageUrl(base: string, ref: ImageRef, size: { maxWidth?: number; maxHeight?: number; quality?: number }): string {
  return buildUrl(base, `/Items/${encodeURIComponent(ref.itemId)}/Images/${ref.type}`, {
    tag: ref.tag,
    maxWidth: size.maxWidth === undefined ? undefined : sizeStep(size.maxWidth),
    maxHeight: size.maxHeight === undefined ? undefined : sizeStep(size.maxHeight),
    quality: size.quality ?? 90,
  });
}

const ref = (itemId: string | undefined, type: ImageType, tag: string | undefined): ImageRef | null =>
  itemId && tag ? { itemId, type, tag } : null;

/**
 * A portrait poster: the item's own, else its series'. An episode's own picture is a
 * 16:9 still, so an episode takes its series' poster first.
 */
export function posterImage(item: BaseItem): ImageRef | null {
  const own = ref(item.Id, 'Primary', item.ImageTags?.Primary);
  const series = ref(item.SeriesId, 'Primary', item.SeriesPrimaryImageTag);
  const parent = ref(item.ParentPrimaryImageItemId, 'Primary', item.ParentPrimaryImageTag);
  return item.Type === 'Episode' ? series ?? parent ?? own : own ?? series ?? parent;
}

/**
 * A poster's card in its picture's shape (29/10/2026, the administrator's choice over cutting the middle out of it):
 * a title's own primary picture as Jellyfin measured it - wide (16:9: a YouTube documentary sent from a brick), square
 * (an audiobook's cover, a playlist's) or a poster (2:3). A picture borrowed from a series or a parent, or not measured,
 * is a poster.
 */
export type PosterShape = 'poster' | 'square' | 'wide';

export function posterShape(item: Pick<BaseItem, 'Id' | 'PrimaryImageAspectRatio'>, image: ImageRef | null): PosterShape {
  const ratio = item.PrimaryImageAspectRatio;
  if (!image || image.itemId !== item.Id || image.type !== 'Primary' || !ratio || !Number.isFinite(ratio)) return 'poster';
  return ratio > 1.3 ? 'wide' : ratio >= 0.85 ? 'square' : 'poster';
}

/** The picture's height in a card of this shape, `width` wide. */
export function shapeHeight(shape: PosterShape, width: number): number {
  return Math.round(shape === 'wide' ? (width * 9) / 16 : shape === 'square' ? width : width * 1.5);
}

/** A picture alone beside a title (its page, a playlist's, a session's), where a poster would be `posterWidth` wide: a
 * square a little larger, a wide picture 1.8 times as wide - as heavy as the poster it stands for. */
export function shapeBox(shape: PosterShape, posterWidth: number): { width: number; height: number } {
  const width = Math.round(shape === 'wide' ? posterWidth * 1.8 : shape === 'square' ? posterWidth * 1.15 : posterWidth);
  return { width, height: shapeHeight(shape, width) };
}

/**
 * A 16:9 picture for a wide card. An episode: its own still first, then its series'
 * artwork. Anything else: a thumb, then a backdrop; its own primary picture when it is wide itself (a YouTube
 * documentary sent from a brick has its thumbnail alone, 01/11/2026: « Reprendre » showed the placeholder); then its
 * parent's. A poster is never stretched into a wide card.
 */
export function landscapeImage(item: BaseItem): ImageRef | null {
  const parents = ref(item.ParentThumbItemId, 'Thumb', item.ParentThumbImageTag)
    ?? ref(item.SeriesId, 'Thumb', item.SeriesThumbImageTag)
    ?? ref(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags?.[0]);
  if (item.Type === 'Episode') return ref(item.Id, 'Primary', item.ImageTags?.Primary) ?? parents;
  const primary = ref(item.Id, 'Primary', item.ImageTags?.Primary);
  return ref(item.Id, 'Thumb', item.ImageTags?.Thumb)
    ?? ref(item.Id, 'Backdrop', item.BackdropImageTags?.[0])
    ?? (posterShape(item, primary) === 'wide' ? primary : null)
    ?? parents;
}

/** A library's tile: its own picture (wide, as Jellyfin makes them), else its artwork. */
export function libraryImage(item: BaseItem): ImageRef | null {
  return ref(item.Id, 'Primary', item.ImageTags?.Primary)
    ?? ref(item.Id, 'Thumb', item.ImageTags?.Thumb)
    ?? ref(item.Id, 'Backdrop', item.BackdropImageTags?.[0]);
}

/** The large picture behind a title page: the item's backdrop, else its series'. */
export function backdropImage(item: BaseItem): ImageRef | null {
  return ref(item.Id, 'Backdrop', item.BackdropImageTags?.[0])
    ?? ref(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags?.[0]);
}

/**
 * A title's logo (its name drawn as artwork, on transparency): a film's or a series' own;
 * an episode shows its series'. Null when Jellyfin has none.
 */
export function logoImage(item: BaseItem): ImageRef | null {
  if (item.Type === 'Episode' || item.Type === 'Season') return ref(item.ParentLogoItemId, 'Logo', item.ParentLogoImageTag);
  return ref(item.Id, 'Logo', item.ImageTags?.Logo);
}

/** A person's photo (BaseItemPerson: a person is an item of its own). */
export function personImage(person: { Id: string; PrimaryImageTag?: string | null }): ImageRef | null {
  return ref(person.Id, 'Primary', person.PrimaryImageTag ?? undefined);
}
