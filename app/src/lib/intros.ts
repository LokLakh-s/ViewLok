// The intros the server plays before a film or a series' first episode (asked 29/12/2026; gateway/src/intros/): videos
// the administrator sent, played by every app before the player opens (ui/player/IntroStage), never when a
// playback resumes, nor on a live channel, together, or past the first place of a play queue. Pure, tested
// (test/intros.test.ts); the screen around it asks the server once a minute at most.
//
// Jellyfin's own intros (trailers, the member's cinema mode on this device) are something else: the player asks
// Jellyfin for them (ui/player/Player.tsx).

import type { BaseItem } from './jellyfin/types';
import type { JellyCrowdClient } from './jellycrowd/client';

/** One video that plays (GET Settings/LocalIntros). */
export interface IntroDto {
  Id: string;
  Type: string;
  /** Its length in seconds; absent when the administrator's browser could not read it. */
  DurationSeconds?: number | null;
}

/** GET Settings/LocalIntros: the switches, and the videos that play in their order. */
export interface LocalIntrosDto {
  /** On, and at least one video plays. */
  Enabled: boolean;
  OnMovies: boolean;
  OnFirstEpisode: boolean;
  /** No "Passer" while one plays. */
  NonSkippable: boolean;
  /** One of them at random; otherwise all, in their order. */
  RandomizeSingle: boolean;
  Intros: IntroDto[];
}

/** Where the playback starts: what keeps the intros away. */
export interface PlaybackStart {
  startSeconds: number;
  live: boolean;
  together: boolean;
  /** The place in a play queue; null: none. */
  queueAt: number | null;
}

/** Whether a playback that starts so may have intros at all (before the item is known). */
export const introsMayPlay = (start: PlaybackStart) => !(start.startSeconds > 0) && !start.live && !start.together && !(start.queueAt !== null && start.queueAt > 0);

/** Whether the item is one the switches give intros to: a film, or the first episode of the first season. */
export function introsFit(settings: LocalIntrosDto, item: Pick<BaseItem, 'Type' | 'ParentIndexNumber' | 'IndexNumber'>): boolean {
  if (item.Type === 'Movie') return settings.OnMovies;
  if (item.Type === 'Episode') return settings.OnFirstEpisode && item.ParentIndexNumber === 1 && item.IndexNumber === 1;
  return false;
}

/** The intros to play before `item`, in order; empty: straight to it. `random` picks the one (tests give theirs). */
export function introsBefore(settings: LocalIntrosDto | null | undefined, item: Pick<BaseItem, 'Type' | 'ParentIndexNumber' | 'IndexNumber'> | null | undefined,
  start: PlaybackStart, random: () => number = Math.random): IntroDto[] {
  if (!settings?.Enabled || !item || !introsMayPlay(start) || !introsFit(settings, item)) return [];
  const all = (settings.Intros ?? []).filter((x) => typeof x.Id === 'string' && x.Id);
  if (!all.length) return [];
  if (!settings.RandomizeSingle) return all;
  return [all[Math.min(all.length - 1, Math.floor(random() * all.length))]!];
}

/** A video's address on the server (`base`: its API, lib/config.ts gatewayUrl). */
export const introUrl = (base: string, id: string) => `${base}/Intros/File/${encodeURIComponent(id)}`;

/** An intro that has not moved for this long is passed: none can be skipped by hand when locked. */
export const INTRO_STALL_MS = 8000;

/**
 * Watches one intro: told its position (seconds) at each tick, says when it has not moved for INTRO_STALL_MS (its start
 * included). `now` null: not counted (the page is hidden), and the count starts over.
 */
export function introStalled(): (position: number, now: number | null) => boolean {
  let last = -1;
  let since: number | null = null;
  return (position, now) => {
    if (now === null || since === null || position !== last) {
      last = position;
      since = now;
      return false;
    }
    return now - since >= INTRO_STALL_MS;
  };
}

/** The switches as last read, for a minute: an episode after another does not ask again. */
let kept: { at: number; value: LocalIntrosDto | null } | null = null;
const KEEP_MS = 60_000;

/** GET Settings/LocalIntros (anyone), at most once a minute; null: it could not be read (then no intro). */
export async function loadLocalIntros(c: JellyCrowdClient, now = Date.now(), signal?: AbortSignal): Promise<LocalIntrosDto | null> {
  if (kept && now - kept.at < KEEP_MS) return kept.value;
  const value = await c.get<LocalIntrosDto>('/Settings/LocalIntros', undefined, signal).catch(() => null);
  kept = { at: now, value };
  return value;
}

/** Forgets the switches read (the administrator changed them, a test). */
export function forgetLocalIntros(): void {
  kept = null;
}
