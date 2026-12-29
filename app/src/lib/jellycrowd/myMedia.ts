// "Mes médias": what the member owns in the library (their available requests, and the
// titles they added), with each one's size on disk, how many others own it too, the
// expiry of the ownership and a deletion under way. GET Quota/MyMedia (Api/
// QuotaController.cs). As JellyCrowd's page (Web/mymedia.js): films one per row; a series
// as a tree (series → seasons → episodes, the episodes for information only: a deletion
// is asked for a whole season or series); "Demander la suppression", "Conserver" while a
// deletion waits, and "Conserver (renouveler)" before an expiry (refused while the
// library is over its quota).

import { t } from '@/i18n';
import type { JellyCrowdClient } from './client';
import type { CatalogMediaType, MovieShelf, QuotaInfo } from './types';

/** Models/MediaUsageDto.cs. */
export interface MediaUsageDto {
  /** The request behind it (deletion, keeping). */
  RequestId: string;
  MediaType: CatalogMediaType | string;
  TmdbId: number;
  Title: string;
  PosterPath?: string;
  Season?: number;
  Episode?: number;
  /** The library item (its ViewLok page). */
  JellyfinItemId?: string;
  /** On disk, all its episodes for a series or a season. */
  SizeBytes: number;
  /** Members who own it, this one included (a count, never who). */
  OwnerCount: number;
  /** UTC. */
  DeletionRequestedAt?: string;
  /** When it goes (deletion asked + the retention). */
  DeletionAt?: string;
  /** When the ownership lapses (available + the expiry window); absent without expiry. */
  ExpiresAt?: string;
  /** ViewLok's server only (15/11/2026): a film filed in Documentaires or Humoristes. */
  Shelf?: MovieShelf;
  /** A brick's medium's library (15/11/2026): its kind where it has no Shelf (an audiobooks library). */
  Library?: string;
}

export interface MediaSeason {
  /** The season; -1: the whole series (an ownership not scoped to a season). */
  number: number;
  /** Its requests (the season itself and/or episodes). */
  items: MediaUsageDto[];
  episodes: MediaUsageDto[];
  sizeBytes: number;
  /** The most owners among its parts. */
  ownerCount: number;
}

export type MediaNode =
  | { kind: 'title'; key: string; item: MediaUsageDto }
  | {
    kind: 'series';
    key: string;
    tmdbId: number;
    title: string;
    posterPath?: string;
    jellyfinItemId?: string;
    items: MediaUsageDto[];
    sizeBytes: number;
    seasons: MediaSeason[];
  };

const sum = (items: readonly MediaUsageDto[]) => items.reduce((n, i) => n + (i.SizeBytes || 0), 0);

/** Films (and anything not a series) one each; a series' parts grouped, its seasons in order, episodes in order. */
export function buildMediaTree(media: readonly MediaUsageDto[]): MediaNode[] {
  const nodes: MediaNode[] = [];
  const series = new Map<number, Extract<MediaNode, { kind: 'series' }>>();
  for (const item of media) {
    if (item.MediaType !== 'tv') {
      nodes.push({ kind: 'title', key: item.RequestId, item });
      continue;
    }
    let node = series.get(item.TmdbId);
    if (!node) {
      node = { kind: 'series', key: `tv:${item.TmdbId}`, tmdbId: item.TmdbId, title: item.Title, posterPath: item.PosterPath, items: [], sizeBytes: 0, seasons: [] };
      series.set(item.TmdbId, node);
      nodes.push(node);
    }
    node.items.push(item);
    if (!node.jellyfinItemId && item.JellyfinItemId) node.jellyfinItemId = item.JellyfinItemId;
  }
  for (const node of series.values()) {
    node.sizeBytes = sum(node.items);
    const bySeason = new Map<number, MediaSeason>();
    for (const item of node.items) {
      const n = item.Season ?? -1;
      let s = bySeason.get(n);
      if (!s) {
        s = { number: n, items: [], episodes: [], sizeBytes: 0, ownerCount: 0 };
        bySeason.set(n, s);
      }
      s.items.push(item);
      if (item.Episode != null) s.episodes.push(item);
    }
    node.seasons = [...bySeason.values()].sort((a, b) => a.number - b.number);
    for (const s of node.seasons) {
      s.episodes.sort((a, b) => (a.Episode ?? 0) - (b.Episode ?? 0));
      s.sizeBytes = sum(s.items);
      s.ownerCount = Math.max(0, ...s.items.map((i) => i.OwnerCount || 0));
    }
  }
  return nodes;
}

/**
 * What a group of requests offers: keep them (all flagged for deletion) or delete them (mymedia.js, nodeActions); and
 * renew those that lapse (none of a deletion asked), a season's or a series' too since 22/10/2026 (Requests/{id}/Renew).
 */
export function nodeState(items: readonly MediaUsageDto[]): { flagged: boolean; deletionAt: string | null; toDelete: string[]; toKeep: string[]; toRenew: string[] } {
  const flagged = items.length > 0 && items.every((i) => !!i.DeletionRequestedAt);
  const deletionAt = (items.find((i) => i.DeletionAt) ?? items[0])?.DeletionAt ?? null;
  const active = items.filter((i) => !i.DeletionRequestedAt).map((i) => i.RequestId);
  return {
    flagged, deletionAt: flagged ? deletionAt : null, toDelete: active.length ? active : items.map((i) => i.RequestId), toKeep: items.map((i) => i.RequestId),
    toRenew: items.filter((i) => !i.DeletionRequestedAt && i.ExpiresAt).map((i) => i.RequestId),
  };
}

/** Time left until `target`: "3 j 4 h", "5 h 10 min", "12 min" (catalog.lib.js, deletionCountdown); null once past. */
export function countdownParts(targetMs: number, nowMs: number): { days: number; hours: number; minutes: number } | null {
  const diff = targetMs - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return null;
  let minutes = Math.floor(diff / 60_000);
  const days = Math.floor(minutes / 1440);
  minutes -= days * 1440;
  const hours = Math.floor(minutes / 60);
  minutes -= hours * 60;
  return { days, hours, minutes };
}

/** Who else owns it, a count only: "only you", "shared with 1 other", "shared with n others" (mymedia.js, ownerBadge). */
export function ownersKind(count: number): { kind: 'none' } | { kind: 'onlyYou' } | { kind: 'shared'; others: number } {
  if (!count || count < 1) return { kind: 'none' };
  if (count === 1) return { kind: 'onlyYou' };
  return { kind: 'shared', others: count - 1 };
}

/** Over the quota (strictly): an ownership can no longer be renewed (catalog.lib.js, quotaOver). */
export function quotaOver(q: QuotaInfo | null | undefined): boolean {
  if (!q || q.Unlimited) return false;
  return q.QuotaBytes > 0 && (q.UsedBytes || 0) > q.QuotaBytes;
}

/** One kind's keeping time (films or series, 11/12/2026); a null is left out. */
export interface KeepChoiceDto {
  Days: number;
  Chosen?: number | null;
  /** The general time, also the longest. */
  Default: number;
  Choices: number[];
  CanChoose: boolean;
}

/** GET Quota/Keep (ViewLok's server, 20/10/2026): the films' time at the top, the series' in Series (11/12/2026). */
export interface KeepDto extends KeepChoiceDto {
  Min: number;
  Max: number;
  /** Absent from a gateway before 11/12/2026 (one time for all). */
  Series?: KeepChoiceDto;
}

export type KeepKind = 'movie' | 'tv';

export const myMediaApi = {
  /** GET Quota/MyMedia: this member's available titles with their size. */
  list: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<MediaUsageDto[]>('/Quota/MyMedia', undefined, signal),
  /** GET Quota/Keep (ViewLok's server only: JellyCrowd answers 404). */
  keep: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<KeepDto>('/Quota/Keep', undefined, signal),
  /** POST Quota/Keep: the member's time for films or series; null (or the general one) follows the general time. */
  setKeep: (c: JellyCrowdClient, days: number | null, kind: KeepKind = 'movie') => c.post<KeepDto>('/Quota/Keep', { Days: days, Kind: kind }),
};

/** A keeping time as the member reads it: "1 semaine", "3 semaines", else in days ("30 jours", "45 jours"). */
export function keepLabel(days: number): string {
  if (days > 0 && days < 28 && days % 7 === 0) return t('member.myMedia.keepTime.weeks', { count: days / 7 });
  return t('member.myMedia.keepTime.days', { count: days });
}
