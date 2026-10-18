import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import type { BaseItem, MediaSourceInfo, MediaStream, UserConfiguration } from '@/lib/jellyfin/types';
import { adjacentEpisodesQuery, nextEpisode } from '@/lib/playback/episodes';
import {
  buildDeviceProfile, hlsEngine, MSE_AUDIO_PROBES, NATIVE_HLS_DOLBY_TYPE, PGS_BESIDE, probeCaps, PROBES, withoutPictureSubtitles,
} from '@/lib/playback/profile';
import { playingPayload, progressPayload, stoppedPayload, toSeconds, toTicks, type PlaybackSnapshot } from '@/lib/playback/progress';
import { AUTO_MAX_BITRATE, maxBitrateFor, readQualityCap, writeQualityCap } from '@/lib/playback/quality';
import { mergeSegments, segmentAt, skipButtonVisible, skippableSegments } from '@/lib/playback/segments';
import { outroFromSegments, outroSkipPlan } from '@/lib/jellycrowd/playback';
import {
  directPlayUrl, needsAudioRemux, NO_SUBTITLE, planStream, playbackInfoBody, subtitleNeedsNewStream, withApiKey,
} from '@/lib/playback/stream';
import {
  addedSubtitle, carryOverTracks, carryTrack, defaultAudioIndex, defaultSubtitleIndex, initialTracks, languageName, normalizeLanguage, sameStreamIndex, trackOptions,
} from '@/lib/playback/tracks';
import { afterLastStop, trackStop } from '@/lib/playback/stopping';
import { memoryStore } from '@/lib/storage';

setLang('fr');

// ------------------------------------------------------------------ profile

/** canPlayType / isTypeSupported answers of Chrome 154 and Firefox 155 (spike results). */
const chromeAnswers: Record<string, string> = {
  [PROBES.h264]: 'probably', [PROBES.h264High10]: 'probably', [PROBES.av1]: 'probably', [PROBES.vp8]: 'probably', [PROBES.vp9]: 'probably',
  [PROBES.aac]: 'probably', [PROBES.mp3]: 'probably', [PROBES.opus]: 'probably', [PROBES.flac]: 'probably', [PROBES.vorbis]: 'probably',
  'application/vnd.apple.mpegurl': 'maybe',
};
const firefoxAnswers: Record<string, string> = {
  ...chromeAnswers, [PROBES.h264High10]: '', [PROBES.hevc]: 'probably', [PROBES.hevcMain10]: 'probably', [PROBES.mp3]: 'maybe',
  'application/vnd.apple.mpegurl': '',
};
const caps = (answers: Record<string, string>, o: { mse?: boolean; appleMobile?: boolean } = {}) => probeCaps({
  canPlayType: (type) => answers[type] ?? '',
  isTypeSupported: o.mse === false ? undefined : (type) => type.includes('avc1'),
  appleMobile: o.appleMobile ?? false,
});

test('probeCaps: what canPlayType and MSE answer; "no" counts as no', () => {
  const c = caps({ ...chromeAnswers, [PROBES.ac3]: 'no' });
  assert.equal(c.play.h264, true);
  assert.equal(c.play.hevc, false);
  assert.equal(c.play.ac3, false);
  assert.equal(c.mse, true);
  assert.equal(c.nativeHls, true);
  assert.equal(caps(chromeAnswers, { mse: false }).mse, false);
  const throwing = probeCaps({ canPlayType: () => { throw new Error('x'); }, appleMobile: false });
  assert.equal(throwing.play.h264, false);
});

test('hlsEngine: hls.js with MSE, Apple\'s player on iPhone, native HLS as a last resort', () => {
  assert.equal(hlsEngine(caps(chromeAnswers)), 'hlsjs');
  assert.equal(hlsEngine(caps(firefoxAnswers)), 'hlsjs');
  assert.equal(hlsEngine(caps(chromeAnswers, { appleMobile: true })), 'native');
  assert.equal(hlsEngine(caps(chromeAnswers, { mse: false })), 'native');
  assert.equal(hlsEngine(caps(firefoxAnswers, { mse: false })), null);
});

test('buildDeviceProfile: what plays as it is, HLS for the rest, WebVTT subtitles', () => {
  const p = buildDeviceProfile(caps(chromeAnswers), { maxBitrate: 8_000_000, hls: 'hlsjs' });
  assert.equal(p.MaxStreamingBitrate, 8_000_000);
  assert.equal(p.MaxStaticBitrate, 100_000_000);
  assert.deepEqual(p.DirectPlayProfiles, [
    { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264,av1', AudioCodec: 'aac,mp3,opus,flac' },
    { Container: 'webm', Type: 'Video', VideoCodec: 'vp8,vp9,av1', AudioCodec: 'vorbis,opus' },
  ]);
  // HLS in fMP4 first (jellyfin-web 12.1), MPEG-TS after; here MSE takes H.264 only.
  const hls = { Type: 'Video', Protocol: 'hls', Context: 'Streaming', AudioCodec: 'aac', MaxAudioChannels: '2', MinSegments: 1, BreakOnNonKeyFrames: true };
  assert.deepEqual(p.TranscodingProfiles, [{ ...hls, Container: 'mp4', VideoCodec: 'h264' }, { ...hls, Container: 'ts', VideoCodec: 'h264' }]);
  assert.deepEqual(p.SubtitleProfiles, [{ Format: 'vtt', Method: 'External' }, { Format: 'pgssub', Method: 'External' }]);
  // Chrome decodes H.264 10 bits: trusted.
  const h264 = p.CodecProfiles.find((c) => c.Codec === 'h264')!;
  assert.match(h264.Conditions.find((c) => c.Property === 'VideoProfile')!.Value, /\|high 10$/);
  assert.equal(h264.Conditions.find((c) => c.Property === 'VideoBitDepth')!.Value, '10');
  assert.equal(p.CodecProfiles.some((c) => c.Codec === 'hevc'), false);
});

test('buildDeviceProfile: Firefox (HEVC, 8-bit H.264), Safari\'s HLS, no HLS at all', () => {
  const ff = buildDeviceProfile(caps(firefoxAnswers), { maxBitrate: AUTO_MAX_BITRATE, hls: 'hlsjs' });
  assert.equal(ff.DirectPlayProfiles[0]!.VideoCodec, 'h264,hevc,av1');
  assert.equal(ff.CodecProfiles.find((c) => c.Codec === 'h264')!.Conditions.find((c) => c.Property === 'VideoBitDepth')!.Value, '8');
  assert.equal(ff.CodecProfiles.find((c) => c.Codec === 'hevc')!.Conditions[0]!.Value, 'main|main 10');
  // A browser playing HLS itself, not an iPhone (Apple's own player: below): MPEG-TS and H.264 only, two segments first.
  const native = buildDeviceProfile(caps(chromeAnswers), { maxBitrate: 1, hls: 'native' }).TranscodingProfiles;
  assert.deepEqual(native.map((t) => [t.Container, t.VideoCodec, t.MinSegments]), [['ts', 'h264', 2]]);
  assert.deepEqual(buildDeviceProfile(caps(chromeAnswers), { maxBitrate: 1, hls: null }).TranscodingProfiles, []);
  const none = buildDeviceProfile(probeCaps({ canPlayType: () => '', appleMobile: false }), { maxBitrate: 1, hls: 'hlsjs' });
  assert.deepEqual(none.DirectPlayProfiles, []);
});

test('buildDeviceProfile: the video copied in fMP4 when MSE decodes it, as jellyfin-web asks (asked 02/10/2026)', () => {
  const browser = (ua: string, mse: string[]) => probeCaps({
    canPlayType: (type) => chromeAnswers[type] ?? '',
    isTypeSupported: (type) => type.includes('avc1') || mse.some((m) => type.includes(m)),
    appleMobile: false,
    userAgent: ua,
  });
  const firefox = (v: number) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${v}.0) Gecko/20100101 Firefox/${v}.0`;
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
  const fmp4 = (c: ReturnType<typeof browser>) => buildDeviceProfile(c, { maxBitrate: AUTO_MAX_BITRATE, hls: 'hlsjs' }).TranscodingProfiles.map((t) => `${t.Container}:${t.VideoCodec}`);
  // Firefox on Windows with HEVC (the member's case): HEVC 10 bits copied, H.264 otherwise; its conditions said.
  const ff = browser(firefox(152), ['hvc1.1.', 'hvc1.2.']);
  assert.deepEqual([ff.firefox, ff.mobile, ff.mseVideo.hevc, ff.mseVideo.hevcMain10], [152, false, true, true]);
  assert.deepEqual(fmp4(ff), ['mp4:hevc,h264', 'ts:h264']);
  const hevc = buildDeviceProfile(ff, { maxBitrate: AUTO_MAX_BITRATE, hls: 'hlsjs' }).CodecProfiles.find((c) => c.Codec === 'hevc')!;
  assert.deepEqual(hevc.Conditions.map((c) => c.Value), ['main|main 10', '10']);
  // Before Firefox 134, no HEVC through MSE; Firefox 149: MPEG-TS only (bugzilla 2026875).
  assert.deepEqual(fmp4(browser(firefox(133), ['hvc1.1.', 'hvc1.2.'])), ['mp4:h264', 'ts:h264']);
  assert.deepEqual(fmp4(browser(firefox(149), ['hvc1.1.', 'hvc1.2.'])), ['ts:h264']);
  // Chrome with AV1 (8 and 10 bits), HEVC and VP9: jellyfin-web's order; AV1 needs both depths.
  assert.deepEqual(fmp4(browser(chrome, ['av01.0.15M.08', 'av01.0.15M.10', 'hvc1.1.', 'vp09'])), ['mp4:av1,hevc,h264,vp9', 'ts:h264']);
  assert.deepEqual(fmp4(browser(chrome, ['av01.0.15M.08'])), ['mp4:h264', 'ts:h264']);
  // A phone: no AV1 (slow software decoding, as jellyfin-web says).
  const phone = browser(android, ['av01.0.15M.08', 'av01.0.15M.10']);
  assert.equal(phone.mobile, true);
  assert.deepEqual(fmp4(phone), ['mp4:h264', 'ts:h264']);
  // No MSE at all: nothing copied in fMP4.
  const noMse = probeCaps({ canPlayType: (type) => chromeAnswers[type] ?? '', appleMobile: false, userAgent: chrome });
  assert.deepEqual(Object.values(noMse.mseVideo), [false, false, false, false, false]);
});

test('buildDeviceProfile: Apple\'s player in fMP4, HEVC and Dolby copied; safe as before (23/10/2026)', () => {
  const apple = (answers: Record<string, string>) => caps(answers, { appleMobile: true, mse: false });
  const iphone = { ...chromeAnswers, [PROBES.hevc]: 'probably', [PROBES.hevcMain10]: 'probably', [PROBES.ac3]: 'probably', [PROBES.eac3]: 'probably', [NATIVE_HLS_DOLBY_TYPE]: 'maybe' };
  const hls = (c: ReturnType<typeof caps>, safe = false) => buildDeviceProfile(c, { maxBitrate: AUTO_MAX_BITRATE, hls: 'native', safe }).TranscodingProfiles
    .map((t) => [t.Container, t.VideoCodec, t.AudioCodec, t.MaxAudioChannels, t.MinSegments]);
  // chromeAnswers say AV1 (8 bits only): left out, as hls.js leaves it.
  assert.deepEqual(hls(apple(iphone)), [['mp4', 'hevc,h264', 'aac,ac3,eac3', '6', 2], ['ts', 'h264', 'aac', '2', 2]]);
  assert.deepEqual(hls(apple({ ...iphone, [PROBES.av1Main10]: 'probably' })), [['mp4', 'av1,hevc,h264', 'aac,ac3,eac3', '6', 2], ['ts', 'h264', 'aac', '2', 2]]);
  // No Dolby in HLS said: stereo AAC.
  assert.deepEqual(hls(apple({ ...iphone, [NATIVE_HLS_DOLBY_TYPE]: '' }))[0], ['mp4', 'hevc,h264', 'aac', '2', 2]);
  // Safe: MPEG-TS and H.264, as every iPhone played it before.
  assert.deepEqual(hls(apple(iphone), true), [['ts', 'h264', 'aac', '2', 2]]);
  const hevc = buildDeviceProfile(apple(iphone), { maxBitrate: 1, hls: 'native' }).CodecProfiles.find((c) => c.Codec === 'hevc')!;
  assert.deepEqual(hevc.Conditions.map((c) => c.Value), ['main|main 10', '10']);
});

test('buildDeviceProfile: Dolby sound copied where MSE takes it (Edge, Safari on a Mac), stereo AAC elsewhere and when safe', () => {
  const edge = probeCaps({
    canPlayType: (type) => chromeAnswers[type] ?? '',
    isTypeSupported: (type) => type.includes('avc1') || type.includes('hvc1') || type === MSE_AUDIO_PROBES.ac3 || type === MSE_AUDIO_PROBES.eac3,
    appleMobile: false,
  });
  assert.deepEqual([edge.mseAudio.ac3, edge.mseAudio.eac3, edge.nativeHlsDolby], [true, true, false]);
  const first = (safe: boolean) => buildDeviceProfile(edge, { maxBitrate: 1, hls: 'hlsjs', safe }).TranscodingProfiles[0]!;
  assert.deepEqual([first(false).Container, first(false).AudioCodec, first(false).MaxAudioChannels], ['mp4', 'aac,ac3,eac3', '6']);
  assert.deepEqual([first(true).Container, first(true).VideoCodec, first(true).AudioCodec, first(true).MaxAudioChannels], ['mp4', 'hevc,h264', 'aac', '2']);
  // Chrome and Firefox: no Dolby through MSE.
  assert.equal(buildDeviceProfile(caps(chromeAnswers), { maxBitrate: 1, hls: 'hlsjs' }).TranscodingProfiles[0]!.AudioCodec, 'aac');
});

test('PGS subtitles beside the video (ViewLok draws them), not for Apple\'s full-screen player; burned in again on demand', () => {
  const formats = (p: { SubtitleProfiles: { Format: string }[] }) => p.SubtitleProfiles.map((s) => s.Format);
  const chromeProfile = buildDeviceProfile(caps(chromeAnswers), { maxBitrate: 1, hls: 'hlsjs' });
  assert.deepEqual(formats(chromeProfile), ['vtt', 'pgssub']);
  assert.deepEqual(formats(buildDeviceProfile(caps(chromeAnswers, { appleMobile: true }), { maxBitrate: 1, hls: 'native' })), ['vtt']);
  assert.deepEqual(formats(withoutPictureSubtitles(chromeProfile)), ['vtt']);
  assert.deepEqual(chromeProfile.SubtitleProfiles.find((s) => s.Format === 'pgssub'), PGS_BESIDE);
});

// ------------------------------------------------------------------ PlaybackInfo, URLs, decision

const profile = buildDeviceProfile(caps(chromeAnswers), { maxBitrate: AUTO_MAX_BITRATE, hls: 'hlsjs' });

test('playbackInfoBody: MediaSourceId, explicit "no subtitles" (-1), no audio index unless chosen', () => {
  const body = playbackInfoBody({
    userId: 'u1', mediaSourceId: 'm1', audioIndex: 3, subtitleIndex: NO_SUBTITLE, startTicks: 750_000_000.7,
    maxBitrate: 20_000_000, profile, enableDirectPlay: true,
  });
  assert.deepEqual(body, {
    UserId: 'u1', MediaSourceId: 'm1', AudioStreamIndex: 3, SubtitleStreamIndex: -1, StartTimeTicks: 750_000_000,
    MaxStreamingBitrate: 20_000_000, AutoOpenLiveStream: false, DeviceProfile: profile,
  });
  const other = playbackInfoBody({ userId: 'u1', mediaSourceId: 'm1', audioIndex: null, subtitleIndex: 1, startTicks: -5, maxBitrate: 1, profile, enableDirectPlay: false });
  assert.equal('AudioStreamIndex' in other, false);
  assert.equal(other.SubtitleStreamIndex, 1);
  assert.equal(other.StartTimeTicks, 0);
  assert.equal(other.EnableDirectPlay, false);
});

test('withApiKey: the token as ApiKey, never api_key; relative stays relative', () => {
  assert.equal(withApiKey('/videos/i/master.m3u8?PlaySessionId=p&api_key=old', 'tok'), '/videos/i/master.m3u8?PlaySessionId=p&ApiKey=tok');
  assert.equal(withApiKey('/Videos/i/i/Subtitles/1/0/Stream.vtt?ApiKey=old', 'tok'), '/Videos/i/i/Subtitles/1/0/Stream.vtt?ApiKey=tok');
  assert.equal(withApiKey('https://tv.example/a?b=1', 't k'), 'https://tv.example/a?b=1&ApiKey=t+k');
});

const streams: MediaStream[] = [
  { Index: 0, Type: 'Subtitle', Codec: 'ass', Language: 'eng', IsExternal: true, DeliveryMethod: 'Encode' },
  { Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: 'fra', IsExternal: true, DeliveryMethod: 'External', DeliveryUrl: '/Videos/a/a/Subtitles/1/0/Stream.vtt?ApiKey=tok' },
  { Index: 2, Type: 'Video', Codec: 'h264' },
  { Index: 3, Type: 'Audio', Codec: 'aac', Language: 'eng', Channels: 2, IsDefault: true },
  { Index: 4, Type: 'Audio', Codec: 'ac3', Language: 'fra', Title: 'VF', Channels: 6 },
];
const source = (o: Partial<MediaSourceInfo> = {}): MediaSourceInfo => ({
  Id: 'a', Container: 'mov,mp4,m4a,3gp,3g2,mj2', ETag: 'e1', SupportsDirectPlay: true, SupportsDirectStream: true, SupportsTranscoding: true, MediaStreams: streams, ...o,
});
const ctx = { server: 'https://tv.example/', itemId: 'a', mediaSourceId: 'a', deviceId: 'dev', token: 'tok', subtitleIndex: NO_SUBTITLE };

test('directPlayUrl: the file itself, static, with its source, device, tag and ApiKey', () => {
  const u = new URL(directPlayUrl({ server: 'https://tv.example', itemId: 'a b', source: source(), deviceId: 'dev', token: 'tok' }));
  assert.equal(u.pathname, '/Videos/a%20b/stream.mov,mp4,m4a,3gp,3g2,mj2');
  assert.deepEqual(Object.fromEntries(u.searchParams), { static: 'true', mediaSourceId: 'a', deviceId: 'dev', Tag: 'e1', ApiKey: 'tok' });
});

test('planStream: direct play when offered, with the WebVTT subtitles beside it', () => {
  const plan = planStream({ MediaSources: [source()], PlaySessionId: 'ps1' }, { ...ctx, subtitleIndex: 1 })!;
  assert.equal(plan.method, 'DirectPlay');
  assert.equal(plan.delivery, 'file');
  assert.equal(plan.playSessionId, 'ps1');
  assert.match(plan.url, /^https:\/\/tv\.example\/Videos\/a\/stream\.mov,mp4.*[?&]static=true/);
  assert.deepEqual(plan.subtitle && { kind: plan.subtitle.kind, url: plan.subtitle.kind === 'external' ? plan.subtitle.url : '' },
    { kind: 'external', url: 'https://tv.example/Videos/a/a/Subtitles/1/0/Stream.vtt?ApiKey=tok' });
  // ASS in a direct play: not shown (it would need the server to burn it in).
  assert.equal(planStream({ MediaSources: [source()], PlaySessionId: 'ps1' }, { ...ctx, subtitleIndex: 0 })!.subtitle, null);
});

test('planStream: else the HLS stream Jellyfin prepared (PlaySessionId kept, ApiKey), burned-in subtitles', () => {
  const res = { MediaSources: [source({ SupportsDirectPlay: false, SupportsDirectStream: false, TranscodingUrl: '/videos/a/master.m3u8?PlaySessionId=ps2&api_key=tok' })], PlaySessionId: 'ps2' };
  const plan = planStream(res, { ...ctx, subtitleIndex: 0 })!;
  assert.equal(plan.method, 'Transcode');
  assert.equal(plan.delivery, 'hls');
  assert.equal(plan.url, 'https://tv.example/videos/a/master.m3u8?PlaySessionId=ps2&ApiKey=tok');
  assert.equal(plan.subtitle?.kind, 'burnedIn');
  assert.equal(planStream(res, { ...ctx, subtitleIndex: 1 })!.subtitle?.kind, 'external');
});

test('planStream: the source asked for; DirectStream as a last resort; nothing playable', () => {
  const two = { MediaSources: [source({ Id: 'other' }), source({ Id: 'a', ETag: 'e2' })], PlaySessionId: 'p' };
  assert.match(planStream(two, ctx)!.url, /Tag=e2/);
  const ds = planStream({ MediaSources: [source({ SupportsDirectPlay: false })], PlaySessionId: 'p' }, ctx)!;
  assert.equal(ds.method, 'DirectStream');
  assert.equal(planStream({ MediaSources: [source({ SupportsDirectPlay: false, SupportsDirectStream: false })], PlaySessionId: 'p' }, ctx), null);
  assert.equal(planStream({ MediaSources: [], PlaySessionId: 'p' }, ctx), null);
  assert.equal(planStream({ MediaSources: [source()] }, ctx), null);
});

test('needsAudioRemux: any audio track but the first one (a browser plays the first)', () => {
  assert.equal(needsAudioRemux(source(), 3), false);
  assert.equal(needsAudioRemux(source(), 4), true);
  assert.equal(needsAudioRemux(source(), null), false);
  assert.equal(needsAudioRemux(undefined, 4), false);
});

test('needsAudioRemux: the first track too when another is flagged default (ExoPlayer plays that one)', () => {
  // A French release: English first, French flagged default (American Horror Story S11).
  const french = source({ MediaStreams: [streams[2]!, { ...streams[3]!, IsDefault: false }, { ...streams[4]!, IsDefault: true }] });
  assert.equal(needsAudioRemux(french, 3), true);
  assert.equal(needsAudioRemux(french, 4), true);
  // No track flagged: the first one goes as it is.
  const none = source({ MediaStreams: [streams[2]!, { ...streams[3]!, IsDefault: false }, streams[4]!] });
  assert.equal(needsAudioRemux(none, 3), false);
  // A single track, even flagged.
  assert.equal(needsAudioRemux(source({ MediaStreams: [streams[2]!, streams[3]!] }), 3), false);
});

test('subtitleNeedsNewStream: a <track> swaps alone; burned-in ones need a new stream', () => {
  const s = source();
  assert.equal(subtitleNeedsNewStream(null, s, 1), false);
  assert.equal(subtitleNeedsNewStream(null, s, NO_SUBTITLE), false);
  assert.equal(subtitleNeedsNewStream(null, s, 0), true);
  assert.equal(subtitleNeedsNewStream({ kind: 'burnedIn', index: 0, stream: streams[0]! }, s, NO_SUBTITLE), true);
  assert.equal(subtitleNeedsNewStream({ kind: 'burnedIn', index: 0, stream: streams[0]! }, s, 1), true);
});

// ------------------------------------------------------------------ tracks from the member's settings

const sub = (Index: number, Language: string | null, o: Partial<MediaStream> = {}): MediaStream => ({ Index, Type: 'Subtitle', Codec: 'subrip', Language, IsTextSubtitleStream: true, ...o });
const aud = (Index: number, Language: string | null, o: Partial<MediaStream> = {}): MediaStream => ({ Index, Type: 'Audio', Codec: 'aac', Language, ...o });

test('normalizeLanguage: the three-letter codes of a known language, as the server compares them', () => {
  assert.deepEqual(normalizeLanguage('fr'), ['fre', 'fra']);
  assert.deepEqual(normalizeLanguage('FRA'), ['fre', 'fra']);
  assert.deepEqual(normalizeLanguage('eng'), ['eng']);
  assert.deepEqual(normalizeLanguage('xyz'), ['xyz']);
  assert.deepEqual(normalizeLanguage(''), []);
  assert.deepEqual(normalizeLanguage(null), []);
});

test('defaultAudioIndex: the preferred language, else the default track, else the first', () => {
  const s = [aud(1, 'eng', { IsDefault: true }), aud(2, 'fre'), aud(3, 'ger')];
  assert.equal(defaultAudioIndex(s, { AudioLanguagePreference: 'fre', PlayDefaultAudioTrack: false }), 2);
  // "Play the default track" wins over the language (as on the server).
  assert.equal(defaultAudioIndex(s, { AudioLanguagePreference: 'fre', PlayDefaultAudioTrack: true }), 1);
  assert.equal(defaultAudioIndex(s, {}), 1);
  assert.equal(defaultAudioIndex([aud(5, 'eng'), aud(6, 'fra')], { AudioLanguagePreference: 'fr' }), 6);
  assert.equal(defaultAudioIndex([aud(5, 'eng'), aud(6, 'ita')], { PlayDefaultAudioTrack: false }), 5);
  assert.equal(defaultAudioIndex([], {}), null);
  assert.equal(defaultAudioIndex([aud(1, 'eng'), aud(2, 'jpn', { IsOriginal: true })], { AudioLanguagePreference: 'OriginalLanguage', PlayDefaultAudioTrack: false }), 2);
});

test('defaultSubtitleIndex: each SubtitleMode', () => {
  const tracks = [
    sub(2, 'eng'), sub(3, 'fre'), sub(4, 'fre', { IsForced: true }), sub(5, 'und', { IsForced: true }),
  ];
  const fr: UserConfiguration = { SubtitleLanguagePreference: 'fre' };
  // None: never.
  assert.equal(defaultSubtitleIndex(tracks, { ...fr, SubtitleMode: 'None' }, 'eng'), NO_SUBTITLE);
  // Default: a track flagged default or forced, or an external file.
  assert.equal(defaultSubtitleIndex(tracks, { ...fr, SubtitleMode: 'Default' }, 'eng'), 4);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(7, 'fre', { IsExternal: true })], { SubtitleMode: 'Default' }, 'eng'), 7);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(3, 'fre')], { SubtitleMode: 'Default' }, 'eng'), NO_SUBTITLE);
  // Default is the default mode; without a preferred language, a forced track of no language first (server's order).
  assert.equal(defaultSubtitleIndex(tracks, {}, 'eng'), 5);
  // Always: the full track in the preferred language; else as OnlyForced.
  assert.equal(defaultSubtitleIndex(tracks, { ...fr, SubtitleMode: 'Always' }, 'fre'), 3);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(4, 'fre', { IsForced: true })], { ...fr, SubtitleMode: 'Always' }, 'eng'), 4);
  // OnlyForced: forced, in the preferred language first, then without language.
  assert.equal(defaultSubtitleIndex(tracks, { ...fr, SubtitleMode: 'OnlyForced' }, 'eng'), 4);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(5, 'und', { IsForced: true })], { ...fr, SubtitleMode: 'OnlyForced' }, 'eng'), 5);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(3, 'fre')], { ...fr, SubtitleMode: 'OnlyForced' }, 'eng'), NO_SUBTITLE);
  // Smart: the audio is not in a preferred language → subtitles in one; else only forced.
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(3, 'fre')], { ...fr, SubtitleMode: 'Smart' }, 'eng'), 3);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(3, 'fre')], { ...fr, SubtitleMode: 'Smart' }, 'fre'), NO_SUBTITLE);
  assert.equal(defaultSubtitleIndex(tracks, { ...fr, SubtitleMode: 'Smart' }, 'fra'), 4);
  assert.equal(defaultSubtitleIndex([sub(2, 'eng'), sub(3, 'ger')], { ...fr, SubtitleMode: 'Smart' }, 'eng'), NO_SUBTITLE);
});

test('initialTracks: asked > carried over > the server\'s choice > the member\'s settings', () => {
  const s = [aud(1, 'eng', { IsDefault: true }), aud(2, 'fre'), sub(3, 'fre'), sub(4, 'eng')];
  const config: UserConfiguration = { AudioLanguagePreference: 'fre', PlayDefaultAudioTrack: false, SubtitleMode: 'Smart', SubtitleLanguagePreference: 'fre' };
  // The member's settings, applied here: French audio, so no subtitles in Smart mode.
  assert.deepEqual(initialTracks({ streams: s, config }), { audio: 2, subtitle: NO_SUBTITLE });
  // The server's choice comes first (it knows the tracks the member chose last time).
  assert.deepEqual(initialTracks({ streams: s, config, server: { audio: 1, subtitle: 3 } }), { audio: 1, subtitle: 3 });
  assert.deepEqual(initialTracks({ streams: s, config, server: { audio: 1, subtitle: null } }), { audio: 1, subtitle: NO_SUBTITLE });
  // Carried over from the previous episode, then asked for.
  assert.deepEqual(initialTracks({ streams: s, config, server: { audio: 1, subtitle: 3 }, carried: { audio: 1, subtitle: 4 } }), { audio: 1, subtitle: 4 });
  // An English track chosen: Smart mode picks French subtitles for it.
  assert.deepEqual(initialTracks({ streams: s, config, server: { audio: 2, subtitle: NO_SUBTITLE }, requested: { audio: 1 } }), { audio: 1, subtitle: 3 });
  assert.deepEqual(initialTracks({ streams: s, config, requested: { audio: 2, subtitle: NO_SUBTITLE } }), { audio: 2, subtitle: NO_SUBTITLE });
  // Indexes that do not exist (or of the wrong kind) are ignored.
  assert.deepEqual(initialTracks({ streams: s, config, server: { audio: 3, subtitle: 1 }, requested: { audio: 9, subtitle: 1 } }), { audio: 2, subtitle: NO_SUBTITLE });
});

test('carryTrack / carryOverTracks: the next episode\'s track most like the previous one', () => {
  const prev = [aud(1, 'eng', { DisplayTitle: 'English' }), aud(2, 'fre', { DisplayTitle: 'VF' }), sub(3, 'fre', { DisplayTitle: 'Français' })];
  const next = [aud(4, 'fre', { DisplayTitle: 'VF' }), aud(5, 'eng', { DisplayTitle: 'English' }), sub(6, 'eng'), sub(7, 'fre', { DisplayTitle: 'Français' })];
  assert.equal(carryTrack(prev, 2, next, 'Audio'), 4);
  assert.equal(carryTrack(prev, 3, next, 'Subtitle'), 7);
  assert.equal(carryTrack(prev, NO_SUBTITLE, next, 'Subtitle'), NO_SUBTITLE);
  // Too little alike (same codec only): nothing carried.
  assert.equal(carryTrack([aud(1, 'jpn')], 1, [aud(2, 'ger'), aud(3, 'ita')], 'Audio'), undefined);
  assert.deepEqual(carryOverTracks({ streams: prev, audio: 2, subtitle: 3 }, next, {}), { audio: 4, subtitle: 7 });
  assert.deepEqual(carryOverTracks({ streams: prev, audio: 2, subtitle: 3 }, next, { RememberAudioSelections: false, RememberSubtitleSelections: false }), {});
});

test('trackOptions and languageName: how tracks read in the menus', () => {
  assert.equal(languageName('fre'), 'Français');
  assert.equal(languageName('eng'), 'Anglais');
  assert.equal(languageName('und'), null);
  assert.equal(languageName(null), null);
  const options = trackOptions(source({ MediaStreams: [...streams, { Index: 9, Type: 'Audio', Codec: 'dts', Language: null, Title: 'Commentaire', Channels: 8 }] }), 'Audio');
  assert.deepEqual(options, [
    { index: 3, label: 'Anglais', detail: 'AAC · Stéréo', isDefault: true, isForced: false, isHearingImpaired: false },
    { index: 4, label: 'Français', detail: 'VF · Dolby Digital · 5.1', isDefault: false, isForced: false, isHearingImpaired: false },
    { index: 9, label: 'Commentaire', detail: 'DTS · 7.1', isDefault: false, isForced: false, isHearingImpaired: false },
  ]);
  assert.deepEqual(trackOptions(source(), 'Subtitle').map((o) => `${o.label} (${o.detail})`), ['Anglais (ASS)', 'Français (SRT)']);
  assert.deepEqual(trackOptions(null, 'Subtitle'), []);
});

test('subtitle tracks as the production names them: the language, SDH and forced from the flags or the title, the rest as detail', () => {
  const sub = (Index: number, Language: string | null, Title: string | null, extra: Partial<MediaStream> = {}): MediaStream => ({ Index, Type: 'Subtitle', Codec: 'subrip', Language, Title, ...extra });
  const tracks = source({ MediaStreams: [
    sub(2, null, null), sub(3, 'eng', 'VO - SDH', { IsHearingImpaired: true }), sub(4, 'fra', 'European (Forced)', { IsForced: true }), sub(5, 'fra', 'VFF'),
    sub(6, 'eng', 'English (SDH)'), sub(7, 'fra', 'French CA Full'), sub(8, 'fra', 'Français forcé'), sub(9, null, null),
  ] });
  const read = trackOptions(tracks, 'Subtitle', { 9: { language: 'fre', hearingImpaired: true } })
    .map((o) => [o.label, o.detail, o.isForced ? 'forcés' : '', o.isHearingImpaired ? 'SDH' : ''].filter(Boolean).join(' | '));
  assert.deepEqual(read, [
    'Langue inconnue (piste 1) | SRT',
    'Anglais | VO · SRT | SDH',
    'Français | European · SRT | forcés',
    'Français | VFF · SRT',
    'Anglais | SRT | SDH',
    'Français | CA · SRT',
    'Français | SRT | forcés',
    'Français | SRT | SDH',
  ], 'the last one: its language and SDH read by ViewLok\'s server');
  const auto = trackOptions(tracks, 'Subtitle', { 5: { language: null, hearingImpaired: false, machineTranslated: true } });
  assert.equal(auto[3]!.label, 'Français (auto)', 'translated by ViewLok (17/11/2026)');
});

// ------------------------------------------------------------------ progress reports

const snapshot: PlaybackSnapshot = {
  itemId: 'i', mediaSourceId: 'm', playSessionId: 'ps', playMethod: 'Transcode', positionSeconds: 75.123456,
  paused: true, muted: false, volume: 0.456, audioIndex: 2, subtitleIndex: NO_SUBTITLE,
};

test('progress payloads: ticks, play method, tracks (-1 for none), pause and volume (jellyfin-web\'s level: 0.456 → 77)', () => {
  assert.equal(toTicks(1.5), 15_000_000);
  assert.equal(toTicks(-3), 0);
  assert.equal(toTicks(Number.NaN), 0);
  assert.equal(toSeconds(15_000_000), 1.5);
  assert.equal(toSeconds(undefined), 0);
  const expected = {
    ItemId: 'i', MediaSourceId: 'm', PlaySessionId: 'ps', PositionTicks: 751_234_560, PlayMethod: 'Transcode', CanSeek: true,
    IsPaused: true, IsMuted: false, VolumeLevel: 77, AudioStreamIndex: 2, SubtitleStreamIndex: -1, RepeatMode: 'RepeatNone',
  };
  assert.deepEqual(playingPayload(snapshot), expected);
  assert.deepEqual(progressPayload({ ...snapshot, paused: false }), { ...expected, IsPaused: false });
  assert.equal('AudioStreamIndex' in progressPayload({ ...snapshot, audioIndex: null }), false);
  assert.deepEqual(stoppedPayload(snapshot), { ItemId: 'i', MediaSourceId: 'm', PlaySessionId: 'ps', PositionTicks: 751_234_560 });
  assert.deepEqual(stoppedPayload(snapshot, true), { ItemId: 'i', MediaSourceId: 'm', PlaySessionId: 'ps', PositionTicks: 751_234_560, Failed: true });
});

// ------------------------------------------------------------------ next episode

test('nextEpisode: the one after the current in the adjacentTo answer', () => {
  const ep = (Id: string, o: Partial<BaseItem> = {}): BaseItem => ({ Id, Type: 'Episode', MediaType: 'Video', ...o });
  assert.equal(nextEpisode([ep('a'), ep('b'), ep('c')], 'b')?.Id, 'c');
  assert.equal(nextEpisode([ep('a'), ep('b')], 'a')?.Id, 'b', 'the first episode has no previous one');
  assert.equal(nextEpisode([ep('a'), ep('b')], 'b'), null, 'the last episode');
  assert.equal(nextEpisode([ep('a'), ep('b')], 'x'), null);
  assert.equal(nextEpisode([ep('a'), ep('b', { IsFolder: true })], 'a'), null);
  assert.deepEqual(adjacentEpisodesQuery('b'), {
    adjacentTo: 'b', isMissing: false, fields: ['Overview', 'PrimaryImageAspectRatio'], enableImageTypes: ['Primary', 'Thumb'], imageTypeLimit: 1, enableUserData: true,
  });
});

// ------------------------------------------------------------------ skip buttons

test('segments: Intro/Outro/Recap/Preview/Commercial of 3 s or more; a button from start to a second before the end', () => {
  const S = 10_000_000;
  const segs = skippableSegments([
    { Type: 'Outro', StartTicks: 1200 * S, EndTicks: 1290 * S },
    { Type: 'Intro', StartTicks: 30 * S, EndTicks: 90 * S },
    { Type: 'Commercial', StartTicks: 300 * S, EndTicks: 360 * S },
    { Type: 'Recap', StartTicks: 0, EndTicks: 2 * S },
    { Type: 'Preview', StartTicks: 1290 * S, EndTicks: 1300 * S },
  ]);
  assert.deepEqual(segs.map((s) => s.Type), ['Intro', 'Commercial', 'Outro', 'Preview']);
  assert.equal(segmentAt(segs, 29.9 * S), null);
  assert.equal(segmentAt(segs, 30 * S)?.Type, 'Intro');
  assert.equal(segmentAt(segs, 88.9 * S)?.Type, 'Intro');
  assert.equal(segmentAt(segs, 89 * S), null, 'not in its last second');
  // Offered or not as this device says: by default, commercials are left alone (lib/playback/devicePrefs.ts).
  assert.equal(segmentAt(segs, 330 * S)?.Type, 'Commercial');
  assert.equal(segmentAt(segs, 1250 * S)?.Type, 'Outro');
  assert.equal(skipButtonVisible({ enteredAtMs: 1000, nowMs: 8999, controlsVisible: false }), true);
  assert.equal(skipButtonVisible({ enteredAtMs: 1000, nowMs: 9000, controlsVisible: false }), false);
  assert.equal(skipButtonVisible({ enteredAtMs: 1000, nowMs: 60_000, controlsVisible: true }), true);
});

test('segments from two providers: the same type overlapping makes one, earliest start to latest end (decided 02/10)', () => {
  const S = 10_000_000;
  const merged = mergeSegments([
    { Type: 'Intro', StartTicks: 30 * S, EndTicks: 85 * S },
    { Type: 'Outro', StartTicks: 1200 * S, EndTicks: 1280 * S },
    { Type: 'Intro', StartTicks: 28 * S, EndTicks: 90 * S },
    { Type: 'Outro', StartTicks: 1250 * S, EndTicks: 1295 * S },
    { Type: 'Intro', StartTicks: 600 * S, EndTicks: 640 * S },
    { Type: 'Recap', StartTicks: 0, EndTicks: 29 * S },
  ]);
  assert.deepEqual(merged.map((m) => [m.Type, m.StartTicks / S, m.EndTicks / S]), [
    ['Recap', 0, 29], ['Intro', 28, 90], ['Intro', 600, 640], ['Outro', 1200, 1295],
  ], 'a type overlapping another type stays apart; a gap keeps two');
  const buttons = skippableSegments([{ Type: 'Intro', StartTicks: 30 * S, EndTicks: 85 * S }, { Type: 'Intro', StartTicks: 28 * S, EndTicks: 90 * S }]);
  assert.equal(buttons.length, 1, 'one button');
});

test('the credits from the merged segments: the first outro, with the runtime; then JellyCrowd\'s plan', () => {
  const S = 10_000_000;
  const segs = [{ Type: 'Outro', StartTicks: 2500 * S, EndTicks: 2580 * S }, { Type: 'Outro', StartTicks: 2600 * S, EndTicks: 2620 * S }];
  const credits = outroFromSegments(segs, 2700 * S);
  assert.deepEqual(credits, { OutroStartTicks: 2500 * S, OutroEndTicks: 2580 * S, RunTimeTicks: 2700 * S });
  assert.deepEqual(outroSkipPlan(credits), { mode: 'bonus', autoSkipSeconds: 0, seekSeconds: 2580 }, 'two minutes left after the credits: a bonus');
  assert.equal(outroSkipPlan(outroFromSegments([{ Type: 'Outro', StartTicks: 2650 * S, EndTicks: 2695 * S }], 2700 * S))?.mode, 'next');
  assert.equal(outroFromSegments([], 2700 * S), null);
  assert.equal(outroFromSegments(segs, null), null, 'no runtime: nothing to decide on');
});

// ------------------------------------------------------------------ quality

test('quality: Auto or a ceiling, one at home and one away, kept on this device; the former single one carried over', () => {
  const store = memoryStore();
  assert.equal(readQualityCap('home', store), null);
  assert.equal(maxBitrateFor(null), AUTO_MAX_BITRATE);
  writeQualityCap(4_000_000, 'away', store);
  assert.equal(readQualityCap('away', store), 4_000_000);
  assert.equal(readQualityCap('home', store), null, 'each network its own');
  assert.equal(maxBitrateFor(4_000_000), 4_000_000);
  writeQualityCap(null, 'away', store);
  assert.equal(readQualityCap('away', store), null);
  assert.equal(readQualityCap('home', memoryStore({ 'lokview.maxBitrate': '123' })), null, 'only the offered ceilings');
  const old = memoryStore({ 'lokview.maxBitrate': '8000000' });
  assert.deepEqual([readQualityCap('home', old), readQualityCap('away', old)], [8_000_000, 8_000_000], 'the former ceiling, for both');
  writeQualityCap(1_500_000, 'home', old);
  assert.equal(old.get('lokview.maxBitrate'), null, 'then dropped');
  assert.deepEqual([readQualityCap('home', old), readQualityCap('away', old)], [1_500_000, 8_000_000]);
});

test('afterLastStop: once the last Stopped is answered, or after the time limit', async () => {
  let answer!: () => void;
  trackStop(new Promise<void>((r) => { answer = r; }));
  let done = false;
  const waiting = afterLastStop(1000).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(done, false);
  answer();
  await waiting;
  assert.equal(done, true);
  trackStop(new Promise(() => {}));
  const t0 = Date.now();
  await afterLastStop(50);
  assert.ok(Date.now() - t0 >= 45);
  trackStop(Promise.reject(new Error('network')));
  await afterLastStop(1000);
});

test('subtitles added: every stream numbered again (external first), each found by what it is; the new one by its file', () => {
  const before: MediaStream[] = [
    { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsExternal: true, Path: '/m/Up.eng.srt' },
    { Index: 1, Type: 'Video', Codec: 'h264' },
    { Index: 2, Type: 'Audio', Codec: 'aac', Language: 'fra' },
    { Index: 3, Type: 'Audio', Codec: 'aac', Language: 'eng' },
    { Index: 4, Type: 'Subtitle', Codec: 'subrip', Language: 'spa' },
  ];
  // What a throwaway Jellyfin 12.1 listed once "Up.fre.srt" was added beside the video (12/10/2026).
  const after: MediaStream[] = [
    { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsExternal: true, Path: '/m/Up.eng.srt' },
    { Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: 'fra', IsExternal: true, Path: '/m/Up.fre.srt' },
    { Index: 2, Type: 'Video', Codec: 'h264' },
    { Index: 3, Type: 'Audio', Codec: 'aac', Language: 'fra' },
    { Index: 4, Type: 'Audio', Codec: 'aac', Language: 'eng' },
    { Index: 5, Type: 'Subtitle', Codec: 'subrip', Language: 'spa' },
  ];
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => sameStreamIndex(before, after, i)), [0, 2, 3, 4, 5]);
  assert.equal(sameStreamIndex(before, after, 9), null);
  // The new one, its language said the other way ("fre" asked, "fra" listed).
  assert.equal(addedSubtitle(before, after, 'fre')?.Index, 1);
  assert.equal(addedSubtitle(before, before, 'fre'), null);
  // Two new ones: the asked language first, else the first listed.
  const two = [{ ...after[1]!, Index: 0, Language: 'ger', Path: '/m/Up.ger.srt' }, ...after.map((st) => ({ ...st, Index: st.Index + 1 }))];
  assert.equal(addedSubtitle(before, two, 'fre')?.Path, '/m/Up.fre.srt');
  assert.equal(addedSubtitle(before, two, 'ita')?.Path, '/m/Up.ger.srt');
  // A stream gone from the file: not guessed.
  assert.equal(sameStreamIndex(before, after.filter((st) => st.Index !== 3), 2), null);
});
