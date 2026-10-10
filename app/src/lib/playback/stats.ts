// « Statistiques de lecture » (jellyfin-web's playback data, src/components/playerstats/playerstats.js; asked 20/10/2026
// with the rest of its parity): how the video reaches the device, what the server does to it and why, and what the file
// is. The player reads the state it has (the controller's, the <video> element's on the web) and, while the panel is
// open, the member's own session every few seconds (GET /Sessions?deviceId=: Jellyfin gives a member their own
// sessions, its TranscodingInfo included). Pure: ui/player/StatsPanel.tsx draws it.

import { num, t } from '@/i18n';
import { formatBytesDecimal } from '../jellycrowd/quota';
import type { MediaSourceInfo, PlayMethod } from '../jellyfin/types';
import type { FullSource, FullStream } from '../mediaInfo';

/** What Jellyfin says of a session's conversion (MediaBrowser.Model.Session.TranscodingInfo). */
export interface TranscodingInfo {
  AudioCodec?: string | null;
  VideoCodec?: string | null;
  Container?: string | null;
  IsVideoDirect?: boolean;
  IsAudioDirect?: boolean;
  Bitrate?: number | null;
  Framerate?: number | null;
  CompletionPercentage?: number | null;
  Width?: number | null;
  Height?: number | null;
  AudioChannels?: number | null;
  TranscodeReasons?: string[] | null;
}

/** The parts of a session (SessionInfoDto) the panel reads. */
export interface SessionInfo {
  Id?: string;
  DeviceId?: string;
  NowPlayingItem?: { Id?: string } | null;
  TranscodingInfo?: TranscodingInfo | null;
  PlayState?: { PlayMethod?: PlayMethod | string | null } | null;
}

export interface StatsInput {
  method: PlayMethod | null;
  delivery: 'file' | 'hls' | null;
  /** The source as PlaybackInfo answered it. */
  source: MediaSourceInfo | null;
  audio: number | null;
  subtitle: number;
  /** This device's session, as Jellyfin last answered (null before, or for another video). */
  session: SessionInfo | null;
  /** The player's size and the picture it receives, in pixels. */
  player?: { width: number; height: number } | null;
  picture?: { width: number; height: number } | null;
  /** The web's <video>: pictures dropped of all those shown. */
  frames?: { dropped: number; total: number } | null;
  /** Seconds already loaded ahead of the position. */
  ahead?: number | null;
}

export interface StatsRow {
  label: string;
  value: string;
}

export interface StatsSection {
  key: 'playback' | 'conversion' | 'original';
  title: string;
  rows: StatsRow[];
}

/** Why Jellyfin converts (TranscodeReason), in words; jellyfin-web translates them the same way. */
const REASONS = [
  'ContainerNotSupported', 'VideoCodecNotSupported', 'AudioCodecNotSupported', 'SubtitleCodecNotSupported', 'AudioIsExternal',
  'SecondaryAudioNotSupported', 'VideoProfileNotSupported', 'VideoLevelNotSupported', 'VideoResolutionNotSupported',
  'VideoBitDepthNotSupported', 'VideoFramerateNotSupported', 'RefFramesNotSupported', 'AnamorphicVideoNotSupported',
  'InterlacedVideoNotSupported', 'AudioChannelsNotSupported', 'AudioProfileNotSupported', 'AudioSampleRateNotSupported',
  'AudioBitDepthNotSupported', 'ContainerBitrateExceedsLimit', 'VideoBitrateNotSupported', 'AudioBitrateNotSupported',
  'UnknownVideoStreamInfo', 'UnknownAudioStreamInfo', 'DirectPlayError', 'VideoRangeTypeNotSupported', 'VideoCodecTagNotSupported',
  'StreamCountExceedsLimit',
] as const;

export function reasonText(reason: string): string {
  return (REASONS as readonly string[]).includes(reason) ? t(`player.stats.reasons.${reason}` as 'player.stats.reasons.ContainerNotSupported') : reason;
}

/** "8,4 Mb/s", "640 kb/s". */
export function bitrateText(bps: number): string {
  return bps >= 1_000_000
    ? t('player.stats.mbps', { value: num(bps / 1_000_000, { maximumFractionDigits: 1 }) })
    : t('player.stats.kbps', { value: num(Math.floor(bps / 1000)) });
}

const size = (w: number | null | undefined, h: number | null | undefined) => (w && h ? `${num(w)} × ${num(h)}` : null);
const joined = (parts: (string | null | undefined | false)[]) => parts.filter((p): p is string => !!p).join(' · ');

function methodText(method: PlayMethod | null): string {
  return method ? t(`player.stats.methods.${method}` as 'player.stats.methods.DirectPlay') : t('player.stats.unknown');
}

export function playbackStats(o: StatsInput): StatsSection[] {
  const sections: StatsSection[] = [];
  const playback: StatsRow[] = [{ label: t('player.stats.method'), value: methodText(o.method) }];
  if (o.delivery) playback.push({ label: t('player.stats.delivery'), value: t(o.delivery === 'hls' ? 'player.stats.hls' : 'player.stats.file') });
  const player = size(o.player?.width, o.player?.height);
  if (player) playback.push({ label: t('player.stats.player'), value: player });
  const picture = size(o.picture?.width, o.picture?.height);
  if (picture) playback.push({ label: t('player.stats.picture'), value: picture });
  if (o.frames && o.frames.total > 0) {
    playback.push({ label: t('player.stats.dropped'), value: t('player.stats.droppedValue', { dropped: num(o.frames.dropped), total: num(o.frames.total) }) });
  }
  if (o.ahead != null && Number.isFinite(o.ahead)) playback.push({ label: t('player.stats.ahead'), value: t('player.stats.seconds', { value: num(Math.max(0, Math.round(o.ahead))) }) });
  sections.push({ key: 'playback', title: t('player.stats.playback'), rows: playback });

  // What the server does: a conversion (or only a change of container), as its session says.
  const info = o.session?.TranscodingInfo;
  if (info && o.method && o.method !== 'DirectPlay') {
    const rows: StatsRow[] = [];
    const video = info.VideoCodec ? (info.IsVideoDirect ? t('player.stats.direct', { codec: info.VideoCodec.toUpperCase() }) : info.VideoCodec.toUpperCase()) : null;
    const audio = info.AudioCodec ? (info.IsAudioDirect ? t('player.stats.direct', { codec: info.AudioCodec.toUpperCase() }) : info.AudioCodec.toUpperCase()) : null;
    if (video) rows.push({ label: t('player.stats.video'), value: joined([video, !info.IsVideoDirect && size(info.Width, info.Height)]) });
    if (audio) rows.push({ label: t('player.stats.audio'), value: joined([audio, !info.IsAudioDirect && info.AudioChannels ? t('player.stats.channels', { count: info.AudioChannels }) : null]) });
    if (info.Container) rows.push({ label: t('player.stats.container'), value: info.Container });
    if (info.Bitrate) rows.push({ label: t('player.stats.bitrate'), value: bitrateText(info.Bitrate) });
    const progress = [
      info.CompletionPercentage ? `${num(info.CompletionPercentage, { maximumFractionDigits: 1 })} %` : null,
      info.Framerate ? t('player.stats.fps', { value: num(info.Framerate, { maximumFractionDigits: 1 }) }) : null,
    ];
    if (progress.some(Boolean)) rows.push({ label: t('player.stats.progress'), value: joined(progress) });
    for (const reason of info.TranscodeReasons ?? []) rows.push({ label: t('player.stats.reason'), value: reasonText(reason) });
    if (rows.length) sections.push({ key: 'conversion', title: t(o.method === 'Transcode' ? 'player.stats.conversion' : 'player.stats.remux'), rows });
  }

  // The file as it is on the server.
  const source = o.source as FullSource | null;
  if (source) {
    const rows: StatsRow[] = [];
    const file = joined([source.Container, source.Size ? formatBytesDecimal(source.Size) : null, source.Bitrate ? bitrateText(source.Bitrate) : null]);
    if (file) rows.push({ label: t('player.stats.file'), value: file });
    const streams = (source.MediaStreams ?? []) as FullStream[];
    const video = streams.find((s) => s.Type === 'Video');
    if (video) {
      rows.push({ label: t('player.stats.video'), value: joined([
        video.Codec?.toUpperCase(), video.Profile, size(video.Width, video.Height), video.VideoRangeType && video.VideoRangeType !== 'SDR' ? video.VideoRangeType : null,
        video.ReferenceFrameRate ? t('player.stats.fps', { value: num(video.ReferenceFrameRate, { maximumFractionDigits: 3 }) }) : null,
        video.BitRate ? bitrateText(video.BitRate) : null,
      ]) });
    }
    const audio = streams.find((s) => s.Type === 'Audio' && s.Index === o.audio);
    if (audio) {
      rows.push({ label: t('player.stats.audio'), value: joined([
        audio.Codec?.toUpperCase(), audio.Profile, audio.ChannelLayout ?? (audio.Channels ? t('player.stats.channels', { count: audio.Channels }) : null),
        audio.SampleRate ? t('player.stats.khz', { value: num(audio.SampleRate / 1000, { maximumFractionDigits: 1 }) }) : null,
        audio.BitRate ? bitrateText(audio.BitRate) : null, audio.Language,
      ]) });
    }
    const subtitle = streams.find((s) => s.Type === 'Subtitle' && s.Index === o.subtitle);
    if (subtitle) rows.push({ label: t('player.stats.subtitles'), value: joined([subtitle.Codec?.toUpperCase(), subtitle.Language, subtitle.IsExternal ? t('player.stats.external') : null]) });
    if (rows.length) sections.push({ key: 'original', title: t('player.stats.original'), rows });
  }
  return sections;
}

/** This device's session for the video playing, among the member's sessions Jellyfin answered. */
export function sessionFor(sessions: readonly SessionInfo[], deviceId: string, itemId: string | null): SessionInfo | null {
  const mine = sessions.filter((s) => s.DeviceId === deviceId);
  return mine.find((s) => !!itemId && s.NowPlayingItem?.Id?.replace(/-/g, '').toLowerCase() === itemId.replace(/-/g, '').toLowerCase()) ?? mine[0] ?? null;
}
