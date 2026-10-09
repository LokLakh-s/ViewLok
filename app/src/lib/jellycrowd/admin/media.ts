// The library's media, for maintenance (Api/LibraryMaintenanceController.cs) and for
// assigning an owner (Api/RequestsController.cs AssignOwner). Deleting one removes its
// files from the server: the admin must type its title to confirm, which is stricter
// than JellyCrowd's own page (a plain yes/no dialog).

import type { AdminCreateRequestDto, LibraryMediaItem, MediaOwnershipDto } from './types';

/** Accents dropped, case and spaces ignored: what a filter field matches on. */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function filterMedia(items: readonly LibraryMediaItem[], query: string): LibraryMediaItem[] {
  const q = searchKey(query);
  return q ? items.filter((m) => searchKey(m.Title).includes(q)) : [...items];
}

/** Ownerships matching a title or an owner's name (Web/admin.js renderOwnership). */
export function filterOwnerships(items: readonly MediaOwnershipDto[], query: string): MediaOwnershipDto[] {
  const q = searchKey(query);
  if (!q) return [...items];
  return items.filter((it) => searchKey(it.Title).includes(q) || it.Owners.some((o) => searchKey(o.Name).includes(q)));
}

/** "S1", "S1E4", or '' for a film or a whole series. */
export function scopeLabel(item: { Season?: number | null; Episode?: number | null }): string {
  if (item.Season == null) return '';
  return `S${item.Season}${item.Episode != null ? `E${item.Episode}` : ''}`;
}

/**
 * What the admin types to confirm a deletion, compared loosely on what does not change
 * the meaning (case, repeated spaces, typographic apostrophes and quotes), strictly on
 * the rest (every letter, accents included).
 */
export function confirmationKey(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}

/** Whether what was typed is the title asked for (nothing typed never matches). */
export function confirmationMatches(expected: string, typed: string): boolean {
  const want = confirmationKey(expected);
  return want.length > 0 && confirmationKey(typed) === want;
}

/** The body of POST /JellyCrowd/Requests/AssignOwner for a library item (as Web/admin.js sends it). */
export function assignOwnerPayload(item: LibraryMediaItem, userId: string): AdminCreateRequestDto {
  const body: AdminCreateRequestDto = { UserId: userId, TmdbId: item.TmdbId, MediaType: item.MediaType, Title: item.Title };
  if (item.Season != null) body.Season = item.Season;
  return body;
}

/** The list without the deleted item. */
export function withoutMedia(items: readonly LibraryMediaItem[], itemId: string): LibraryMediaItem[] {
  return items.filter((m) => m.JellyfinItemId !== itemId);
}
