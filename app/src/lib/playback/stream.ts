// Asking Jellyfin how to play an item (POST /Items/{id}/PlaybackInfo), and reading its
// answer: the file as it is (direct play) or an HLS stream it makes (transcode or
// remux), and how the chosen subtitles arrive. docs/SPIKE-LECTURE-WEB.md, §4 and §6.

import type { MediaSourceInfo, MediaStream, PlaybackInfoResponse, PlayMethod } from '../jellyfin/types';
import type { DeviceProfile } from './profile';

/** "No subtitles", said explicitly: otherwise Jellyfin picks one itself (pitfall 3). */
export const NO_SUBTITLE = -1;

export interface PlaybackRequest {
  userId: string;
  /** Required for the stream indexes to count (pitfall 2); a film's or an episode's own id. */
  mediaSourceId: string;
  audioIndex: number | null;
  /** A subtitle stream's index, or NO_SUBTITLE. */
  subtitleIndex: number;
  startTicks: number;
  maxBitrate: number;
  profile: DeviceProfile;
  /** False forces an HLS stream (a remux at least): see needsAudioRemux. */
  enableDirectPlay: boolean;
  /**
   * A live TV channel ("TV en direct"): Jellyfin opens its stream (AutoOpenLiveStream, as jellyfin-web asks) and
   * answers with it; no source is named (the channel's own is the tuner's) and no start, a live stream has none.
   */
  live?: boolean;
}

export function playbackInfoBody(r: PlaybackRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    UserId: r.userId,
    ...(r.live ? {} : { MediaSourceId: r.mediaSourceId, StartTimeTicks: Math.max(0, Math.floor(r.startTicks)) }),
    SubtitleStreamIndex: r.subtitleIndex,
    MaxStreamingBitrate: r.maxBitrate,
    AutoOpenLiveStream: r.live === true,
    DeviceProfile: r.profile,
  };
  if (r.audioIndex !== null) body.AudioStreamIndex = r.audioIndex;
  if (!r.enableDirectPlay) body.EnableDirectPlay = false;
  // Live: always the HLS stream Jellyfin makes (18/10/2026: offered TF1's tuner stream as it is, Firefox played
  // nothing - a browser cannot read raw HLS by <video src>).
  if (r.live) Object.assign(body, { EnableDirectPlay: false, EnableDirectStream: false });
  return body;
}

/**
 * A server URL (relative or absolute) with the token as `ApiKey`: <video>, <track> and
 * hls.js cannot send headers, and Jellyfin 12.1 refuses `api_key` on HLS (pitfall 10).
 */
export function withApiKey(url: string, token: string): string {
  const absolute = /^https?:\/\//i.test(url);
  const u = new URL(url, 'http://relative.invalid');
  for (const key of [...u.searchParams.keys()]) {
    if (key.toLowerCase() === 'api_key' || key.toLowerCase() === 'apikey') u.searchParams.delete(key);
  }
  u.searchParams.set('ApiKey', token);
  return absolute ? u.toString() : `${u.pathname}${u.search}`;
}

const join = (server: string, path: string) => `${server.replace(/\/+$/, '')}${path.startsWith('/') ? '' : '/'}${path}`;

/** The file as it is: /Videos/{id}/stream.{container}?static=true… (as jellyfin-web builds it). */
export function directPlayUrl(o: { server: string; itemId: string; source: MediaSourceInfo; deviceId: string; token: string }): string {
  const container = (o.source.Container ?? '').toLowerCase().replace(/[^a-z0-9,]/g, '');
  const q = new URLSearchParams({ static: 'true', mediaSourceId: o.source.Id, deviceId: o.deviceId });
  if (o.source.ETag) q.set('Tag', o.source.ETag);
  if (o.source.LiveStreamId) q.set('LiveStreamId', o.source.LiveStreamId);
  q.set('ApiKey', o.token);
  return join(o.server, `/Videos/${encodeURIComponent(o.itemId)}/stream${container ? `.${container}` : ''}?${q}`);
}

export const audioStreams = (source: MediaSourceInfo) =>
  (source.MediaStreams ?? []).filter((s) => s.Type === 'Audio' && !s.IsExternal).sort((a, b) => a.Index - b.Index);

/**
 * Whether the audio track asks for an HLS remux: a player given the file chooses its track
 * itself, whatever Jellyfin was asked. A browser plays the first one (pitfall 7); Android's
 * ExoPlayer, the one flagged default (French releases flag their French track, often second:
 * the original language was never heard, 06/12/2026). So the file goes as it is only when the
 * track wanted is the first one and no other is flagged default. The remux copies the
 * streams, it costs the server little.
 */
export function needsAudioRemux(source: MediaSourceInfo | undefined, audioIndex: number | null): boolean {
  if (!source || audioIndex === null) return false;
  const audio = audioStreams(source);
  const first = audio[0];
  if (!first) return false;
  return first.Index !== audioIndex || audio.some((s) => s.IsDefault && s.Index !== audioIndex);
}

export type SubtitlePlan =
  /** WebVTT beside the video: a <track>. */
  | { kind: 'external'; index: number; url: string; stream: MediaStream }
  /** In the picture of the HLS stream. */
  | { kind: 'burnedIn'; index: number; stream: MediaStream }
  | null;

export interface StreamPlan {
  playSessionId: string;
  source: MediaSourceInfo;
  method: PlayMethod;
  /** 'file': <video src>; 'hls': an HLS playlist. */
  delivery: 'file' | 'hls';
  url: string;
  subtitle: SubtitlePlan;
}

export interface PlanContext {
  server: string;
  itemId: string;
  mediaSourceId: string;
  deviceId: string;
  token: string;
  subtitleIndex: number;
}

/** How a subtitle stream arrives in an answer of PlaybackInfo. */
export function subtitlePlan(source: MediaSourceInfo, index: number, ctx: Pick<PlanContext, 'server' | 'token'>, transcoding: boolean): SubtitlePlan {
  if (index < 0) return null;
  const stream = (source.MediaStreams ?? []).find((s) => s.Index === index && s.Type === 'Subtitle');
  if (!stream) return null;
  if (stream.DeliveryMethod === 'External' && stream.DeliveryUrl) {
    return { kind: 'external', index, url: join(ctx.server, withApiKey(stream.DeliveryUrl, ctx.token)), stream };
  }
  return transcoding ? { kind: 'burnedIn', index, stream } : null;
}

/**
 * Jellyfin's answer, as something to play: the file itself when it can be played
 * directly, else the HLS stream Jellyfin prepared; null when it offers neither.
 */
export function planStream(res: PlaybackInfoResponse, ctx: PlanContext): StreamPlan | null {
  const sources = res.MediaSources ?? [];
  const source = sources.find((s) => s.Id === ctx.mediaSourceId) ?? sources[0];
  if (!source || !res.PlaySessionId) return null;
  const base = { playSessionId: res.PlaySessionId, source };
  if (source.SupportsDirectPlay) {
    return { ...base, method: 'DirectPlay', delivery: 'file', url: directPlayUrl({ ...ctx, source }), subtitle: subtitlePlan(source, ctx.subtitleIndex, ctx, false) };
  }
  if (source.SupportsTranscoding !== false && source.TranscodingUrl) {
    return {
      ...base, method: 'Transcode', delivery: 'hls',
      url: join(ctx.server, withApiKey(source.TranscodingUrl, ctx.token)),
      subtitle: subtitlePlan(source, ctx.subtitleIndex, ctx, true),
    };
  }
  if (source.SupportsDirectStream) {
    return { ...base, method: 'DirectStream', delivery: 'file', url: directPlayUrl({ ...ctx, source }), subtitle: subtitlePlan(source, ctx.subtitleIndex, ctx, false) };
  }
  return null;
}

/**
 * Whether choosing another subtitle needs a new stream from Jellyfin: yes to remove or
 * replace subtitles burned in the picture, or to show ones that cannot be a <track>.
 */
export function subtitleNeedsNewStream(current: SubtitlePlan, source: MediaSourceInfo, index: number): boolean {
  if (current?.kind === 'burnedIn') return true;
  if (index < 0) return false;
  const stream = (source.MediaStreams ?? []).find((s) => s.Index === index && s.Type === 'Subtitle');
  return !(stream?.DeliveryMethod === 'External' && stream.DeliveryUrl);
}
