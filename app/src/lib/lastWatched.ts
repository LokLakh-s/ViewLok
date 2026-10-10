// Where a series picks up, and with which tracks (asked 21/11/2026, after a member's « ça ne commence pas à l'épisode
// sur lequel nous avons terminé… parfois ça spoile et il faut revenir 7/10 épisodes en arrière. Pareil pour les sous
// titres / audio »): after the episode last watched, as on Netflix.
//
// Jellyfin's Next Up follows the furthest episode marked seen instead (12.1: NextUpService, the played episodes by
// season and episode descending; EnableRewatching adds the next *seen* episode after the latest, which would also
// offer an episode seen ahead). A series seen further once and watched again, or an episode seen ahead, sent the play
// button there. Its answer is still taken when nothing was watched yet, and when the episode last watched ends the
// series.
//
// "Watched": seen, or begun (a position kept, past Jellyfin's 5 %), and dated. Jellyfin dates an episode at each start
// (SessionManager.OnPlaybackStart), a quick look included: a look that kept no position, at an episode not seen, does
// not count. Specials (season 0) are left out, as Jellyfin's Next Up does. Dates within a minute are one moment (a
// season marked seen at once): the furthest of them is the last watched.
//
// Its tracks: Jellyfin remembers them per episode (Remember*Selections); a new episode started from a page, another
// day, took the account's languages. It now takes those of the episode last watched (lib/playback/controller.ts),
// unless its own were chosen later. Within one sitting the player hands them over itself (handoff).
//
// Tested in test/last-watched.test.ts.

import { api } from './jellyfin/api';
import type { JellyfinClient } from './jellyfin/client';
import type { BaseItem, MediaStream } from './jellyfin/types';
import { NO_SUBTITLE } from './playback/stream';

/** Dates this close are one moment: the furthest episode among them is the one last watched. */
export const SAME_MOMENT_MS = 60_000;
/** A series' episodes last played, asked to find its last watched (quick looks and specials among them left out). */
export const LAST_PLAYED_OF_SERIES = 12;
/** The member's episodes last played, every series, for the home's "À suivre". */
export const LAST_PLAYED_FOR_HOME = 80;

type Signal = AbortSignal | undefined;

function playedAt(e: BaseItem): number | null {
  const at = e.UserData?.LastPlayedDate ? Date.parse(e.UserData.LastPlayedDate) : NaN;
  return Number.isFinite(at) ? at : null;
}

/** Begun and not finished: a position kept. */
export function halfSeen(e: BaseItem): boolean {
  return e.UserData?.Played !== true && (e.UserData?.PlaybackPositionTicks ?? 0) > 0;
}

function watched(e: BaseItem): boolean {
  return e.Type === 'Episode' && e.ParentIndexNumber !== 0 && playedAt(e) !== null && (e.UserData?.Played === true || halfSeen(e));
}

const further = (a: BaseItem, b: BaseItem) =>
  (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) || (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0);

/** The episode last watched among these (one series'); null: none. */
export function lastWatched(episodes: readonly BaseItem[]): BaseItem | null {
  const seen = episodes.filter(watched);
  if (!seen.length) return null;
  const latest = Math.max(...seen.map((e) => playedAt(e)!));
  return seen.filter((e) => playedAt(e)! >= latest - SAME_MOMENT_MS).reduce((a, b) => (further(b, a) > 0 ? b : a));
}

/** Each series' episode last watched, the series watched latest first. */
export function lastWatchedBySeries(episodes: readonly BaseItem[]): BaseItem[] {
  const bySeries = new Map<string, BaseItem[]>();
  for (const e of episodes) {
    if (!e.SeriesId) continue;
    const list = bySeries.get(e.SeriesId);
    if (list) list.push(e);
    else bySeries.set(e.SeriesId, [e]);
  }
  return [...bySeries.values()].flatMap((list) => lastWatched(list) ?? []).sort((a, b) => playedAt(b)! - playedAt(a)!);
}

/** `next` comes right after `last` in its season (a double episode's end counted). */
export function comesRightAfter(last: BaseItem, next: BaseItem): boolean {
  return !!last.SeriesId && last.SeriesId === next.SeriesId && last.ParentIndexNumber === next.ParentIndexNumber
    && last.IndexNumber !== undefined && next.IndexNumber === (last.IndexNumberEnd ?? last.IndexNumber) + 1;
}

/**
 * What follows `last`: itself when begun; else Jellyfin's next episode when it is the one right after (no call), else
 * the episode after it in the series' order (GET /Shows/{id}/Episodes?startItemId=). Jellyfin's when the series ends
 * there, or the call fails.
 */
async function after(c: JellyfinClient, last: BaseItem, jellyfinNext: BaseItem | null, signal: Signal): Promise<BaseItem | null> {
  if (halfSeen(last)) return last;
  if (jellyfinNext && comesRightAfter(last, jellyfinNext)) return jellyfinNext;
  try {
    const following = await api.episodesFrom(c, last.SeriesId!, last.Id, 2, signal);
    return following.Items.find((e) => e.Id !== last.Id) ?? jellyfinNext;
  } catch (e) {
    if (signal?.aborted) throw e;
    return jellyfinNext;
  }
}

/** A series' next episode, half seen or not (its page's play button, a card's): after the episode last watched. */
export async function seriesNext(c: JellyfinClient, seriesId: string, signal?: Signal): Promise<BaseItem | null> {
  const [recent, jellyfin] = await Promise.all([
    api.lastPlayedEpisodes(c, LAST_PLAYED_OF_SERIES, signal, seriesId).then((r) => r.Items, () => [] as BaseItem[]),
    api.nextUp(c, 1, signal, seriesId).then((r) => r.Items[0] ?? null, () => null),
  ]);
  const last = lastWatched(recent);
  return last ? after(c, last, jellyfin, signal) : jellyfin;
}

/**
 * The home's "À suivre": the next episode of each series watched within `windowDays`, the latest first, as many as
 * `limit`; one half seen is left to "Reprendre", as Jellyfin's row leaves it. The series Jellyfin lists that the
 * episodes last played do not reach (watched longer ago) follow, as Jellyfin has them.
 */
export async function homeNextUp(c: JellyfinClient, limit: number, now: number, windowDays: number, signal?: Signal): Promise<BaseItem[]> {
  const [recent, jellyfin] = await Promise.all([
    api.lastPlayedEpisodes(c, LAST_PLAYED_FOR_HOME, signal).then((r) => r.Items, (e: unknown) => {
      if (signal?.aborted) throw e;
      return null;
    }),
    api.nextUp(c, limit, signal).then((r) => r.Items, (e: unknown) => {
      if (signal?.aborted) throw e;
      return null;
    }),
  ]);
  if (recent === null) {
    if (jellyfin === null) throw new Error('next up: nothing answered');
    return jellyfin;
  }
  const jellyfinBySeries = new Map((jellyfin ?? []).flatMap((e) => (e.SeriesId ? [[e.SeriesId, e] as const] : [])));
  const since = now - windowDays * 86_400_000;
  const lasts = lastWatchedBySeries(recent).filter((e) => playedAt(e)! >= since);
  // A few more than the row holds: some end their series, or are half seen.
  const picked = await Promise.all(lasts.slice(0, limit + 8).map((last) => after(c, last, jellyfinBySeries.get(last.SeriesId!) ?? null, signal)));
  const reached = new Set(lasts.map((e) => e.SeriesId));
  const ours = picked.filter((e): e is BaseItem => !!e && !halfSeen(e));
  const older = (jellyfin ?? []).filter((e) => !reached.has(e.SeriesId));
  return [...ours, ...older].slice(0, limit);
}

/** The tracks of an episode as the player carries them to the next one. */
export interface LastTracks {
  streams: MediaStream[];
  audio: number | null;
  subtitle: number;
}

/**
 * The tracks chosen in the series' episode last watched, for this episode (its menus' choices, as Jellyfin remembers
 * them per episode: GET /Items/{id} answers them as its defaults); null when this episode's own were chosen later, or
 * none is known.
 */
export async function lastWatchedTracks(c: JellyfinClient, episode: BaseItem, signal?: Signal): Promise<LastTracks | null> {
  if (episode.Type !== 'Episode' || !episode.SeriesId) return null;
  const recent = await api.lastPlayedEpisodes(c, LAST_PLAYED_OF_SERIES, signal, episode.SeriesId);
  const before = lastWatched(recent.Items.filter((e) => e.Id !== episode.Id));
  if (!before) return null;
  // Its own choice, when it was watched after (a quick look does not count, as above).
  if (watched(episode) && playedAt(episode)! >= playedAt(before)!) return null;
  const source = (await api.item(c, before.Id, signal)).MediaSources?.[0];
  if (!source?.MediaStreams?.length) return null;
  return { streams: source.MediaStreams, audio: source.DefaultAudioStreamIndex ?? null, subtitle: source.DefaultSubtitleStreamIndex ?? NO_SUBTITLE };
}
