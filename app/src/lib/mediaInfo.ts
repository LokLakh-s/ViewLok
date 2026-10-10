// What "Informations du média" lists, as jellyfin-web 12.1 does (src/components/itemMediaInfo/itemMediaInfo.js): a
// version's facts (its path for an administrator only), then each stream's, in the same order and with the same
// conditions. Pure: the dialog (ui/item/MediaInfoDialog.tsx) draws them.

import { t } from '@/i18n';
import { formatBytes } from './jellycrowd/quota';
import type { MediaSourceInfo, MediaStream } from './jellyfin/types';

export type Fact = [label: string, value: string];

/** The fields jellyfin-web's dialog reads, beyond those of our MediaStream type. */
export type FullStream = MediaStream & Partial<{
  CodecTag: string; IsAVC: boolean; Level: number; AspectRatio: string; IsAnamorphic: boolean; IsInterlaced: boolean;
  BitRate: number; SampleRate: number; VideoRange: string; VideoRangeType: string; VideoDoViTitle: string; ColorSpace: string;
  ColorTransfer: string; ColorPrimaries: string; PixelFormat: string; RefFrames: number; Rotation: number; NalLengthSize: string;
}>;
export type FullSource = MediaSourceInfo & Partial<{ Name: string; Formats: string[]; Path: string; Size: number; Timestamp: string }>;

const STREAM_ORDER = ['Video', 'Audio', 'Subtitle', 'EmbeddedImage', 'Lyric'];
const yes = (v: boolean | undefined) => t(v ? 'media.info.yes' : 'media.info.no');

export function sourceFacts(source: FullSource, admin: boolean): Fact[] {
  const out: Fact[] = [];
  if (source.Container) out.push([t('media.info.container'), source.Container]);
  if (source.Formats?.length) out.push([t('media.info.format'), source.Formats.join(',')]);
  if (source.Path && admin) out.push([t('media.info.path'), source.Path]);
  if (source.Size) out.push([t('media.info.size'), formatBytes(source.Size)]);
  return out;
}

export function streamFacts(s: FullStream, source: FullSource): Fact[] {
  const out: Fact[] = [];
  const add = (key: string, value: unknown) => out.push([t(`media.info.${key}` as 'media.info.title'), String(value)]);
  const video = s.Type === 'Video';
  if (s.DisplayTitle) add('title', s.DisplayTitle);
  if (s.Language && !video) add('language', s.Language);
  if (s.Codec) add('codec', s.Codec.toUpperCase());
  if (s.CodecTag) add('codecTag', s.CodecTag);
  if (s.IsAVC != null) out.push(['AVC', yes(s.IsAVC)]);
  if (s.Profile) add('profile', s.Profile);
  if (s.Level && s.Level > 0) add('level', s.Level);
  if (s.Width || s.Height) add('resolution', `${s.Width}x${s.Height}`);
  if (s.AspectRatio && s.Codec !== 'mjpeg') add('aspectRatio', s.AspectRatio);
  if (video) {
    if (s.IsAnamorphic != null) add('anamorphic', yes(s.IsAnamorphic));
    add('interlaced', yes(s.IsInterlaced));
  }
  if (s.ReferenceFrameRate && video) add('framerate', s.ReferenceFrameRate);
  if (s.ChannelLayout) add('layout', s.ChannelLayout);
  if (s.Channels) add('channels', `${s.Channels} ch`);
  if (s.BitRate) add('bitrate', `${Math.floor(s.BitRate / 1000)} kbps`);
  if (s.SampleRate) add('sampleRate', `${s.SampleRate} Hz`);
  if (s.BitDepth) add('bitDepth', `${s.BitDepth} bit`);
  if (s.VideoRange && video) add('videoRange', s.VideoRange);
  if (s.VideoRangeType && video) add('videoRangeType', s.VideoRangeType);
  if (s.VideoDoViTitle) add('doViTitle', s.VideoDoViTitle);
  if (s.ColorSpace) add('colorSpace', s.ColorSpace);
  if (s.ColorTransfer) add('colorTransfer', s.ColorTransfer);
  if (s.ColorPrimaries) add('colorPrimaries', s.ColorPrimaries);
  if (s.PixelFormat) add('pixelFormat', s.PixelFormat);
  if (s.RefFrames) add('refFrames', s.RefFrames);
  if (s.Rotation && video) add('rotation', s.Rotation);
  if (s.NalLengthSize) out.push(['NAL', String(s.NalLengthSize)]);
  if (s.Type === 'Subtitle' || s.Type === 'Audio') {
    add('default', yes(s.IsDefault));
    add('forced', yes(s.IsForced));
    add('external', yes(s.IsExternal));
  }
  if (video && source.Timestamp) add('timestamp', source.Timestamp);
  return out;
}

/** The streams shown, video first then audio, subtitles…, each kind in its order; data streams left out. */
export function shownStreams(streams: readonly MediaStream[]): MediaStream[] {
  const rank = (s: MediaStream) => { const i = STREAM_ORDER.indexOf(String(s.Type)); return i === -1 ? STREAM_ORDER.length : i; };
  return streams.filter((s) => s.Type !== 'Data').slice().sort((a, b) => rank(a) - rank(b) || a.Index - b.Index);
}
