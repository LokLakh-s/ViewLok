// What this browser can play, asked of the browser itself, and the DeviceProfile that
// tells Jellyfin so (docs/SPIKE-LECTURE-WEB.md §3). Without a profile, Jellyfin answers
// "direct play" even for files the browser cannot read (pitfall 1).
//
// Direct play goes through <video src>, so canPlayType answers for it; the rest is HLS, played by
// hls.js through Media Source Extensions (MediaSource.isTypeSupported answers for it), or by the
// browser itself where it reads HLS (Safari).

import { brand } from '@/brand';

/** The types asked of the browser. */
export const PROBES = {
  h264: 'video/mp4; codecs="avc1.640028"',
  h264High10: 'video/mp4; codecs="avc1.6E0028"',
  hevc: 'video/mp4; codecs="hvc1.1.6.L120.90"',
  hevcMain10: 'video/mp4; codecs="hvc1.2.4.L120.90"',
  av1: 'video/mp4; codecs="av01.0.08M.08"',
  av1Main10: 'video/mp4; codecs="av01.0.08M.10"',
  vp8: 'video/webm; codecs="vp8"',
  vp9: 'video/webm; codecs="vp9"',
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  mp3: 'audio/mpeg',
  opus: 'audio/webm; codecs="opus"',
  vorbis: 'audio/webm; codecs="vorbis"',
  flac: 'audio/mp4; codecs="flac"',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
} as const;

export type Probe = keyof typeof PROBES;

/**
 * The video hls.js may be given in fMP4 segments, asked of MSE (jellyfin-web asks canPlayType the same
 * questions; MSE is what hls.js uses). AV1 as jellyfin-web asks it: level 5.3, 8 and 10 bits.
 */
export const MSE_PROBES = {
  hevc: 'video/mp4; codecs="hvc1.1.6.L120.90"',
  hevcMain10: 'video/mp4; codecs="hvc1.2.4.L120.90"',
  av1: 'video/mp4; codecs="av01.0.15M.08"',
  av1Main10: 'video/mp4; codecs="av01.0.15M.10"',
  vp9: 'video/mp4; codecs="vp09.00.10.08"',
} as const;

export type MseProbe = keyof typeof MSE_PROBES;

/** Dolby sound MSE may be given in fMP4 segments, copied as the file has it (Edge, Safari on a Mac). */
export const MSE_AUDIO_PROBES = {
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
} as const;

export type MseAudioProbe = keyof typeof MSE_AUDIO_PROBES;

/** hls.js turns the TS segments into fMP4 for MSE: what that needs (as hls.js checks it). */
export const HLS_MSE_TYPE = 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"';
export const NATIVE_HLS_TYPE = 'application/vnd.apple.mpegurl';
/** Apple's own HLS player with Dolby sound, as jellyfin-web asks it (browserDeviceProfile.js supportsAc3InHls). */
export const NATIVE_HLS_DOLBY_TYPE = 'application/vnd.apple.mpegurl; codecs="avc1.42E01E, ac-3"';

export interface BrowserCaps {
  /** What <video src> can play: canPlayType answered "probably" or "maybe". */
  play: Record<Probe, boolean>;
  /** Media Source Extensions (or Apple's ManagedMediaSource) take H.264/AAC: hls.js can play. */
  mse: boolean;
  /** <video> plays HLS by itself (Safari; recent Chrome says "maybe" too). */
  nativeHls: boolean;
  /** iPhone or iPad: Apple's own HLS player is preferred there. */
  appleMobile: boolean;
  /** What MSE takes in fMP4 besides H.264 (hls.js copies it in). */
  mseVideo: Record<MseProbe, boolean>;
  /** The Dolby sound MSE takes in fMP4. */
  mseAudio: Record<MseAudioProbe, boolean>;
  /** Apple's own HLS player says it plays Dolby sound. */
  nativeHlsDolby: boolean;
  /** Firefox's major version, else null (jellyfin-web's exceptions). */
  firefox: number | null;
  /** A phone or tablet's browser other than Safari (no AV1 there: slow software decoding, as jellyfin-web says). */
  mobile: boolean;
}

export interface MediaQuestions {
  canPlayType(type: string): string;
  /** MediaSource.isTypeSupported (or ManagedMediaSource's); absent without MSE. */
  isTypeSupported?: (type: string) => boolean;
  appleMobile: boolean;
  /** navigator.userAgent: Firefox's version, a phone. */
  userAgent?: string;
}

export function probeCaps(q: MediaQuestions): BrowserCaps {
  const can = (type: string) => {
    try { return q.canPlayType(type).replace(/no/, '') !== ''; } catch { return false; }
  };
  const play = {} as Record<Probe, boolean>;
  for (const key of Object.keys(PROBES) as Probe[]) play[key] = can(PROBES[key]);
  const supported = (type: string) => {
    try { return !!q.isTypeSupported?.(type); } catch { return false; }
  };
  const mse = supported(HLS_MSE_TYPE);
  const mseVideo = {} as Record<MseProbe, boolean>;
  for (const key of Object.keys(MSE_PROBES) as MseProbe[]) mseVideo[key] = mse && supported(MSE_PROBES[key]);
  const mseAudio = {} as Record<MseAudioProbe, boolean>;
  for (const key of Object.keys(MSE_AUDIO_PROBES) as MseAudioProbe[]) mseAudio[key] = mse && supported(MSE_AUDIO_PROBES[key]);
  const ua = q.userAgent ?? '';
  const firefox = /\bFirefox\/(\d+)/.exec(ua);
  return {
    play, mse, nativeHls: can(NATIVE_HLS_TYPE), appleMobile: q.appleMobile, mseVideo, mseAudio, nativeHlsDolby: can(NATIVE_HLS_DOLBY_TYPE),
    firefox: firefox ? Number(firefox[1]) : null,
    mobile: !q.appleMobile && /\b(Android|Mobile)\b/.test(ua),
  };
}

/** How an HLS stream will be played here; null: not at all. */
export type HlsEngine = 'hlsjs' | 'native';

/**
 * hls.js where Media Source Extensions exist (verified on Chrome, Chromium and Firefox),
 * else the browser's own HLS (older iPhones). On iPhone and iPad, Apple's own player is
 * preferred even when hls.js could run (ManagedMediaSource): it is the one iOS was made
 * for (fullscreen, AirPlay, battery).
 */
export function hlsEngine(caps: BrowserCaps): HlsEngine | null {
  if (caps.appleMobile && caps.nativeHls) return 'native';
  if (caps.mse) return 'hlsjs';
  return caps.nativeHls ? 'native' : null;
}

export interface ProfileCondition {
  Condition: 'Equals' | 'NotEquals' | 'LessThanEqual' | 'GreaterThanEqual' | 'EqualsAny';
  Property: string;
  Value: string;
  IsRequired: boolean;
}

export interface DeviceProfile {
  Name: string;
  MaxStreamingBitrate: number;
  MaxStaticBitrate: number;
  DirectPlayProfiles: { Container: string; Type: 'Video'; VideoCodec: string; AudioCodec: string }[];
  TranscodingProfiles: {
    Container: 'mp4' | 'ts'; Type: 'Video'; Protocol: 'hls'; Context: 'Streaming'; VideoCodec: string; AudioCodec: string;
    MaxAudioChannels: string; MinSegments: number; BreakOnNonKeyFrames: boolean;
  }[];
  ContainerProfiles: never[];
  CodecProfiles: { Type: 'Video'; Codec: string; Conditions: ProfileCondition[] }[];
  SubtitleProfiles: { Format: string; Method: 'External' | 'Encode' }[];
  ResponseProfiles: { Type: 'Video'; Container: string; MimeType: string }[];
}

/** Jellyfin's ceiling for a file served as it is (jellyfin-web's value). */
export const MAX_STATIC_BITRATE = 100_000_000;

const cond = (Condition: ProfileCondition['Condition'], Property: string, Value: string): ProfileCondition =>
  ({ Condition, Property, Value, IsRequired: false });

/**
 * `safe`: the stream every browser has played since 02/10/2026, asked again after one that did not play (the
 * controller): Apple's player in MPEG-TS and H.264, and the sound always made AAC.
 */
export function buildDeviceProfile(caps: BrowserCaps, o: { maxBitrate: number; hls: HlsEngine | null; safe?: boolean }): DeviceProfile {
  const p = caps.play;
  const pick = (pairs: [Probe, string][]) => pairs.filter(([k]) => p[k]).map(([, codec]) => codec);
  const mp4Video = pick([['h264', 'h264'], ['hevc', 'hevc'], ['av1', 'av1']]);
  const mp4Audio = pick([['aac', 'aac'], ['mp3', 'mp3'], ['opus', 'opus'], ['flac', 'flac'], ['ac3', 'ac3'], ['eac3', 'eac3']]);
  const webmVideo = pick([['vp8', 'vp8'], ['vp9', 'vp9'], ['av1', 'av1']]);
  const webmAudio = pick([['vorbis', 'vorbis'], ['opus', 'opus']]);

  const directPlay: DeviceProfile['DirectPlayProfiles'] = [];
  if (mp4Video.length) directPlay.push({ Container: 'mp4,m4v', Type: 'Video', VideoCodec: mp4Video.join(','), AudioCodec: mp4Audio.join(',') });
  if (webmVideo.length) directPlay.push({ Container: 'webm', Type: 'Video', VideoCodec: webmVideo.join(','), AudioCodec: webmAudio.join(',') });

  // What the browser says about 10 bits is trusted: at worst a needless transcode (spike §3).
  const codecs: DeviceProfile['CodecProfiles'] = [{
    Type: 'Video', Codec: 'h264', Conditions: [
      cond('EqualsAny', 'VideoProfile', `high|main|baseline|constrained baseline${p.h264High10 ? '|high 10' : ''}`),
      cond('LessThanEqual', 'VideoBitDepth', p.h264High10 ? '10' : '8'),
      cond('LessThanEqual', 'VideoLevel', '52'),
    ],
  }];
  // A conversion, as jellyfin-web 12.1 asks for one (src/scripts/browserDeviceProfile.js; its preferFmp4HlsContainer
  // is on by default in Firefox, Chrome, Edge and Safari): HLS in fMP4 segments, the video copied when this browser
  // decodes it through MSE (AV1, HEVC from Firefox 134, VP9; Jellyfin then only repackages it), else made H.264 (the
  // server encodes nothing else: AllowHevcEncoding and AllowAv1Encoding are off); MPEG-TS after it. Firefox 149
  // gets MPEG-TS only (its fMP4 is broken: bugzilla 2026875). Apple's own HLS player (iPhone, iPad) keeps MPEG-TS
  // and H.264, untried here in fMP4. Asked 02/10/2026: in Firefox, ViewLok had the HEVC made H.264 in MPEG-TS and
  // the picture froze 3-4 s on resuming a long pause; jellyfin-web, given it as it is in fMP4, did not.
  // Apple's own player (iPhone, iPad) in fMP4 too since 23/10/2026, as jellyfin-web asks it there (iOS 11 and later):
  // the HEVC and AV1 it decodes copied rather than made H.264 (TS cannot carry HEVC for it).
  const m = caps.mseVideo;
  const apple = o.hls === 'native' && caps.appleMobile && !o.safe;
  const fmp4 = (o.hls === 'hlsjs' && caps.firefox !== 149) || apple;
  const fmp4Video = apple ? [...(p.av1 && p.av1Main10 ? ['av1'] : []), ...(p.hevc ? ['hevc'] : []), 'h264'] : fmp4 ? [
    ...(m.av1 && m.av1Main10 && !caps.mobile ? ['av1'] : []),
    ...(m.hevc && (caps.firefox === null || caps.firefox >= 134) ? ['hevc'] : []),
    'h264',
    ...(m.vp9 ? ['vp9'] : []),
  ] : [];
  // Dolby sound (AC-3, E-AC-3: most files) copied into the fMP4 stream where it is decoded there, as jellyfin-web does
  // (23/10/2026): Apple's player when it says so, MSE where it takes them (Edge, Safari on a Mac). Up to 5.1 then, the
  // sound made AAC keeping its channels too; elsewhere stereo AAC.
  const dolby = o.safe || !fmp4 ? [] : apple
    ? (caps.nativeHlsDolby ? pick([['ac3', 'ac3'], ['eac3', 'eac3']]) : [])
    : [...(caps.mseAudio.ac3 ? ['ac3'] : []), ...(caps.mseAudio.eac3 ? ['eac3'] : [])];
  const hevc = p.hevc || fmp4Video.includes('hevc');
  const hevcMain10 = p.hevc ? p.hevcMain10 : m.hevcMain10;
  if (hevc) {
    codecs.push({ Type: 'Video', Codec: 'hevc', Conditions: [
      cond('EqualsAny', 'VideoProfile', hevcMain10 ? 'main|main 10' : 'main'),
      cond('LessThanEqual', 'VideoBitDepth', hevcMain10 ? '10' : '8'),
    ] });
  }
  if (p.av1 || fmp4Video.includes('av1')) codecs.push({ Type: 'Video', Codec: 'av1', Conditions: [cond('LessThanEqual', 'VideoBitDepth', p.av1Main10 || fmp4Video.includes('av1') ? '10' : '8')] });
  const hls = (Container: 'mp4' | 'ts', VideoCodec: string, audio: string[] = []) => ({
    Container, Type: 'Video' as const, Protocol: 'hls' as const, Context: 'Streaming' as const, VideoCodec, AudioCodec: ['aac', ...audio].join(','),
    MaxAudioChannels: audio.length ? '6' : '2', MinSegments: o.hls === 'native' ? 2 : 1, BreakOnNonKeyFrames: true,
  });

  return {
    Name: `${brand.name} web`,
    MaxStreamingBitrate: o.maxBitrate,
    MaxStaticBitrate: MAX_STATIC_BITRATE,
    DirectPlayProfiles: directPlay,
    // Stereo AAC otherwise, as jellyfin-web gets it here (-ac 2).
    TranscodingProfiles: o.hls ? [...(fmp4 ? [hls('mp4', fmp4Video.join(','), dolby)] : []), hls('ts', 'h264')] : [],
    ContainerProfiles: [],
    CodecProfiles: codecs,
    // Text subtitles as WebVTT beside the video; PGS pictures as the file has them, drawn by ViewLok (pgs.ts, 23/10/2026),
    // except where Apple's own full-screen player shows the subtitles (it draws text tracks only). Anything else
    // (VobSub…) is burned in.
    SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }, ...(caps.appleMobile ? [] : [PGS_BESIDE])],
    ResponseProfiles: [{ Type: 'Video', Container: 'm4v', MimeType: 'video/mp4' }],
  };
}

/** PGS subtitles beside the video, as the file has them: ViewLok draws them (pgs.ts). */
export const PGS_BESIDE = { Format: 'pgssub', Method: 'External' } as const;

/** The profile with PGS subtitles burned in again: after a track ViewLok could not read (the controller). */
export function withoutPictureSubtitles(profile: DeviceProfile): DeviceProfile {
  return { ...profile, SubtitleProfiles: profile.SubtitleProfiles.filter((s) => s.Format !== PGS_BESIDE.Format) };
}

/**
 * The profile with ASS and SSA subtitles as files beside the video, which ViewLok reads (ass.ts) and draws in the
 * member's style, rather than burned in with the file's own: "Mon style partout" (Réglages › Sous-titres, 21/10/2026).
 * Off: the profile as it is.
 */
export function withStyledSubtitlesAsText(profile: DeviceProfile, on: boolean): DeviceProfile {
  if (!on) return profile;
  return { ...profile, SubtitleProfiles: [...profile.SubtitleProfiles, { Format: 'ass', Method: 'External' }, { Format: 'ssa', Method: 'External' }] };
}

/**
 * The profile with the largest picture this device wants (its "Lecture" settings): a width condition on each video
 * codec, as jellyfin-web adds it (browserDeviceProfile.js, apphost.js); a larger video is then converted down. None
 * (null): the profile as it is.
 */
export function withMaxWidth(profile: DeviceProfile, maxWidth: number | null): DeviceProfile {
  if (!maxWidth) return profile;
  return {
    ...profile,
    CodecProfiles: profile.CodecProfiles.map((c) => ({ ...c, Conditions: [...c.Conditions, cond('LessThanEqual', 'Width', String(maxWidth))] })),
  };
}
