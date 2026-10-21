// Watching without the network in the Android app (asked 21/10/2026, "Hors-ligne Android"): a film or an episode
// downloaded into the app, played by ViewLok's own player. Decided by the administrator the same day: the ORIGINAL
// file (all its languages and subtitles; the phone said able to read it first), the rules of « Télécharger » (the right
// per account, the files a day and the speed, gateway/src/downloads/), kept 30 DAYS after it arrived, and for a series
// an episode, a season, or "the next 3 episodes by themselves" (on Wi-Fi: the unwatched ones kept ahead, the finished
// ones erased).
//
// This file: the rules, pure (test/offline.test.ts). The files: modules/lokview-media (OfflineFiles.kt); the downloads
// and the screen's state: store.ts.

import type { BaseItem, MediaStream, UserConfiguration } from '../jellyfin/types';

/** How long a copy stays once it arrived. */
export const KEEP_DAYS = 30;
/** The episodes of a series kept ahead, when the member asks for it. */
export const AHEAD = 3;
const DAY = 86_400_000;

/** A text subtitle track kept with the copy, extracted by Jellyfin to a file of its own. */
export interface OfflineSubtitle {
  /** Its index among the source's streams (the player's choice names it). */
  index: number;
  /** Relative to the offline folder. */
  path: string;
  format: 'vtt' | 'ass';
}

/** Where the member is in a copy, kept on the phone, sent to the server once it answers. */
export interface OfflinePosition {
  ticks: number;
  played: boolean;
  /** When it was watched. */
  at: string;
  /** Sent to the server already. */
  synced: boolean;
}

export type CopyState = 'queued' | 'downloading' | 'waiting' | 'done' | 'failed';

/** One film or episode kept on the phone (its record: items/<id>/copy.json). */
export interface OfflineCopy {
  itemId: string;
  /** The item as Jellyfin gave it (its source and streams, chapters, the series' names): what the player needs offline. */
  item: BaseItem;
  /** The member's languages and subtitle mode then (their account's): the tracks chosen offline as online. */
  config?: UserConfiguration | null;
  /** Chosen by the member, or kept ahead for a series ("the next 3"). */
  origin: 'manual' | 'ahead';
  /** The video file, relative to the offline folder. */
  file: string;
  /** Its size as the server says it (bytes), when it says. */
  size: number | null;
  subtitles: OfflineSubtitle[];
  /** Its picture (the episode's still, the film's poster), relative; null when there is none. */
  image: string | null;
  /** Android's download carrying the file, while it runs. */
  downloadId: number | null;
  state: CopyState;
  /** Why it failed (a code: no_right, daily_limit, unplayable, no_space, network, server). */
  error?: string | null;
  addedAt: string;
  /** When the file was complete: the 30 days run from then. */
  doneAt: string | null;
  position: OfflinePosition | null;
}

const ID = /^[0-9a-f]{32}$/i;
/** An item id safe to name a folder with (Jellyfin's: 32 hex digits, with or without dashes). */
export const safeId = (id: string): string | null => {
  const bare = id.replace(/-/g, '');
  return ID.test(bare) ? bare.toLowerCase() : null;
};

export const folderOf = (itemId: string) => `items/${safeId(itemId) ?? 'invalid'}`;
export const recordPath = (itemId: string) => `${folderOf(itemId)}/copy.json`;

/** The video file's name, after the source's container ("mkv", "mov,mp4,m4a…" → "mov"). */
export function videoPath(itemId: string, container: string | null | undefined): string {
  const ext = (container ?? '').split(',')[0]!.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return `${folderOf(itemId)}/video.${ext}`;
}

/** The text tracks worth keeping, and their format: ASS and SSA as they are (the player draws them), the rest as WebVTT. */
export function subtitleTracks(streams: readonly MediaStream[] | null | undefined): { index: number; format: 'vtt' | 'ass' }[] {
  return (streams ?? [])
    .filter((s) => s.Type === 'Subtitle' && s.IsTextSubtitleStream !== false && s.SupportsExternalStream !== false)
    .map((s) => ({ index: s.Index, format: /^(ass|ssa)$/i.test(s.Codec ?? '') ? 'ass' as const : 'vtt' as const }));
}

export const subtitlePath = (itemId: string, t: { index: number; format: 'vtt' | 'ass' }) => `${folderOf(itemId)}/sub-${t.index}.${t.format}`;

/** Jellyfin's address of a text track as a file (SubtitleController.GetSubtitle), server-relative. */
export const subtitleUrl = (itemId: string, mediaSourceId: string, t: { index: number; format: 'vtt' | 'ass' }) =>
  `/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${t.index}/0/Stream.${t.format}`;

/** When a copy goes: 30 days after it arrived (null while it has not). */
export function expiresAt(copy: Pick<OfflineCopy, 'doneAt'>): Date | null {
  return copy.doneAt ? new Date(Date.parse(copy.doneAt) + KEEP_DAYS * DAY) : null;
}

export function expired(copy: Pick<OfflineCopy, 'doneAt'>, now: number): boolean {
  const end = expiresAt(copy);
  return !!end && end.getTime() <= now;
}

/** Whole days left before a copy goes (0 on its last day), null while it has not arrived. */
export function daysLeft(copy: Pick<OfflineCopy, 'doneAt'>, now: number): number | null {
  const end = expiresAt(copy);
  return end ? Math.max(0, Math.floor((end.getTime() - now) / DAY)) : null;
}

/** What Android's DownloadManager says, as the copy's state, with its progress (0 to 1, null while unknown). */
export function stateOf(native: { state: string; bytes: number; total: number } | null, copy: Pick<OfflineCopy, 'size'>): { state: CopyState; progress: number | null } {
  if (!native) return { state: 'queued', progress: null };
  const total = native.total > 0 ? native.total : copy.size ?? 0;
  const progress = total > 0 ? Math.min(1, native.bytes / total) : null;
  switch (native.state) {
    case 'done': return { state: 'done', progress: 1 };
    case 'running': return { state: 'downloading', progress };
    // Paused by Android: waiting for the network, or for Wi-Fi.
    case 'paused': return { state: 'waiting', progress };
    case 'pending': return { state: 'queued', progress };
    default: return { state: 'failed', progress: null };
  }
}

/** An episode as the series' list gives it. */
export interface EpisodeRef {
  Id: string;
  IndexNumber?: number | null;
  ParentIndexNumber?: number | null;
  UserData?: { Played?: boolean } | null;
}

/**
 * "The next 3 episodes by themselves": in the series' order (specials left out), the 3 unwatched ones after the last
 * one watched (the first 3 unwatched when none is); a copy watched to the end on the phone counts as watched. Says
 * which to fetch, and which copies kept ahead to erase (watched, or no longer among the next 3); the member's own
 * copies are never erased.
 */
export function aheadPlan(episodes: readonly EpisodeRef[], copies: readonly Pick<OfflineCopy, 'itemId' | 'origin' | 'position'>[]): { fetch: string[]; drop: string[] } {
  const byId = new Map(copies.map((c) => [safeId(c.itemId), c]));
  const played = (e: EpisodeRef) => e.UserData?.Played === true || byId.get(safeId(e.Id))?.position?.played === true;
  const ordered = episodes
    .filter((e) => (e.ParentIndexNumber ?? 1) > 0)
    .slice()
    .sort((a, b) => (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) || (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0));
  let last = -1;
  ordered.forEach((e, i) => { if (played(e)) last = i; });
  const next = ordered.slice(last + 1).filter((e) => !played(e)).slice(0, AHEAD);
  const wanted = new Set(next.map((e) => safeId(e.Id)));
  const seriesIds = new Set(ordered.map((e) => safeId(e.Id)));
  return {
    fetch: next.filter((e) => !byId.has(safeId(e.Id))).map((e) => e.Id),
    drop: copies.filter((c) => c.origin === 'ahead' && seriesIds.has(safeId(c.itemId)) && !wanted.has(safeId(c.itemId))).map((c) => c.itemId),
  };
}

/** The positions to send to the server, the oldest first. */
export const unsynced = (copies: readonly OfflineCopy[]) =>
  copies.filter((c) => c.position && !c.position.synced).sort((a, b) => a.position!.at.localeCompare(b.position!.at));

/** What POST /UserItems/{id}/UserData gets for a position watched on the phone. */
export function userDataBody(p: OfflinePosition): { PlaybackPositionTicks: number; Played: boolean; LastPlayedDate: string } {
  return { PlaybackPositionTicks: p.played ? 0 : p.ticks, Played: p.played, LastPlayedDate: p.at };
}
