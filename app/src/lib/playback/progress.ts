// What the player tells Jellyfin while it plays (POST /Sessions/Playing, …/Progress,
// …/Stopped): the server shows the session, keeps the position (Reprendre), marks the
// title seen at the end, and stops its ffmpeg on Stopped (spike §4: without it, a
// transcode was still running 7 minutes later).

import type { PlayMethod } from '../jellyfin/types';
import { volumeLevel } from './volume';

/** Jellyfin counts time in ticks: 10,000,000 per second. */
export const TICKS_PER_SECOND = 10_000_000;

/** Progress is reported this often while a video is open (and on pause, seek, track change). */
export const PROGRESS_INTERVAL_MS = 10_000;

export const toTicks = (seconds: number): number =>
  Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * TICKS_PER_SECOND) : 0;

export const toSeconds = (ticks: number | null | undefined): number => (ticks && ticks > 0 ? ticks / TICKS_PER_SECOND : 0);

/** One play session: what PlaybackInfo answered, and where the player is. */
export interface PlaybackSnapshot {
  itemId: string;
  mediaSourceId: string;
  playSessionId: string;
  playMethod: PlayMethod;
  positionSeconds: number;
  paused: boolean;
  muted: boolean;
  /** 0–1, as the media element has it. */
  volume: number;
  audioIndex: number | null;
  /** -1: none. */
  subtitleIndex: number;
  /** A live TV channel's stream (PlaybackInfo opened it): named in every report, Stopped closes it on the server. */
  liveStreamId?: string | null;
}

function common(s: PlaybackSnapshot) {
  return {
    ItemId: s.itemId,
    MediaSourceId: s.mediaSourceId,
    PlaySessionId: s.playSessionId,
    PositionTicks: toTicks(s.positionSeconds),
    ...(s.liveStreamId ? { LiveStreamId: s.liveStreamId } : {}),
  };
}

function state(s: PlaybackSnapshot) {
  return {
    ...common(s),
    PlayMethod: s.playMethod,
    // Live: no going back nor forward.
    CanSeek: !s.liveStreamId,
    IsPaused: s.paused,
    IsMuted: s.muted,
    VolumeLevel: volumeLevel(s.volume),
    ...(s.audioIndex !== null ? { AudioStreamIndex: s.audioIndex } : {}),
    SubtitleStreamIndex: s.subtitleIndex,
    RepeatMode: 'RepeatNone',
  };
}

/** POST /Sessions/Playing: a play session starts (also after a change of stream). */
export const playingPayload = (s: PlaybackSnapshot) => state(s);

/** POST /Sessions/Playing/Progress */
export const progressPayload = (s: PlaybackSnapshot) => state(s);

/** POST /Sessions/Playing/Stopped; `failed` when an error ended it. */
export function stoppedPayload(s: PlaybackSnapshot, failed = false) {
  return { ...common(s), ...(failed ? { Failed: true } : {}) };
}
