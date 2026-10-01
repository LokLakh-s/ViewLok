// How "Mes médias" reads, apart from the screen: the quota's figures and colour (also the
// ring around the avatar and the account menu), what a title's line says (its kind, size,
// owners, expiry, a deletion under way), the filter and the order (kept in the address).
// Sizes stay JellyCrowd's: the real size on disk, never an estimate.

import { locale, t } from '@/i18n';
import { countdownParts, nodeState, ownersKind, type MediaNode, type MediaSeason, type MediaUsageDto } from './myMedia';
import { formatBytes, isUnlimited } from './quota';
import type { QuotaInfo } from './types';

// ---- the quota

export type QuotaTone = 'accent' | 'warn' | 'danger';

/** Amber above this share of the quota; red once it is reached. */
export const QUOTA_WARN_RATIO = 0.85;

export function quotaTone(ratio: number): QuotaTone {
  if (ratio >= 1) return 'danger';
  if (ratio > QUOTA_WARN_RATIO) return 'warn';
  return 'accent';
}

export interface QuotaSummary {
  unlimited: boolean;
  usedBytes: number;
  /** 0 when unlimited. */
  quotaBytes: number;
  /** Used over the quota, not clamped (0 when unlimited). */
  ratio: number;
  /** The share as it reads, whole: never 100 % before the quota is reached, past 100 % beyond it. */
  percent: number;
  /** The bar's fill, 0–100 (a sliver as soon as anything is used). */
  fill: number;
  tone: QuotaTone;
  /** Room left (0 when unlimited or over). */
  freeBytes: number;
  /** Beyond the quota (0 below it). */
  overBytes: number;
}

export function quotaSummary(q: QuotaInfo): QuotaSummary {
  const usedBytes = Math.max(0, Number(q.UsedBytes) || 0);
  if (isUnlimited(q)) {
    return { unlimited: true, usedBytes, quotaBytes: 0, ratio: 0, percent: 0, fill: 0, tone: 'accent', freeBytes: 0, overBytes: 0 };
  }
  const quotaBytes = q.QuotaBytes;
  const ratio = usedBytes / quotaBytes;
  const percent = ratio >= 1 ? Math.round(ratio * 100) : Math.min(99, Math.floor(ratio * 100));
  const fill = usedBytes > 0 ? Math.max(1.5, Math.min(100, ratio * 100)) : 0;
  return {
    unlimited: false, usedBytes, quotaBytes, ratio, percent, fill, tone: quotaTone(ratio),
    freeBytes: Math.max(0, quotaBytes - usedBytes), overBytes: Math.max(0, usedBytes - quotaBytes),
  };
}

/** "Stockage : 120,5 Gio sur 500 Gio (24 %)", or "Stockage : 120,5 Gio utilisés (illimité)". */
export function quotaSentence(s: QuotaSummary): string {
  const used = formatBytes(s.usedBytes);
  return s.unlimited ? t('member.quota.sentenceUnlimited', { used }) : t('member.quota.sentence', { used, total: formatBytes(s.quotaBytes), percent: s.percent });
}

/** The ring around the avatar: only for a quota known and limited. */
export function quotaRing(q: QuotaInfo | null | undefined): (QuotaSummary & { label: string }) | null {
  if (!q || isUnlimited(q)) return null;
  const s = quotaSummary(q);
  return { ...s, label: quotaSentence(s) };
}

/** A title's share of the quota (of what is used, when unlimited), 0–100. */
export function sizeShare(sizeBytes: number, s: QuotaSummary | null): number {
  const base = !s ? 0 : s.unlimited ? s.usedBytes : s.quotaBytes;
  if (!(base > 0) || !(sizeBytes > 0)) return 0;
  return Math.min(100, (sizeBytes / base) * 100);
}

/**
 * A line of parts ("Film · 14,2 Gio · …") that wraps only between them, never inside a figure
 * and its unit, and never with a "·" opening a line (no-break spaces there).
 */
export const joinLine = (parts: readonly string[]): string => parts.map((p) => p.replace(/(\d) /g, '$1 ')).join(' · ');

// ---- a title, a season

export const nodeItems = (n: MediaNode): MediaUsageDto[] => (n.kind === 'title' ? [n.item] : n.items);
export const nodeTitle = (n: MediaNode): string => (n.kind === 'title' ? n.item.Title : n.title);
export const nodeSize = (n: MediaNode): number => (n.kind === 'title' ? n.item.SizeBytes || 0 : n.sizeBytes);
export const nodeItemId = (n: MediaNode): string | undefined => (n.kind === 'title' ? n.item.JellyfinItemId : n.jellyfinItemId);
export const nodePoster = (n: MediaNode): string | undefined => (n.kind === 'title' ? n.item.PosterPath : n.posterPath);
/** The title holding a request (a notification's ?focus=): its key; null when none does. */
export function nodeOfRequest(nodes: readonly MediaNode[], requestId: string | null | undefined): string | null {
  if (!requestId) return null;
  return nodes.find((n) => nodeItems(n).some((i) => i.RequestId === requestId))?.key ?? null;
}
/** Seasons as the member counts them ("Toute la série" is one). */
export const seasonCount = (n: Extract<MediaNode, { kind: 'series' }>): number => n.seasons.filter((s) => s.number >= 0).length || 1;
/** The most owners among the parts (a count, never who). */
export const ownerCount = (items: readonly MediaUsageDto[]): number => Math.max(0, ...items.map((i) => i.OwnerCount || 0));

const time = (iso: string | null | undefined): number | null => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

/** The soonest expiry among the parts not being deleted (ms), or null. */
export function soonestExpiry(items: readonly MediaUsageDto[]): number | null {
  let soonest: number | null = null;
  for (const i of items) {
    if (i.DeletionRequestedAt) continue;
    const at = time(i.ExpiresAt);
    if (at !== null && (soonest === null || at < soonest)) soonest = at;
  }
  return soonest;
}

/** When it leaves the library: the deletion asked for all of it, else the soonest expiry; null when neither. */
export function leavesAt(items: readonly MediaUsageDto[]): number | null {
  const state = nodeState(items);
  if (state.flagged) return time(state.deletionAt) ?? 0;
  return soonestExpiry(items);
}

/** Below this many days an expiry is a warning (an amber pill); later, a word in the line. */
export const EXPIRY_SOON_DAYS = 14;

export function expiryLevel(atMs: number | null, nowMs: number): 'soon' | 'later' | null {
  if (atMs === null) return null;
  return atMs - nowMs < EXPIRY_SOON_DAYS * 86_400_000 ? 'soon' : 'later';
}

/** A short time left: "86 j", "5 h", "12 min"; "moins d'une minute" at the very end. */
export function shortCountdown(atMs: number, nowMs: number): string {
  const p = countdownParts(atMs, nowMs);
  if (!p) return t('member.myMedia.time.now');
  if (p.days > 0) return t('member.myMedia.time.days', { d: p.days });
  if (p.hours > 0) return t('member.myMedia.time.hours', { h: p.hours });
  return p.minutes > 0 ? t('member.myMedia.time.minutes', { m: p.minutes }) : t('member.myMedia.time.now');
}

/** Who else owns it, in the line ("rien qu'à toi", "partagée avec 2 autres membres"); French agrees with the noun. */
export function ownersText(count: number, gender: 'm' | 'f'): string | null {
  const o = ownersKind(count);
  if (o.kind === 'none') return null;
  if (o.kind === 'onlyYou') return t('member.myMedia.owners.onlyYou');
  return t(gender === 'f' ? 'member.myMedia.owners.sharedF' : 'member.myMedia.owners.sharedM', { count: o.others });
}

/** Partial deletions in a series: how many of its seasons are flagged while the rest is not. */
export function flaggedSeasons(n: Extract<MediaNode, { kind: 'series' }>): number {
  if (nodeState(n.items).flagged) return 0;
  return n.seasons.filter((s) => nodeState(s.items).flagged).length;
}

/**
 * The dim line under a title: its kind, its size (on a phone, where it has no column of its
 * own), the seasons of a series, its owners, and a far expiry (a near one is a pill).
 */
export function nodeSubtitle(n: MediaNode, o: { withSize: boolean; nowMs: number }): string {
  const parts: string[] = [];
  if (o.withSize) parts.push(formatBytes(nodeSize(n)));
  const items = nodeItems(n);
  if (n.kind === 'title') {
    const shelf = n.item.Shelf;
    // A brick's medium without a shelf: its library's name.
    if (!shelf && n.item.Library) parts.push(n.item.Library);
    else {
      parts.push(t(n.item.MediaType === 'tv' ? 'member.myMedia.kind.series'
        : shelf === 'documentary' ? 'member.myMedia.kind.documentary' : shelf === 'standup' ? 'member.myMedia.kind.standup'
          : shelf === 'short' ? 'member.myMedia.kind.short' : 'member.myMedia.kind.movie'));
    }
  } else {
    parts.push(t('member.myMedia.kind.series'), t('member.myMedia.seasons', { count: seasonCount(n) }));
  }
  const owners = ownersText(ownerCount(items), n.kind === 'series' ? 'f' : 'm');
  if (owners) parts.push(owners);
  const expiry = nodeState(items).flagged ? null : soonestExpiry(items);
  if (expiryLevel(expiry, o.nowMs) === 'later') parts.push(t('member.myMedia.expiresInShort', { time: shortCountdown(expiry!, o.nowMs) }));
  return joinLine(parts);
}

/** The same for a season: its episodes, size (phone), owners, a far expiry. */
export function seasonSubtitle(s: MediaSeason, o: { withSize: boolean; nowMs: number }): string {
  const parts: string[] = [];
  if (o.withSize) parts.push(formatBytes(s.sizeBytes));
  if (s.episodes.length) parts.push(t('member.myMedia.episodes', { count: s.episodes.length }));
  const owners = ownersText(s.ownerCount, 'f');
  if (owners) parts.push(owners);
  const expiry = nodeState(s.items).flagged ? null : soonestExpiry(s.items);
  if (expiryLevel(expiry, o.nowMs) === 'later') parts.push(t('member.myMedia.expiresInShort', { time: shortCountdown(expiry!, o.nowMs) }));
  return joinLine(parts);
}

// ---- the list: what it shows, in which order

export type MediaFilter = 'all' | 'movie' | 'tv';
export type MediaSort = 'size' | 'expiry' | 'title';

export const MEDIA_FILTERS: readonly MediaFilter[] = ['all', 'movie', 'tv'];
export const MEDIA_SORTS: readonly MediaSort[] = ['size', 'expiry', 'title'];

/** From the address: anything unknown is the default (everything; the largest first, to free space). */
export const parseMediaFilter = (v: unknown): MediaFilter => (v === 'movie' || v === 'tv' ? v : 'all');
export const parseMediaSort = (v: unknown): MediaSort => (v === 'expiry' || v === 'title' ? v : 'size');

const matches = (n: MediaNode, f: MediaFilter) => f === 'all' || (f === 'tv' ? n.kind === 'series' : n.kind === 'title');

export function filterCounts(nodes: readonly MediaNode[]): Record<MediaFilter, number> {
  return { all: nodes.length, movie: nodes.filter((n) => matches(n, 'movie')).length, tv: nodes.filter((n) => matches(n, 'tv')).length };
}

export const filterNodes = (nodes: readonly MediaNode[], f: MediaFilter): MediaNode[] => nodes.filter((n) => matches(n, f));

/** A new list in this order: size (largest first), expiry (what leaves first; never last), title (A to Z). */
export function sortNodes(nodes: readonly MediaNode[], sort: MediaSort, lang: string = locale()): MediaNode[] {
  const byTitle = (a: MediaNode, b: MediaNode) => nodeTitle(a).localeCompare(nodeTitle(b), lang, { sensitivity: 'base' });
  const list = [...nodes];
  if (sort === 'title') return list.sort(byTitle);
  if (sort === 'size') return list.sort((a, b) => nodeSize(b) - nodeSize(a) || byTitle(a, b));
  const at = new Map(list.map((n) => [n, leavesAt(nodeItems(n))] as const));
  return list.sort((a, b) => {
    const x = at.get(a) ?? null;
    const y = at.get(b) ?? null;
    if (x === null || y === null) return x === y ? byTitle(a, b) : x === null ? 1 : -1;
    return x - y || byTitle(a, b);
  });
}

/** Titles (not being deleted) whose ownership lapses within `days`. */
export function expiringCount(nodes: readonly MediaNode[], nowMs: number, days = 30): number {
  return nodes.filter((n) => {
    const items = nodeItems(n);
    if (nodeState(items).flagged) return false;
    const at = soonestExpiry(items);
    return at !== null && at - nowMs <= days * 86_400_000;
  }).length;
}

/** The line under the quota: room left (or beyond), how many titles, how many expire within 30 days. */
export function quotaCaption(s: QuotaSummary | null, nodes: readonly MediaNode[], nowMs: number): string {
  const parts: string[] = [];
  if (s && !s.unlimited) {
    parts.push(s.overBytes > 0 ? t('member.quota.over', { size: formatBytes(s.overBytes) }) : t('member.quota.free', { size: formatBytes(s.freeBytes) }));
  }
  parts.push(t('member.quota.titles', { count: nodes.length }));
  const expiring = expiringCount(nodes, nowMs);
  if (expiring > 0) parts.push(t('member.quota.expiring', { count: expiring }));
  return joinLine(parts);
}
