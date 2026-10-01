// Playback of every member, whatever their app, from Jellyfin's session list: the WebSocket
// "Sessions" messages (after SessionsStart), or GET /Sessions while the socket is down.
// Jellyfin 12.1 has no playback start/stop message on the socket; each snapshot lists the
// sessions with what they play (NowPlayingItem) and where (PlayState) - verified with an API
// key and another account playing (docs/sortie-jellycrowd/README.md, « Vérifications »).
//
// Comparing two snapshots gives the events JellyCrowd got from Jellyfin's session manager
// (PlaybackStart, PlaybackProgress, PlaybackStopped), per session. The time watched follows
// JellyCrowd's history (JC/Services/PlaybackHistoryEntryPoint.cs): at each update, the time
// since the previous one is added unless the playback is now paused (:109-112, :125-128),
// each gap capped at 5 min (:27, :213-222).
//
// Each event also says how the stream reaches the app (PlayState.PlayMethod, TranscodingInfo):
// for the gateway's log, so that a playback that fails or converts for no reason can be traced
// to its app, version, tracks and Jellyfin's reasons. A change of it is reported at once.

import { normalizeId } from '../jellyfin.js';

export const MAX_GAP_MS = 5 * 60_000;

export interface PlaybackItem {
  id: string;
  type: string;
  name: string;
  /** Episodes. */
  seriesId: string | null;
  seriesName: string | null;
  season: number | null;
  episode: number | null;
  /** The item's length (NowPlayingItem.RunTimeTicks), when Jellyfin says. */
  runTimeTicks?: number | null;
}

/** How a playback reaches its app, as Jellyfin's session last said. */
export interface PlaybackStream {
  /** DirectPlay, DirectStream or Transcode; null until Jellyfin says. */
  method: string | null;
  mediaSourceId: string | null;
  audioStreamIndex: number | null;
  subtitleStreamIndex: number | null;
  /** While Jellyfin converts: why (TranscodeReasons) and into what. */
  transcode: {
    reasons: string[];
    video: string | null;
    audio: string | null;
    container: string | null;
    videoDirect: boolean;
    audioDirect: boolean;
    /** The hardware acceleration in use (nvenc, vaapi…), or null. */
    hardware: string | null;
  } | null;
}

export interface PlaybackEvent {
  kind: 'playback-started' | 'playback-progress' | 'playback-stopped';
  /** ISO 8601 UTC. */
  at: string;
  sessionId: string;
  userId: string;
  userName: string;
  client: string;
  deviceId: string;
  deviceName: string;
  /** The app's version (ApplicationVersion). */
  appVersion: string;
  item: PlaybackItem;
  stream: PlaybackStream;
  /** A progress sent because the stream changed (another method, track or reason). */
  streamChanged: boolean;
  /** Start of this playback (ISO 8601 UTC). */
  startedAt: string;
  positionTicks: number | null;
  paused: boolean;
  /** Time counted as watched since the previous event of this playback. */
  watchedMs: number;
  /** Time counted as watched since the start. */
  totalWatchedMs: number;
}

interface Playing {
  sessionId: string;
  userId: string;
  userName: string;
  client: string;
  deviceId: string;
  deviceName: string;
  appVersion: string;
  item: PlaybackItem;
  stream: PlaybackStream;
  startedAt: number;
  lastTickAt: number;
  lastEmitAt: number;
  positionTicks: number | null;
  paused: boolean;
  totalMs: number;
  sinceEmitMs: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null);

function readStream(state: Record<string, unknown>, info: unknown): PlaybackStream {
  const t = isObject(info) ? info : null;
  return {
    method: strOrNull(state.PlayMethod),
    mediaSourceId: strOrNull(state.MediaSourceId),
    audioStreamIndex: int(state.AudioStreamIndex),
    subtitleStreamIndex: int(state.SubtitleStreamIndex),
    transcode: t ? {
      reasons: Array.isArray(t.TranscodeReasons) ? t.TranscodeReasons.filter((r): r is string => typeof r === 'string')
        : typeof t.TranscodeReasons === 'string' && t.TranscodeReasons ? t.TranscodeReasons.split(/\s*,\s*/) : [],
      video: strOrNull(t.VideoCodec),
      audio: strOrNull(t.AudioCodec),
      container: strOrNull(t.Container),
      videoDirect: t.IsVideoDirect === true,
      audioDirect: t.IsAudioDirect === true,
      hardware: strOrNull(t.HardwareAccelerationType),
    } : null,
  };
}

const streamKey = (s: PlaybackStream) => JSON.stringify(s);

/** What a session plays, or null when it plays nothing (or belongs to no user). */
function readSession(s: unknown) {
  if (!isObject(s) || typeof s.Id !== 'string') return null;
  const userId = typeof s.UserId === 'string' ? normalizeId(s.UserId) : null;
  const now = s.NowPlayingItem;
  if (!userId || userId === '00000000000000000000000000000000' || !isObject(now) || typeof now.Id !== 'string') return null;
  const itemId = normalizeId(now.Id) ?? now.Id;
  const state = isObject(s.PlayState) ? s.PlayState : {};
  const series = typeof now.SeriesId === 'string' ? normalizeId(now.SeriesId) : null;
  return {
    sessionId: s.Id,
    userId,
    userName: str(s.UserName),
    client: str(s.Client),
    deviceId: str(s.DeviceId),
    deviceName: str(s.DeviceName),
    appVersion: str(s.ApplicationVersion),
    item: {
      id: itemId,
      type: str(now.Type),
      name: str(now.Name),
      seriesId: series,
      seriesName: series ? str(now.SeriesName) || null : null,
      season: series ? int(now.ParentIndexNumber) : null,
      episode: series ? int(now.IndexNumber) : null,
      runTimeTicks: int(now.RunTimeTicks),
    },
    stream: readStream(state, s.TranscodingInfo),
    positionTicks: int(state.PositionTicks),
    paused: state.IsPaused === true,
  };
}

export interface PlaybackTrackerOptions {
  now?: () => number;
  /** A progress event at most this often per playback, unless the pause state changes (default 60 s). */
  progressEveryMs?: number;
}

export class PlaybackTracker {
  private readonly playing = new Map<string, Playing>();
  private readonly now: () => number;
  private readonly progressEveryMs: number;

  constructor(options: PlaybackTrackerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.progressEveryMs = options.progressEveryMs ?? 60_000;
  }

  /** The playbacks in progress, by session. */
  get active(): number {
    return this.playing.size;
  }

  private event(kind: PlaybackEvent['kind'], p: Playing, at: number, streamChanged = false): PlaybackEvent {
    const watchedMs = p.sinceEmitMs;
    p.sinceEmitMs = 0;
    p.lastEmitAt = at;
    return {
      kind,
      at: new Date(at).toISOString(),
      sessionId: p.sessionId,
      userId: p.userId,
      userName: p.userName,
      client: p.client,
      deviceId: p.deviceId,
      deviceName: p.deviceName,
      appVersion: p.appVersion,
      item: { ...p.item },
      stream: { ...p.stream, transcode: p.stream.transcode ? { ...p.stream.transcode, reasons: [...p.stream.transcode.reasons] } : null },
      streamChanged,
      startedAt: new Date(p.startedAt).toISOString(),
      positionTicks: p.positionTicks,
      paused: p.paused,
      watchedMs,
      totalWatchedMs: p.totalMs,
    };
  }

  /** Adds the time since the last update, unless the playback is now paused. */
  private tick(p: Playing, paused: boolean, at: number): void {
    if (!paused) {
      const gap = Math.min(Math.max(0, at - p.lastTickAt), MAX_GAP_MS);
      p.totalMs += gap;
      p.sinceEmitMs += gap;
    }
    p.lastTickAt = at;
  }

  /**
   * One snapshot of every session (the Data of a "Sessions" message, or GET /Sessions):
   * resolves with the events since the previous one.
   */
  update(sessions: unknown): PlaybackEvent[] {
    const at = this.now();
    const events: PlaybackEvent[] = [];
    const seen = new Set<string>();
    for (const raw of Array.isArray(sessions) ? sessions : []) {
      const cur = readSession(raw);
      if (!cur) continue;
      seen.add(cur.sessionId);
      const prev = this.playing.get(cur.sessionId);
      if (prev && prev.item.id === cur.item.id && prev.userId === cur.userId) {
        this.tick(prev, cur.paused, at);
        const pauseChanged = prev.paused !== cur.paused;
        const streamChanged = streamKey(prev.stream) !== streamKey(cur.stream);
        prev.paused = cur.paused;
        prev.positionTicks = cur.positionTicks;
        prev.stream = cur.stream;
        prev.appVersion = cur.appVersion || prev.appVersion;
        if (pauseChanged || streamChanged || at - prev.lastEmitAt >= this.progressEveryMs) {
          events.push(this.event('playback-progress', prev, at, streamChanged));
        }
        continue;
      }
      if (prev) {
        // Another title on the same session: the previous one stopped, in the state it was last seen.
        this.tick(prev, prev.paused, at);
        events.push(this.event('playback-stopped', prev, at));
      }
      const started: Playing = { ...cur, startedAt: at, lastTickAt: at, lastEmitAt: at, totalMs: 0, sinceEmitMs: 0 };
      this.playing.set(cur.sessionId, started);
      events.push(this.event('playback-started', started, at));
    }
    // A session that plays nothing any more, or is gone: its playback stopped.
    for (const [sessionId, prev] of this.playing) {
      if (seen.has(sessionId)) continue;
      this.tick(prev, prev.paused, at);
      this.playing.delete(sessionId);
      events.push(this.event('playback-stopped', prev, at));
    }
    return events;
  }
}

/** What the gateway's log says of a playback event: who, with which app, what, and how it streams. */
export function playbackFacts(e: PlaybackEvent) {
  const { item, stream } = e;
  return {
    user: e.userName,
    app: { client: e.client, version: e.appVersion, device: e.deviceName },
    item: {
      id: item.id,
      type: item.type,
      name: item.seriesName ? `${item.seriesName} S${item.season ?? '?'}E${item.episode ?? '?'} ${item.name}` : item.name,
    },
    method: stream.method,
    ...(stream.transcode ? { transcode: stream.transcode } : {}),
    audio: stream.audioStreamIndex,
    subtitle: stream.subtitleStreamIndex,
    positionMin: e.positionTicks === null ? null : Math.round(e.positionTicks / 6e6) / 100,
    watchedMin: Math.round(e.totalWatchedMs / 600) / 100,
  };
}
