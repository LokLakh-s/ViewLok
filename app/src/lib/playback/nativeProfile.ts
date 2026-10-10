// The native app's device profile (Android): what ExoPlayer plays as it is, from the decoders the device has
// (modules/lokview-media: MediaCodecList), told to Jellyfin as the web's is (profile.ts). Beyond the browser:
//   - Matroska (most files), MOV and MPEG-TS played directly - ExoPlayer reads them;
//   - AC3, E-AC3, DTS and TrueHD sent as they are, and up to 6 channels then: the device's decoders, else the app's
//     own FFmpeg (Jellyfin's decoder for Media3, chosen 07/10/2026 so that every phone plays them without Jellyfin
//     converting them; an app whose FFmpeg did not load falls back to AAC made by Jellyfin);
//   - HLS in MPEG-TS, the video copied when the device decodes HEVC, else made H.264 (Jellyfin encodes nothing else
//     here). Not fMP4: Jellyfin's first fMP4 segment starts at a negative time, which ExoPlayer refuses ("Top bit
//     not zero", Media3 1.9.0, checked 05/10/2026) - jellyfin-androidtv asks for MPEG-TS too.
// Text subtitles come as WebVTT beside the video (the player draws them), PGS pictures as the file has them (pgs.ts, the
// screen draws them too, since 23/10/2026); other picture ones (VobSub…) are burned in.

import { brand } from '@/brand';
import type { Decoder } from '../../../modules/lokview-media';
import { MAX_STATIC_BITRATE, PGS_BESIDE, type DeviceProfile, type ProfileCondition } from './profile';

/** Android's profile numbers (MediaCodecInfo.CodecProfileLevel). */
const AVC_HIGH10 = 16;
const HEVC_MAIN10 = [2, 4096, 8192];
const AV1_MAIN10 = [2, 4096, 8192];

export interface NativeCaps {
  h264High10: boolean;
  hevc: boolean;
  hevcMain10: boolean;
  av1: boolean;
  av1Main10: boolean;
  vp8: boolean;
  vp9: boolean;
  audio: string[];
}

/** What the decoders say, in Jellyfin's codec names. */
export function nativeCaps(decoders: readonly Decoder[]): NativeCaps {
  const of = (type: string) => decoders.find((d) => d.type === type);
  const has = (type: string) => of(type) !== undefined;
  const takes = (type: string, profiles: number[]) => profiles.some((p) => of(type)?.profiles.includes(p) === true);
  const audio = ([
    ['audio/mp4a-latm', 'aac'], ['audio/mpeg', 'mp3'], ['audio/opus', 'opus'], ['audio/flac', 'flac'], ['audio/vorbis', 'vorbis'],
    ['audio/ac3', 'ac3'], ['audio/eac3', 'eac3'], ['audio/vnd.dts', 'dts'], ['audio/true-hd', 'truehd'], ['audio/alac', 'alac'],
  ] as const).filter(([type]) => has(type)).map(([, codec]) => codec);
  // AAC: ExoPlayer always has it (every Android device does).
  if (!audio.includes('aac')) audio.unshift('aac');
  return {
    h264High10: takes('video/avc', [AVC_HIGH10]),
    hevc: has('video/hevc'),
    hevcMain10: takes('video/hevc', HEVC_MAIN10),
    av1: has('video/av01'),
    av1Main10: takes('video/av01', AV1_MAIN10),
    vp8: has('video/x-vnd.on2.vp8'),
    vp9: has('video/x-vnd.on2.vp9'),
    audio,
  };
}

const cond = (Condition: ProfileCondition['Condition'], Property: string, Value: string): ProfileCondition =>
  ({ Condition, Property, Value, IsRequired: false });

export function buildNativeProfile(c: NativeCaps, o: { maxBitrate: number }): DeviceProfile {
  const video = ['h264', ...(c.hevc ? ['hevc'] : []), ...(c.vp9 ? ['vp9'] : []), ...(c.vp8 ? ['vp8'] : []), ...(c.av1 ? ['av1'] : [])];
  const surround = c.audio.some((a) => ['ac3', 'eac3', 'dts', 'truehd'].includes(a));
  const codecs: DeviceProfile['CodecProfiles'] = [{
    Type: 'Video', Codec: 'h264', Conditions: [
      cond('EqualsAny', 'VideoProfile', `high|main|baseline|constrained baseline${c.h264High10 ? '|high 10' : ''}`),
      cond('LessThanEqual', 'VideoBitDepth', c.h264High10 ? '10' : '8'),
      cond('LessThanEqual', 'VideoLevel', '52'),
    ],
  }];
  if (c.hevc) {
    codecs.push({ Type: 'Video', Codec: 'hevc', Conditions: [
      cond('EqualsAny', 'VideoProfile', c.hevcMain10 ? 'main|main 10' : 'main'),
      cond('LessThanEqual', 'VideoBitDepth', c.hevcMain10 ? '10' : '8'),
    ] });
  }
  if (c.av1) codecs.push({ Type: 'Video', Codec: 'av1', Conditions: [cond('LessThanEqual', 'VideoBitDepth', c.av1Main10 ? '10' : '8')] });
  // Copied into the HLS stream as they are: what the device decodes and MPEG-TS carries.
  const hlsAudio = c.audio.filter((a) => ['aac', 'mp3', 'ac3', 'eac3'].includes(a)).join(',');
  return {
    Name: `${brand.name} Android`,
    MaxStreamingBitrate: o.maxBitrate,
    MaxStaticBitrate: MAX_STATIC_BITRATE,
    DirectPlayProfiles: [{ Container: 'mkv,mp4,m4v,mov,webm,ts', Type: 'Video', VideoCodec: video.join(','), AudioCodec: c.audio.join(',') }],
    TranscodingProfiles: [{
      Container: 'ts', Type: 'Video', Protocol: 'hls', Context: 'Streaming', VideoCodec: [...(c.hevc ? ['hevc'] : []), 'h264'].join(','),
      AudioCodec: hlsAudio, MaxAudioChannels: surround ? '6' : '2', MinSegments: 1, BreakOnNonKeyFrames: true,
    }],
    ContainerProfiles: [],
    CodecProfiles: codecs,
    SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }, PGS_BESIDE],
    ResponseProfiles: [{ Type: 'Video', Container: 'm4v', MimeType: 'video/mp4' }],
  };
}
