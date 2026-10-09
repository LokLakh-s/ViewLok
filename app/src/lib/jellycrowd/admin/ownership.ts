// "Médias" (16/10/2026: JellyCrowd 1.9's "Appartenance" and the former "Médias" in one screen; ViewLok's server answers
// the same routes): the library's movies and shows with their owners, a show on one line with its seasons unfolded on
// demand; the administrator ticks media, then gives (the members are told), takes away (silently: their quota is
// freed, the files stay unless the unowned cleanup covers the library) or deletes (everywhere). The decisions behind
// the screen, kept here so they are tested. Since 20/10/2026 (the audit of the panel): a line per title with its size
// and when anyone last watched it, the biggest first, the weight of what is ticked, and a library to look at.

import { t } from '@/i18n';
import { searchKey } from './media';
import type { MediaHolderDto, OwnedMediaDto, OwnershipChangeDto, OwnershipChangeResult } from './types';

export type OwnershipMode = 'all' | 'owned' | 'orphans';
export const OWNERSHIP_MODES: readonly OwnershipMode[] = ['all', 'owned', 'orphans'];

/** One media of the list (a movie, a season, or a show listed whole) across reloads. */
export function ownershipKey(item: Pick<OwnedMediaDto, 'MediaType' | 'TmdbId' | 'Season'>): string {
  return `${item.MediaType}:${item.TmdbId}:${item.Season ?? ''}`;
}



/** How an owner holds a season when it is not simply that season: the whole show, or a few episodes. */
export function holdingLabel(owner: MediaHolderDto): string {
  if (owner.WholeShow) return t('admin.ownership.wholeShow');
  if (owner.Episodes?.length) return t('admin.ownership.episodes', { list: owner.Episodes.join(', ') });
  return '';
}

/** A line of "Médias": a movie, or a show with its seasons (one line, its seasons unfolded on demand). */
export type MediaRow =
  | { kind: 'movie'; key: string; item: OwnedMediaDto }
  | {
    kind: 'show';
    key: string;
    title: string;
    tmdbId: number;
    posterPath?: string;
    /** The show's own item: deleting it deletes every season (null: an old JellyCrowd, which does not say it). */
    seriesItemId: string | null;
    /** Its seasons, in order; a show Jellyfin lists without numbered seasons has none. */
    seasons: OwnedMediaDto[];
    /** The show listed whole (no numbered season), when it is. */
    whole: OwnedMediaDto | null;
    sizeBytes: number;
    /** Everyone owning some of it, once each (a whole-show owner first seen as such). */
    owners: MediaHolderDto[];
    /** When anyone last watched any of it (ViewLok's server); null: never, or not known. */
    lastPlayedAt: string | null;
  };

/** The whole of a show, as a media to give, take away or delete. */
export const showKey = (tmdbId: number) => `tv:${tmdbId}:*`;

/** Movies as they are; a show's seasons gathered on its line, in the list's order (by title, then season). */
export function groupMedia(items: readonly OwnedMediaDto[]): MediaRow[] {
  const rows: MediaRow[] = [];
  const shows = new Map<number, Extract<MediaRow, { kind: 'show' }>>();
  for (const it of items) {
    if (it.MediaType !== 'tv') {
      rows.push({ kind: 'movie', key: ownershipKey(it), item: it });
      continue;
    }
    let show = shows.get(it.TmdbId);
    if (!show) {
      show = { kind: 'show', key: showKey(it.TmdbId), title: it.Title, tmdbId: it.TmdbId, posterPath: it.PosterPath, seriesItemId: it.SeriesItemId ?? null,
        seasons: [], whole: null, sizeBytes: 0, owners: [], lastPlayedAt: null };
      shows.set(it.TmdbId, show);
      rows.push(show);
    }
    if (it.Season == null) {
      show.whole = it;
      show.seriesItemId ??= it.SeriesItemId ?? it.JellyfinItemId;
    } else {
      show.seasons.push(it);
    }
    show.posterPath ??= it.PosterPath;
    show.sizeBytes += it.SizeBytes;
    if (it.LastPlayedAt && (!show.lastPlayedAt || it.LastPlayedAt > show.lastPlayedAt)) show.lastPlayedAt = it.LastPlayedAt;
    for (const o of it.Owners) if (!show.owners.some((x) => x.UserId === o.UserId)) show.owners.push(o);
  }
  for (const show of shows.values()) show.seasons.sort((a, b) => (a.Season ?? 0) - (b.Season ?? 0));
  return rows;
}

/** The parts of a line: a movie, a show listed whole, or each season. */
const partsOf = (row: MediaRow): OwnedMediaDto[] => (row.kind === 'movie' ? [row.item] : row.whole ? [row.whole, ...row.seasons] : row.seasons);

/** Owned: someone owns some of it. Without owner: some of it nobody owns (a show may be both). */
export function rowCounts(rows: readonly MediaRow[]): Record<OwnershipMode, number> {
  return {
    all: rows.length,
    owned: rows.filter((r) => partsOf(r).some((p) => p.Owners.length > 0)).length,
    orphans: rows.filter((r) => partsOf(r).some((p) => p.Owners.length === 0)).length,
  };
}

/** The query matches the title or an owner's name, accents ignored; the mode as rowCounts counts. */
export function filterRows(rows: readonly MediaRow[], query: string, mode: OwnershipMode): MediaRow[] {
  const q = searchKey(query);
  return rows.filter((r) => {
    const parts = partsOf(r);
    if (mode === 'owned' && !parts.some((p) => p.Owners.length > 0)) return false;
    if (mode === 'orphans' && !parts.some((p) => p.Owners.length === 0)) return false;
    const title = r.kind === 'movie' ? r.item.Title : r.title;
    return !q || searchKey(title).includes(q) || parts.some((p) => p.Owners.some((o) => searchKey(o.Name).includes(q)));
  });
}

/** The list's orders (in the address, `?sort=`): the biggest first by default, by title, the last watched first. */
export type MediaSort = 'size' | 'title' | 'played';
export const MEDIA_SORTS: readonly MediaSort[] = ['size', 'title', 'played'];
export const isMediaSort = (v: unknown): v is MediaSort => typeof v === 'string' && (MEDIA_SORTS as readonly string[]).includes(v);

export const rowTitle = (r: MediaRow) => (r.kind === 'movie' ? r.item.Title : r.title);
export const rowSize = (r: MediaRow) => (r.kind === 'movie' ? r.item.SizeBytes : r.sizeBytes);
export const rowPlayed = (r: MediaRow) => (r.kind === 'movie' ? r.item.LastPlayedAt ?? null : r.lastPlayedAt);

const byTitle = (a: MediaRow, b: MediaRow) => rowTitle(a).localeCompare(rowTitle(b), 'fr', { sensitivity: 'base', numeric: true });

/** The rows in the order asked; never watched goes last when by the last watched, the biggest first among them. */
export function sortRows(rows: readonly MediaRow[], sort: MediaSort): MediaRow[] {
  const bySize = (a: MediaRow, b: MediaRow) => rowSize(b) - rowSize(a) || byTitle(a, b);
  return [...rows].sort((a, b) => {
    if (sort === 'title') return byTitle(a, b);
    if (sort === 'played') {
      const [x, y] = [rowPlayed(a), rowPlayed(b)];
      if (x !== y) return !x ? 1 : !y ? -1 : y.localeCompare(x);
    }
    return bySize(a, b);
  });
}

/** What can be ticked: a movie, a whole show, or one season; with what deleting it removes (its Jellyfin item). */
export interface MediaPick {
  key: string;
  media: Pick<OwnedMediaDto, 'MediaType' | 'TmdbId' | 'Title' | 'PosterPath' | 'Season'>;
  /** The item deleting it deletes; null when not known (a whole show from an old JellyCrowd). */
  itemId: string | null;
  sizeBytes: number;
  owners: number;
}

export function pickMovie(item: OwnedMediaDto): MediaPick {
  return { key: ownershipKey(item), media: item, itemId: item.JellyfinItemId, sizeBytes: item.SizeBytes, owners: item.Owners.length };
}

export function pickShow(row: Extract<MediaRow, { kind: 'show' }>): MediaPick {
  return {
    key: row.key, media: { MediaType: 'tv', TmdbId: row.tmdbId, Title: row.title, PosterPath: row.posterPath, Season: undefined },
    itemId: row.seriesItemId, sizeBytes: row.sizeBytes, owners: row.owners.length,
  };
}

export function pickSeason(item: OwnedMediaDto): MediaPick {
  return { key: ownershipKey(item), media: item, itemId: item.JellyfinItemId, sizeBytes: item.SizeBytes, owners: item.Owners.length };
}

/** The picks to act on: a season whose whole show is picked too goes with the show. */
/** A line's library (a show, its seasons'), when ViewLok's server says it. */
export function rowLibrary(r: MediaRow): { id: string; name: string } | null {
  const part = r.kind === 'movie' ? r.item : r.whole ?? r.seasons[0];
  return part?.LibraryId ? { id: part.LibraryId, name: part.LibraryName ?? '' } : null;
}

/** The libraries the lines are in, by name, with how many lines each (the "Toutes les bibliothèques" menu). */
export function mediaLibraries(rows: readonly MediaRow[]): { id: string; name: string; count: number }[] {
  const seen = new Map<string, { id: string; name: string; count: number }>();
  for (const r of rows) {
    const lib = rowLibrary(r);
    if (!lib) continue;
    const known = seen.get(lib.id);
    if (known) known.count += 1;
    else seen.set(lib.id, { ...lib, count: 1 });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}

/** The lines of one library (null: all of them). */
export const inLibrary = (rows: readonly MediaRow[], id: string | null) => (id ? rows.filter((r) => rowLibrary(r)?.id === id) : [...rows]);

/** The weight of what is ticked (a season with its whole show counted once: give it effectivePicks). */
export const picksSize = (picks: readonly MediaPick[]) => picks.reduce((n, p) => n + p.sizeBytes, 0);

export function effectivePicks(picks: readonly MediaPick[]): MediaPick[] {
  const wholeShows = new Set(picks.filter((p) => p.media.MediaType === 'tv' && p.media.Season == null).map((p) => p.media.TmdbId));
  return picks.filter((p) => p.media.Season == null || !wholeShows.has(p.media.TmdbId));
}

/** The body of Ownership/Give and Ownership/Remove. */
export function changeBody(items: readonly Pick<OwnedMediaDto, 'MediaType' | 'TmdbId' | 'Title' | 'PosterPath' | 'Season'>[], userIds: readonly string[]): OwnershipChangeDto {
  return {
    UserIds: [...userIds],
    Media: items.map((it) => ({ MediaType: it.MediaType, TmdbId: it.TmdbId, Title: it.Title, PosterPath: it.PosterPath ?? null, Season: it.Season ?? null })),
  };
}

/** "« Dune »" or "« Berlin » (saison 2)" for one media, "3 médias" for several. */
export function subjectLabel(items: readonly Pick<OwnedMediaDto, 'Title' | 'Season'>[] | readonly { Title: string; Season?: number | null }[]): string {
  if (items.length !== 1) return t('admin.ownership.nMedia', { count: items.length });
  const it = items[0]!;
  const title = t('admin.ownership.oneMedia', { title: it.Title });
  return it.Season == null ? title : `${title} (${t('admin.media.season', { n: it.Season })})`;
}

/** Up to three names, then "5 membres". */
export function usersLabel(names: readonly string[]): string {
  return names.length <= 3 ? names.join(', ') : t('admin.ownership.nUsers', { count: names.length });
}

/** What a Give or a Remove did, in one line: only the counts that are not zero. */
export function resultMessage(r: OwnershipChangeResult): string {
  const parts = [
    r.Given > 0 ? t('admin.ownership.result.given', { count: r.Given }) : '',
    r.AlreadyOwned > 0 ? t('admin.ownership.result.already', { count: r.AlreadyOwned }) : '',
    r.Removed > 0 ? t('admin.ownership.result.removed', { count: r.Removed }) : '',
    r.NotOwned > 0 ? t('admin.ownership.result.notOwned', { count: r.NotOwned }) : '',
    r.Failed > 0 ? t('admin.ownership.result.failed', { count: r.Failed }) : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('admin.ownership.result.nothing');
}

/**
 * What happens to the files of a media nobody owns any more, from the server's settings: ViewLok's unowned cleanup
 * (UnownedCleanupLibraryIds) or JellyCrowd 1.10's (DeleteOrphanMedia with OrphanCleanupLibraryIds), after the
 * deletion retention; else they stay.
 */
export function filesNote(settings: Record<string, unknown> | null): string {
  const ids = (key: string) => (Array.isArray(settings?.[key]) ? (settings![key] as unknown[]).length : 0);
  const cleans = ids('UnownedCleanupLibraryIds') > 0 || (settings?.DeleteOrphanMedia === true && ids('OrphanCleanupLibraryIds') > 0);
  if (!cleans) return t('admin.ownership.filesKept');
  const hours = Math.max(0, Number(settings?.DeletionRetentionHours) || 0);
  return hours === 0 ? t('admin.ownership.filesCleanedNow') : t('admin.ownership.filesCleaned', { count: hours });
}
