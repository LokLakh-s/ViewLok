import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import type { JellyfinClient, RequestOptions } from '@/lib/jellyfin/client';
import { JellyfinError } from '@/lib/jellyfin/client';
import type { BaseItem, MediaSourceInfo, MediaStream, PlaybackInfoResponse, UserConfiguration } from '@/lib/jellyfin/types';
import { PlaybackController, type OfflinePlayback, type PlaybackProblem } from '@/lib/playback/controller';
import type { EngineEvent, EngineState, MediaEngine } from '@/lib/playback/engine';
import { updateDevicePrefs } from '@/lib/playback/devicePrefs';
import { NATIVE_HLS_DOLBY_TYPE, NATIVE_HLS_TYPE, probeCaps, PROBES, type DeviceProfile } from '@/lib/playback/profile';
import { memoryStore, type KeyValueStore } from '@/lib/storage';
import { liveCueStore } from '@/lib/subtitleTranslation';

setLang('fr');

const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };

interface Call { method: string; path: string; body?: Record<string, unknown>; query?: Record<string, unknown>; keepalive?: boolean }

const filmSource = (): MediaSourceInfo => ({
  Id: 'film', Container: 'mp4', ETag: 'tag', SupportsDirectPlay: true, SupportsDirectStream: true, SupportsTranscoding: true,
  DefaultAudioStreamIndex: 2, DefaultSubtitleStreamIndex: -1, HasSegments: false,
  MediaStreams: [
    { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsExternal: true },
    { Index: 1, Type: 'Video', Codec: 'h264', ReferenceFrameRate: 25 },
    { Index: 2, Type: 'Audio', Codec: 'aac', Language: 'eng', IsDefault: true },
    { Index: 3, Type: 'Audio', Codec: 'ac3', Language: 'fre' },
    { Index: 4, Type: 'Subtitle', Codec: 'ass', Language: 'eng' },
  ],
});

/** A Jellyfin answering like 12.1, every call logged in order with the engine's actions. */
function fakeServer(log: string[], o: {
  errorCode?: string; config?: UserConfiguration; failItem?: number;
  /** No server at all (a phone without the network): every call fails. */
  offline?: boolean;
  /** More of the film (its chapters…). */
  item?: Partial<BaseItem>;
  /** jellyfin-web's settings of the member (GET /DisplayPreferences/usersettings?client=emby). */
  webSettings?: Record<string, string>;
  /** The film's streams as Jellyfin lists them now (they change when subtitles are added). */
  streams?: { current: MediaStream[] };
  /** Other answers, by path (undefined: none). */
  answer?(path: string, query: RequestOptions['query']): unknown;
} = {}) {
  const calls: Call[] = [];
  let sessions = 0;
  const source = (): MediaSourceInfo => ({ ...filmSource(), ...(o.streams ? { MediaStreams: o.streams.current.map((st) => ({ ...st })) } : {}) });
  const client: JellyfinClient = {
    baseUrl: 'https://tv.example',
    async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
      const call: Call = { method, path, body: options.body as Record<string, unknown>, query: options.query, keepalive: options.keepalive };
      calls.push(call);
      log.push(`${method} ${path}${options.keepalive ? ' (keepalive)' : ''}`);
      if (o.offline) throw new TypeError('Network request failed');
      const other = o.answer?.(path, options.query);
      if (other !== undefined) return other as T;
      if (path === '/Items/film' && o.failItem) throw new JellyfinError(o.failItem, path);
      if (path === '/Items/film') return { Id: 'film', Name: 'Film', Type: 'Movie', MediaType: 'Video', RunTimeTicks: 1_200_000_000, MediaSources: [source()], ...o.item } satisfies BaseItem as T;
      if (path === '/DisplayPreferences/usersettings' && options.query?.client === 'emby' && o.webSettings) return { CustomPrefs: o.webSettings } as T;
      if (path === '/Users/Me') return { Id: 'u', Configuration: o.config ?? {} } as T;
      if (path === '/Items/film/PlaybackInfo') {
        if (o.errorCode) return { ErrorCode: o.errorCode } as T;
        const body = options.body as Record<string, unknown>;
        const s = source();
        const id = `ps${++sessions}`;
        // ASS as a file beside the video when the profile takes it ("Mon style partout"), else burned in.
        const profile = body.DeviceProfile as DeviceProfile;
        const assAsFile = profile.SubtitleProfiles.some((p) => p.Format === 'ass' && p.Method === 'External');
        // PGS as a file beside the video when the profile takes it (ViewLok draws it), else burned in.
        const pgsAsFile = profile.SubtitleProfiles.some((p) => p.Format === 'pgssub' && p.Method === 'External');
        const chosen = s.MediaStreams!.find((st) => st.Index === body.SubtitleStreamIndex);
        if (body.EnableDirectPlay === false || (body.SubtitleStreamIndex === 4 && !assAsFile) || (chosen?.Codec === 'PGSSUB' && !pgsAsFile)) {
          s.SupportsDirectPlay = false;
          s.SupportsDirectStream = false;
          // What Jellyfin's address says of the stream: its segments and the sound it may copy (the first profile's).
          const hls = profile.TranscodingProfiles[0];
          s.TranscodingUrl = `/videos/film/master.m3u8?PlaySessionId=${id}&ApiKey=tok&SegmentContainer=${hls?.Container ?? 'ts'}&AudioCodec=${hls?.AudioCodec ?? 'aac'}`;
        }
        for (const st of s.MediaStreams!) {
          if (st.Type !== 'Subtitle') continue;
          st.DeliveryMethod = st.Codec === 'subrip' || (st.Codec === 'ass' && assAsFile) || (st.Codec === 'PGSSUB' && pgsAsFile) ? 'External' : 'Encode';
          const ext = st.Codec === 'ass' ? 'ass' : st.Codec === 'PGSSUB' ? 'pgssub' : 'vtt';
          if (st.DeliveryMethod === 'External') st.DeliveryUrl = `/Videos/film/film/Subtitles/${st.Index}/0/Stream.${ext}?ApiKey=tok`;
        }
        return { MediaSources: [s], PlaySessionId: id } satisfies PlaybackInfoResponse as T;
      }
      return undefined as T;
    },
  };
  return { client, calls, find: (path: string) => calls.filter((c) => c.path === path) };
}

function fakeEngine(log: string[]) {
  let st: EngineState = { position: 0, duration: 120, buffered: [], paused: true, waiting: false, ended: false, volume: 1, muted: false, ready: false };
  const listeners = new Set<(e: EngineEvent) => void>();
  /** The subtitle offset, the loop and the speed, as last set. */
  const looks = { offset: 0, loop: false, rate: 1 };
  const engine: MediaEngine = {
    async load(src) { log.push(`load ${src.delivery} @${src.startSeconds}`); st = { ...st, position: src.startSeconds, ready: false, paused: true }; },
    unload() { log.push('unload'); st = { ...st, ready: false, paused: true, position: 0 }; },
    async play() { log.push('play'); st = { ...st, ready: true, paused: false }; return 'playing'; },
    pause() { st = { ...st, paused: true }; },
    seek(s) { st = { ...st, position: s }; },
    setVolume(v) { st = { ...st, volume: v }; },
    setMuted(m) { st = { ...st, muted: m }; },
    setTextTrack(t) {
      log.push(`track ${t ? (t.live ? `live ${t.label}` : `${new URL(t.url).pathname} (${t.format})`) : 'none'}`);
      if (t?.load) void t.load().then((text) => log.push(`track text ${text}`));
    },
    setAudioTrack(rank) { log.push(`audio rank ${rank}`); },
    setSubtitleOffset(s) { looks.offset = s; },
    setLoop(on) { looks.loop = on; },
    setRate(r) { looks.rate = r; },
    state: () => st,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    destroy() { log.push('destroy'); },
  };
  return { engine, looks, emit: (e: EngineEvent) => listeners.forEach((fn) => fn(e)), at: (position: number) => { st = { ...st, position }; } };
}

const chrome = probeCaps({
  canPlayType: (t) => (t === PROBES.h264 || t === PROBES.aac ? 'probably' : ''),
  isTypeSupported: (t) => t.includes('avc1'),
  appleMobile: false,
});

function setup(o: Parameters<typeof fakeServer>[1] & {
  sleep?(ms: number): Promise<void>; store?: KeyValueStore; copies?: OfflinePlayback; caps?: ReturnType<typeof probeCaps>;
  fetchBytes?(url: string, signal: AbortSignal): Promise<Uint8Array>; onProblem?(p: PlaybackProblem): void;
} = {}) {
  const log: string[] = [];
  const server = fakeServer(log, o);
  const e = fakeEngine(log);
  const c = new PlaybackController({
    client: server.client, server: 'https://tv.example', deviceId: 'dev', token: () => 'tok', userId: 'u', caps: o.caps ?? chrome, engine: e.engine, store: o.store ?? memoryStore(),
    sleep: o.sleep ?? (async () => {}), offline: o.copies, fetchBytes: o.fetchBytes, onProblem: o.onProblem,
  });
  return { log, server, e, c };
}

test('start: the member\'s tracks asked explicitly, the file played, then Playing', async () => {
  const { log, server, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 30 });
  await flush();
  const info = server.find('/Items/film/PlaybackInfo');
  assert.equal(info.length, 1);
  assert.deepEqual({ ...info[0]!.body, DeviceProfile: undefined }, {
    UserId: 'u', MediaSourceId: 'film', AudioStreamIndex: 2, SubtitleStreamIndex: -1, StartTimeTicks: 300_000_000,
    MaxStreamingBitrate: 120_000_000, AutoOpenLiveStream: false, DeviceProfile: undefined,
  });
  // The file's first audio track, chosen in the player too (ExoPlayer could pick the phone's language).
  assert.deepEqual(log.filter((l) => !l.startsWith('GET')), [
    'POST /Items/film/PlaybackInfo', 'load file @30', 'audio rank 0', 'track none', 'play', 'POST /Sessions/Playing',
  ]);
  const playing = server.find('/Sessions/Playing')[0]!.body!;
  assert.deepEqual([playing.PlaySessionId, playing.PlayMethod, playing.IsPaused, playing.PositionTicks], ['ps1', 'DirectPlay', false, 300_000_000]);
  assert.equal(c.getSnapshot().phase, 'playing');
  c.dispose();
});

test('the first audio track while another is flagged default (06/12/2026, a member): a remux, the file would play the other', async () => {
  // A French release: English first, French flagged default (American Horror Story S11); the member wants English.
  const streams = filmSource().MediaStreams!.map((s) => (s.Type === 'Audio' ? { ...s, IsDefault: s.Language === 'fre' } : s));
  const { log, server, c } = setup({ streams: { current: streams } });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  const info = server.find('/Items/film/PlaybackInfo');
  assert.deepEqual([info[0]!.body!.AudioStreamIndex, info[0]!.body!.EnableDirectPlay], [2, false]);
  assert.deepEqual(log.filter((l) => !l.startsWith('GET')).slice(0, 3), ['POST /Items/film/PlaybackInfo', 'load hls @0', 'track none']);
  assert.equal(c.getSnapshot().audio, 2);
  c.dispose();
});

test('an episode started from a page: the tracks chosen in the series\' episode last watched, unless its own came later', async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  const lastWatched = { Id: 'e4', Type: 'Episode', SeriesId: 'show', ParentIndexNumber: 1, IndexNumber: 4, UserData: { Played: true, LastPlayedDate: yesterday } };
  // E4 was watched in French with French subtitles (Jellyfin remembers them as its defaults).
  const answer = (path: string) => {
    if (path === '/Items') return { Items: [lastWatched] };
    if (path === '/Items/e4') return { ...lastWatched, MediaSources: [{ ...filmSource(), DefaultAudioStreamIndex: 3, DefaultSubtitleStreamIndex: 0 }] };
    return undefined;
  };
  const episode = { Type: 'Episode', SeriesId: 'show', ParentIndexNumber: 1, IndexNumber: 5 };
  const fresh = setup({ item: episode, answer });
  await fresh.c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  const info = fresh.server.find('/Items/film/PlaybackInfo')[0]!.body!;
  assert.deepEqual([info.AudioStreamIndex, info.SubtitleStreamIndex], [3, 0]);
  assert.equal(fresh.server.find('/Items')[0]!.query?.parentId, 'show');
  fresh.c.dispose();

  // Begun after E4: its own (the server's choice for it).
  const own = setup({ item: { ...episode, UserData: { PlaybackPositionTicks: 600_000_000, LastPlayedDate: new Date().toISOString() } }, answer });
  await own.c.start({ itemId: 'film', startSeconds: 60 });
  await flush();
  const mine = own.server.find('/Items/film/PlaybackInfo')[0]!.body!;
  assert.deepEqual([mine.AudioStreamIndex, mine.SubtitleStreamIndex], [2, -1]);
  own.c.dispose();

  // Tracks not kept (Jellyfin's settings): nothing asked.
  const off = setup({ item: episode, answer, config: { RememberAudioSelections: false, RememberSubtitleSelections: false } });
  await off.c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  assert.equal(off.server.find('/Items').length, 0);
  off.c.dispose();
});

test('another audio track: a new stream at the same position (remux), no Stopped', async () => {
  const { log, server, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  e.at(42);
  log.length = 0;
  c.setAudio(3);
  await flush();
  const info = server.find('/Items/film/PlaybackInfo').at(-1)!.body!;
  assert.deepEqual([info.AudioStreamIndex, info.SubtitleStreamIndex, info.StartTimeTicks, info.EnableDirectPlay], [3, -1, 420_000_000, false]);
  assert.deepEqual(log, ['unload', 'POST /Items/film/PlaybackInfo', 'load hls @42', 'track none', 'play', 'POST /Sessions/Playing']);
  assert.equal(server.find('/Sessions/Playing').at(-1)!.body!.PlaySessionId, 'ps2');
  assert.equal(c.getSnapshot().method, 'Transcode');

  // Back to the first track: the HLS encoding is stopped before asking again.
  e.at(50);
  log.length = 0;
  c.setAudio(2);
  await flush();
  assert.deepEqual(log.slice(0, 3), ['unload', 'DELETE /Videos/ActiveEncodings', 'POST /Items/film/PlaybackInfo']);
  assert.deepEqual(server.find('/Videos/ActiveEncodings')[0]!.query, { deviceId: 'dev', playSessionId: 'ps2' });
  assert.equal(server.find('/Sessions/Playing/Stopped').length, 0);
  c.dispose();
});

test('subtitles: WebVTT swapped in place (a progress report); burned-in ones (ASS, "Mon style partout" off) ask a new stream', async () => {
  const store = memoryStore();
  updateDevicePrefs({ ownStyleEverywhere: false }, store);
  const { log, server, c } = setup({ store });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  log.length = 0;
  c.setSubtitle(0);
  await flush();
  assert.deepEqual(log, ['track /Videos/film/film/Subtitles/0/0/Stream.vtt (vtt)', 'POST /Sessions/Playing/Progress']);
  assert.equal(server.find('/Sessions/Playing/Progress')[0]!.body!.SubtitleStreamIndex, 0);
  log.length = 0;
  c.setSubtitle(4);
  await flush();
  assert.equal(log[1], 'POST /Items/film/PlaybackInfo');
  assert.equal(server.find('/Items/film/PlaybackInfo').at(-1)!.body!.SubtitleStreamIndex, 4);
  assert.equal(c.getSnapshot().subtitlePlan?.kind, 'burnedIn');
  const profile = server.find('/Items/film/PlaybackInfo').at(-1)!.body!.DeviceProfile as DeviceProfile;
  assert.deepEqual(profile.SubtitleProfiles, [{ Format: 'vtt', Method: 'External' }, { Format: 'pgssub', Method: 'External' }]);
  c.dispose();
});

test('subtitles translated live (17/11/2026): shown in place of a track, Jellyfin told of none; kept on a new stream; "Aucun" ends them', async () => {
  const store = memoryStore();
  updateDevicePrefs({ ownStyleEverywhere: false }, store);
  const { log, server, c } = setup({ store });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  log.length = 0;
  const cues = liveCueStore();
  c.setLiveSubtitle({ label: 'Français (auto)', cues });
  await flush();
  assert.deepEqual(log, ['track live Français (auto)', 'POST /Sessions/Playing/Progress']);
  assert.equal(server.find('/Sessions/Playing/Progress').at(-1)!.body!.SubtitleStreamIndex, -1, 'Jellyfin serves none');
  assert.deepEqual([c.getSnapshot().subtitle, c.getSnapshot().liveSubtitle?.label], [-1, 'Français (auto)']);
  log.length = 0;
  c.setAudio(3);
  await flush();
  assert.ok(log.includes('track live Français (auto)'), `a new stream, the cues again: ${log.join(' | ')}`);
  log.length = 0;
  c.setSubtitle(-1);
  await flush();
  assert.equal(log[0], 'track none');
  assert.equal(c.getSnapshot().liveSubtitle, null);
  // Subtitles in the picture: a stream without them first, then the cues.
  c.setSubtitle(4);
  await flush();
  assert.equal(c.getSnapshot().subtitlePlan?.kind, 'burnedIn');
  log.length = 0;
  c.setLiveSubtitle({ label: 'Français (auto)', cues });
  await flush();
  assert.equal(server.find('/Items/film/PlaybackInfo').at(-1)!.body!.SubtitleStreamIndex, -1);
  assert.ok(log.includes('track live Français (auto)'), log.join(' | '));
  assert.deepEqual([c.getSnapshot().subtitle, c.getSnapshot().subtitlePlan], [-1, null]);
  c.dispose();
});

test('"Mon style partout" (the default, 21/10/2026): ASS asked as a file beside the video, read by the engine as ASS, no new stream', async () => {
  const { log, server, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  const profile = server.find('/Items/film/PlaybackInfo').at(-1)!.body!.DeviceProfile as DeviceProfile;
  assert.deepEqual(profile.SubtitleProfiles.map((p) => `${p.Format}:${p.Method}`), ['vtt:External', 'pgssub:External', 'ass:External', 'ssa:External']);
  log.length = 0;
  c.setSubtitle(4);
  await flush();
  assert.deepEqual(log, ['track /Videos/film/film/Subtitles/4/0/Stream.ass (ass)', 'POST /Sessions/Playing/Progress']);
  assert.equal(c.getSnapshot().subtitlePlan?.kind, 'external');
  c.dispose();
});

test('leaving: the engine stops first, then Stopped and (HLS) DELETE ActiveEncodings, kept alive, once', async () => {
  const { log, server, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  c.setAudio(3);
  await flush();
  e.at(61.5);
  log.length = 0;
  c.stop({ keepalive: true });
  c.stop({ keepalive: true });
  await flush();
  assert.deepEqual(log.filter((l, i) => l !== 'unload' || i === 0), ['unload', 'POST /Sessions/Playing/Stopped (keepalive)', 'DELETE /Videos/ActiveEncodings (keepalive)']);
  assert.deepEqual(server.find('/Sessions/Playing/Stopped')[0]!.body, { ItemId: 'film', MediaSourceId: 'film', PlaySessionId: 'ps2', PositionTicks: 615_000_000 });
  c.dispose();
  await flush();
  assert.equal(server.find('/Sessions/Playing/Stopped').length, 1);
});

test('the page going away (tab closed): the server is told first, the engine after', async () => {
  const { log, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  c.setAudio(3);
  await flush();
  e.at(12);
  log.length = 0;
  c.stop({ keepalive: true, pageExit: true });
  await flush();
  assert.deepEqual(log, ['POST /Sessions/Playing/Stopped (keepalive)', 'DELETE /Videos/ActiveEncodings (keepalive)', 'unload']);
  c.dispose();
});

test('pause and play again: reported at once, even when timeupdate comes first', async () => {
  const { server, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  e.emit({ type: 'time' });
  c.pause();
  e.emit({ type: 'time' });
  e.emit({ type: 'state' });
  await flush();
  assert.deepEqual(server.find('/Sessions/Playing/Progress').map((p) => p.body!.IsPaused), [true]);
  c.play();
  await flush();
  e.emit({ type: 'state' });
  await flush();
  assert.deepEqual(server.find('/Sessions/Playing/Progress').map((p) => p.body!.IsPaused), [true, false]);
  c.dispose();
});

/**
 * A copy of the film kept on the phone (lib/offline/): its file, its French SRT as WebVTT; the item as Jellyfin gave it
 * then, for a member who likes French (its default tracks: the French audio, the French subtitles).
 */
function phoneCopy(log: string[]) {
  const records: [number, boolean][] = [];
  const source: MediaSourceInfo = { ...filmSource(), DefaultAudioStreamIndex: 3, DefaultSubtitleStreamIndex: 0 };
  const offline: OfflinePlayback = {
    playable: (id) => (id === 'film' ? {
      item: { Id: 'film', Name: 'Film', Type: 'Movie', MediaType: 'Video', RunTimeTicks: 1_200_000_000, MediaSources: [source] },
      file: 'items/film/video.mp4', subtitles: [{ index: 0, path: 'items/film/sub-0.vtt', format: 'vtt' }],
    } : null),
    uri: (path) => `file:///phone/offline/${path}`,
    readText: async (path) => `text of ${path}`,
    record: (_id, seconds, played) => { records.push([seconds, played]); },
    sync: async () => { log.push('sync'); },
  };
  return { offline, records };
}

test('a copy on the phone (offline Android, 21/10/2026): played from its file, nothing asked of the server, its tracks chosen there', async () => {
  const log: string[] = [];
  const { offline, records } = phoneCopy(log);
  const { server, e, c, log: all } = setup({ copies: offline });
  await c.start({ itemId: 'film', startSeconds: 30 });
  await flush();
  // The member's French: the file's second audio track; the French SRT read from its file beside the video.
  assert.deepEqual(all.filter((l) => !l.startsWith('GET')), [
    'load file @30', 'audio rank 1', 'track /phone/offline/items/film/sub-0.vtt (vtt)', 'play', 'track text text of items/film/sub-0.vtt',
  ]);
  assert.equal(server.find('/Items/film').length + server.find('/Items/film/PlaybackInfo').length + server.find('/Sessions/Playing').length, 0);
  assert.deepEqual([c.getSnapshot().audio, c.getSnapshot().subtitle, c.getSnapshot().method], [3, 0, 'DirectPlay']);
  // Another audio track: chosen in the file, the video goes on; no subtitles: none shown.
  all.length = 0;
  c.setAudio(2);
  c.setSubtitle(-1);
  await flush();
  assert.deepEqual(all, ['audio rank 0', 'track none']);
  // The position kept on the phone, sent once the player is left; past 90 %: played.
  e.at(61.5);
  c.stop({ keepalive: false });
  await flush();
  assert.deepEqual(records.at(-1), [61.5, false]);
  assert.ok(log.includes('sync'));
  assert.equal(server.find('/Sessions/Playing/Stopped').length + server.find('/Sessions/Playing/Progress').length, 0);
  c.dispose();
});

test('a copy without the network: played all the same, its tracks as kept, the position kept on the phone', async () => {
  const log: string[] = [];
  const { offline, records } = phoneCopy(log);
  const { e, c, log: all } = setup({ copies: offline, offline: true });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  assert.equal(c.getSnapshot().phase, 'playing');
  assert.deepEqual([c.getSnapshot().audio, c.getSnapshot().subtitle], [3, 0]);
  assert.ok(all.includes('audio rank 1'));
  e.at(20);
  c.stop({ keepalive: false });
  await flush();
  assert.deepEqual(records.at(-1), [20, false]);
  c.dispose();
});

test('a copy watched to its last tenth: kept as played, at 0', async () => {
  const log: string[] = [];
  const { offline, records } = phoneCopy(log);
  const { e, c } = setup({ copies: offline });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  e.at(110);
  c.stop({ keepalive: false });
  await flush();
  assert.deepEqual(records.at(-1), [0, true]);
  c.dispose();
});

test('the end: Stopped at the end (the server marks it seen)', async () => {
  const { server, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  e.emit({ type: 'ended' });
  await flush();
  assert.equal(c.getSnapshot().phase, 'ended');
  assert.equal(server.find('/Sessions/Playing/Stopped')[0]!.body!.PositionTicks, 1_200_000_000);
  assert.equal(server.find('/Videos/ActiveEncodings').length, 0);
  c.dispose();
});

test('a file the browser cannot play: once more as a stream, then a French message, Failed reported', async () => {
  const { server, e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  e.emit({ type: 'error', kind: 'media', detail: 'decode' });
  await flush();
  assert.equal(server.find('/Items/film/PlaybackInfo').at(-1)!.body!.EnableDirectPlay, false);
  assert.equal(c.getSnapshot().phase, 'playing');
  e.emit({ type: 'error', kind: 'media', detail: 'decode' });
  await flush();
  const snap = c.getSnapshot();
  assert.equal(snap.phase, 'error');
  assert.equal(snap.error, 'La vidéo n’a pas pu être lue jusqu’au bout dans ce navigateur.');
  assert.equal(server.find('/Sessions/Playing/Stopped').at(-1)!.body!.Failed, true);
  assert.equal(server.find('/Videos/ActiveEncodings').length, 1);
  c.dispose();
});

test('failures told to the report (lib/report): the fallback as recovered, then the failure, with the playback\'s facts', async () => {
  const log: string[] = [];
  const server = fakeServer(log);
  const e = fakeEngine(log);
  const problems: PlaybackProblem[] = [];
  const c = new PlaybackController({
    client: server.client, server: 'https://tv.example', deviceId: 'dev', token: () => 'tok', userId: 'u', caps: chrome, engine: e.engine, store: memoryStore(),
    onProblem: (p) => problems.push(p),
  });
  await c.start({ itemId: 'film', startSeconds: 0 });
  e.emit({ type: 'error', kind: 'media', detail: 'media error 3 PIPELINE_ERROR_DECODE' });
  await flush();
  e.at(42.4);
  e.emit({ type: 'error', kind: 'media', detail: 'hls.js mediaError bufferAppendError' });
  await flush();
  assert.deepEqual(problems.map((p) => [p.recovered, p.cause, p.delivery, p.method]), [
    [true, 'engine media: media error 3 PIPELINE_ERROR_DECODE', 'file', 'DirectPlay'],
    [false, 'engine media: hls.js mediaError bufferAppendError', 'hls', 'Transcode'],
  ]);
  const last = problems[1]!;
  assert.deepEqual([last.itemId, last.mediaSourceId, last.container, last.videoCodec, last.audioCodec, last.audio, last.subtitle, last.position],
    ['film', 'film', 'mp4', 'h264', 'aac', 2, -1, 42]);
  assert.equal(last.message, c.getSnapshot().error);
  c.dispose();

  const refused: PlaybackProblem[] = [];
  const r = setup({ errorCode: 'NotAllowed' });
  const c2 = new PlaybackController({
    client: r.server.client, server: 'https://tv.example', deviceId: 'dev', token: () => 'tok', userId: 'u', caps: chrome, engine: r.e.engine,
    onProblem: (p) => refused.push(p),
  });
  await c2.start({ itemId: 'film', startSeconds: 0 });
  assert.deepEqual(refused.map((p) => [p.recovered, p.cause]), [[false, 'PlaybackInfo ErrorCode NotAllowed']]);
  c2.dispose();
  r.c.dispose();
});

test('refusals: PlaybackInfo error codes and HTTP errors read in French', async () => {
  const refused = setup({ errorCode: 'NotAllowed' });
  await refused.c.start({ itemId: 'film', startSeconds: 0 });
  assert.equal(refused.c.getSnapshot().error, 'Ton compte n’a pas le droit de lire cette vidéo.');
  refused.c.dispose();
  const gone = setup({ failItem: 404 });
  await gone.c.start({ itemId: 'film', startSeconds: 0 });
  assert.equal(gone.c.getSnapshot().error, 'Cette vidéo n’existe plus, ou n’est pas dans tes bibliothèques.');
  assert.equal(gone.server.find('/Items/film/PlaybackInfo').length, 0);
  gone.c.dispose();
});

test('the subtitle offset and repeat (asked 02/10): set on the engine, the offset to the tenth within ±60 s; both back for a new video', async () => {
  const { e, c } = setup();
  await c.start({ itemId: 'm1', startSeconds: 0 });
  c.setSubtitleOffset(0.34);
  assert.equal(c.getSnapshot().subtitleOffset, 0.3);
  assert.equal(e.looks.offset, 0.3);
  c.setSubtitleOffset(-45);
  assert.equal(c.getSnapshot().subtitleOffset, -45);
  c.setSubtitleOffset(-75);
  assert.equal(c.getSnapshot().subtitleOffset, -60);
  c.setRepeat(true);
  assert.equal(c.getSnapshot().repeat, true);
  assert.equal(e.looks.loop, true);
  await c.start({ itemId: 'm1', startSeconds: 0 });
  assert.deepEqual([c.getSnapshot().subtitleOffset, c.getSnapshot().repeat, e.looks.offset, e.looks.loop], [0, false, 0, false]);
});


test('jellyfin-web\'s keys (asked 02/10): the member\'s jump lengths, a share of the video, a picture while paused, chapters, speed', async () => {
  const s = 10_000_000;
  const { e, c, server } = setup({
    webSettings: { skipBackLength: '5000', skipForwardLength: '15000' },
    item: { Chapters: [{ StartPositionTicks: 0 }, { StartPositionTicks: 40 * s }, { StartPositionTicks: 90 * s }] },
  });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  assert.deepEqual(server.find('/DisplayPreferences/usersettings').map((call) => call.query), [{ userId: 'u', client: 'emby' }]);
  assert.deepEqual(c.getSnapshot().skips, { back: 5, forward: 15 });
  e.at(50);
  c.fastForward();
  assert.equal(c.getSnapshot().position, 65);
  e.at(50);
  c.rewind();
  assert.equal(c.getSnapshot().position, 45);
  // 0 to 9: tenths of the 120 s the engine knows.
  c.seekPercent(30);
  assert.equal(c.getSnapshot().position, 36);
  // A picture: only while paused (25 a second here).
  e.at(10);
  c.seekFrames(1);
  assert.equal(c.getSnapshot().position, 36);
  c.pause();
  c.seekFrames(-1);
  assert.equal(c.getSnapshot().position, 9.96);
  // Chapters: the next one, none after the last; the previous one at least 10 s back.
  e.at(45);
  assert.equal(c.nextChapter(), true);
  assert.equal(c.getSnapshot().position, 90);
  e.at(100);
  assert.equal(c.nextChapter(), false);
  c.previousChapter();
  assert.equal(c.getSnapshot().position, 90);
  e.at(95);
  c.previousChapter();
  assert.equal(c.getSnapshot().position, 40);
  e.at(45);
  c.previousChapter();
  assert.equal(c.getSnapshot().position, 0);
  // Speed: jellyfin-web's steps, on the engine; normal again for a new video, the jump lengths asked once.
  c.stepRate(1);
  c.stepRate(1);
  assert.deepEqual([c.getSnapshot().rate, e.looks.rate], [1.5, 1.5]);
  c.stepRate(-1);
  assert.equal(c.getSnapshot().rate, 1.25);
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  assert.deepEqual([c.getSnapshot().rate, e.looks.rate], [1, 1]);
  assert.deepEqual(c.getSnapshot().skips, { back: 5, forward: 15 });
  assert.equal(server.find('/DisplayPreferences/usersettings').length, 1);
  c.dispose();
});

test('jump lengths: jellyfin-web\'s 10 s back and 30 s on when its settings cannot be read; the volume in its steps', async () => {
  const { e, c } = setup();
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  assert.deepEqual(c.getSnapshot().skips, { back: 10, forward: 30 });
  e.at(50);
  c.fastForward();
  assert.equal(c.getSnapshot().position, 80);
  c.setVolume(0.125);
  c.stepVolume(1);
  assert.equal(Math.round(e.engine.state().volume * 1e6) / 1e6, 0.140608);
  c.stepVolume(-2);
  assert.equal(Math.round(e.engine.state().volume * 1e6) / 1e6, 0.110592);
  c.dispose();
});

// Subtitles added from the player's search: Jellyfin 12.1 lists external subtitles first and numbers every stream
// again (checked on a throwaway 12.1, 12/10/2026).
const BEFORE_ADDING: MediaStream[] = [
  { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsExternal: true, Path: '/m/Film.fre.srt' },
  { Index: 1, Type: 'Video', Codec: 'h264', ReferenceFrameRate: 25 },
  { Index: 2, Type: 'Audio', Codec: 'aac', Language: 'eng', IsDefault: true },
  { Index: 3, Type: 'Audio', Codec: 'ac3', Language: 'fre' },
  { Index: 4, Type: 'Subtitle', Codec: 'ass', Language: 'eng' },
];
const AFTER_ADDING: MediaStream[] = [
  { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsExternal: true, Path: '/m/Film.eng.srt' },
  ...BEFORE_ADDING.map((st) => ({ ...st, Index: st.Index + 1 })),
];

test('subtitles added while a file plays: found once listed, the audio found again by what it is, shown beside the file', async () => {
  const streams = { current: BEFORE_ADDING };
  let waits = 0;
  // Jellyfin lists them on the third look.
  const { log, server, e, c } = setup({ streams, sleep: async () => { if (++waits === 3) streams.current = AFTER_ADDING; } });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  e.at(30);
  log.length = 0;
  const first = server.find('/Items/film').length;
  assert.equal(await c.showAddedSubtitle('eng'), 'shown');
  assert.equal(server.find('/Items/film').length - first, 3);
  // No new stream: PlaybackInfo for the new track's address only, the file playing on.
  assert.deepEqual(log.filter((l) => !l.startsWith('GET')), ['POST /Items/film/PlaybackInfo', 'track /Videos/film/film/Subtitles/0/0/Stream.vtt (vtt)', 'POST /Sessions/Playing/Progress']);
  const info = server.find('/Items/film/PlaybackInfo').at(-1)!.body!;
  assert.deepEqual([info.AudioStreamIndex, info.SubtitleStreamIndex], [3, 0]);
  const snap = c.getSnapshot();
  assert.deepEqual([snap.audio, snap.subtitle, snap.subtitlePlan?.kind, snap.source?.MediaStreams?.length, snap.method], [3, 0, 'external', 6, 'DirectPlay']);
  const progress = server.find('/Sessions/Playing/Progress').at(-1)!.body!;
  assert.deepEqual([progress.AudioStreamIndex, progress.SubtitleStreamIndex, progress.PlaySessionId], [3, 0, 'ps1']);
  // The tracks kept for the next episode are the new list's.
  assert.equal(c.currentTracks().streams.length, 6);
  c.dispose();
});

test('subtitles added while an HLS stream plays: asked again at the same position with the new numbers', async () => {
  const streams = { current: BEFORE_ADDING };
  const { log, server, e, c } = setup({ streams });
  await c.start({ itemId: 'film', startSeconds: 0 });
  c.setAudio(3);
  await flush();
  assert.equal(c.getSnapshot().method, 'Transcode');
  e.at(75);
  log.length = 0;
  streams.current = AFTER_ADDING;
  assert.equal(await c.showAddedSubtitle('eng'), 'shown');
  await flush();
  assert.deepEqual(log.filter((l) => !l.startsWith('GET')).slice(0, 4), ['unload', 'DELETE /Videos/ActiveEncodings', 'POST /Items/film/PlaybackInfo', 'load hls @75']);
  const info = server.find('/Items/film/PlaybackInfo').at(-1)!.body!;
  // The French audio was 3, it is 4 now; the new subtitles are 0.
  assert.deepEqual([info.AudioStreamIndex, info.SubtitleStreamIndex], [4, 0]);
  assert.deepEqual([c.getSnapshot().audio, c.getSnapshot().subtitle], [4, 0]);
  assert.equal(server.find('/Sessions/Playing/Stopped').length, 0);
  c.dispose();
});

test('subtitles added but never listed: "missing" after a minute of looks, nothing changed; the player left: "gone"', async () => {
  const { log, server, c } = setup({ streams: { current: BEFORE_ADDING } });
  await c.start({ itemId: 'film', startSeconds: 0 });
  await flush();
  log.length = 0;
  const first = server.find('/Items/film').length;
  assert.equal(await c.showAddedSubtitle('eng'), 'missing');
  assert.equal(server.find('/Items/film').length - first, 40);
  assert.deepEqual(log.filter((l) => !l.startsWith('GET')), []);
  assert.deepEqual([c.getSnapshot().audio, c.getSnapshot().subtitle], [2, -1]);

  const waiting = c.showAddedSubtitle('eng');
  c.dispose();
  assert.equal(await waiting, 'gone');
});

test('a play queue (« Tout lire à partir d\'ici », a playlist): its next and previous videos at their places, whatever they are', async () => {
  const { server, c } = setup();
  const request = server.client.request.bind(server.client);
  const asked: unknown[] = [];
  server.client.request = (async (method: 'GET' | 'POST' | 'DELETE', path: string, options?: RequestOptions) => {
    if (path === '/Items' && options?.query?.ids) {
      asked.push(options.query.ids);
      return { Items: [{ Id: 'b', Name: 'B', Type: 'Movie', MediaType: 'Video' }, { Id: 'z', Name: 'Z', Type: 'Episode', MediaType: 'Video' }] };
    }
    return request(method, path, options);
  }) as typeof server.client.request;
  await c.start({ itemId: 'film', startSeconds: 0, queue: { ids: ['z', 'film', 'b'], at: 1 } });
  await flush();
  let s = c.getSnapshot();
  assert.deepEqual([s.next?.Id, s.previous?.Id, s.queued, s.nextChecked], ['b', 'z', { next: 2, previous: 0 }, true]);
  assert.deepEqual(asked, [['b', 'z']], 'both in one call');
  // The last one: nothing after it.
  await c.start({ itemId: 'film', startSeconds: 0, queue: { ids: ['z', 'film'], at: 1 } });
  await flush();
  s = c.getSnapshot();
  assert.deepEqual([s.next, s.previous?.Id, s.queued], [null, 'z', { next: null, previous: 0 }]);
  // Not at its place (an old address): no queue.
  await c.start({ itemId: 'film', startSeconds: 0, queue: { ids: ['film', 'b'], at: 1 } });
  await flush();
  assert.equal(c.getSnapshot().queued, null);
  c.dispose();
});

// ------------------------------------------------------------------ PGS, Apple's player (23/10/2026)

const withPgs = () => ({ current: [...filmSource().MediaStreams!, { Index: 5, Type: 'Subtitle', Codec: 'PGSSUB', Language: 'fre' } satisfies MediaStream] });
/** A PGS track with one empty set: "PG", its times, an END. */
const EMPTY_PGS = Uint8Array.from([0x50, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0x80, 0, 0]);

test('PGS subtitles: beside the video and read here, the file playing on; kept on a new stream; gone with no subtitles', async () => {
  const fetched: string[] = [];
  const { server, e, c } = setup({ streams: withPgs(), fetchBytes: async (url) => { fetched.push(new URL(url).pathname); return EMPTY_PGS; } });
  await c.start({ itemId: 'film', startSeconds: 0 });
  const profile = server.find('/Items/film/PlaybackInfo')[0]!.body!.DeviceProfile as DeviceProfile;
  assert.ok(profile.SubtitleProfiles.some((p) => p.Format === 'pgssub' && p.Method === 'External'));
  c.setSubtitle(5);
  await flush();
  assert.equal(server.find('/Items/film/PlaybackInfo').length, 1);
  assert.deepEqual(fetched, ['/Videos/film/film/Subtitles/5/0/Stream.pgssub']);
  assert.deepEqual(c.getSnapshot().pictures, { width: 0, height: 0, displays: [] });
  assert.equal(c.getSnapshot().method, 'DirectPlay');
  // Another audio track: a new stream, the pictures already read kept.
  e.at(10);
  c.setAudio(3);
  await flush();
  assert.equal(server.find('/Items/film/PlaybackInfo').length, 2);
  assert.equal(fetched.length, 1);
  assert.notEqual(c.getSnapshot().pictures, null);
  c.setSubtitle(-1);
  await flush();
  assert.equal(c.getSnapshot().pictures, null);
  c.dispose();
});

test('PGS subtitles ViewLok cannot read: the stream asked again with them burned in, as before; the log told', async () => {
  for (const answer of [() => Promise.reject(new Error('HTTP 500')), () => Promise.resolve(new TextEncoder().encode('<html>'))]) {
    const problems: PlaybackProblem[] = [];
    const { server, c } = setup({ streams: withPgs(), fetchBytes: answer, onProblem: (p) => problems.push(p) });
    await c.start({ itemId: 'film', startSeconds: 0 });
    c.setSubtitle(5);
    await flush();
    const infos = server.find('/Items/film/PlaybackInfo');
    assert.equal(infos.length, 2);
    assert.equal(infos[1]!.body!.SubtitleStreamIndex, 5);
    assert.equal((infos[1]!.body!.DeviceProfile as DeviceProfile).SubtitleProfiles.some((p) => p.Format === 'pgssub'), false);
    const snap = c.getSnapshot();
    assert.deepEqual([snap.method, snap.subtitlePlan?.kind, snap.pictures], ['Transcode', 'burnedIn', null]);
    assert.match(problems[0]!.cause, /^PGS subtitles: Error: (HTTP 500|not a PGS track)$/);
    assert.equal(problems[0]!.recovered, true);
    c.dispose();
  }
});

test('Apple\'s player: HEVC and Dolby sound copied in fMP4; a stream it does not play asked again as before, once', async () => {
  const iphone = probeCaps({
    canPlayType: (t) => ([PROBES.h264, PROBES.aac, PROBES.hevc, PROBES.hevcMain10, PROBES.ac3, PROBES.eac3, NATIVE_HLS_TYPE, NATIVE_HLS_DOLBY_TYPE] as string[]).includes(t) ? 'maybe' : '',
    appleMobile: true,
  });
  const problems: PlaybackProblem[] = [];
  const { server, e, c } = setup({ caps: iphone, onProblem: (p) => problems.push(p) });
  await c.start({ itemId: 'film', startSeconds: 0 });
  // Another audio track: Jellyfin's stream.
  c.setAudio(3);
  await flush();
  const hls = (i: number) => (server.find('/Items/film/PlaybackInfo').at(i)!.body!.DeviceProfile as DeviceProfile).TranscodingProfiles
    .map((t) => [t.Container, t.VideoCodec, t.AudioCodec, t.MaxAudioChannels]);
  assert.deepEqual(hls(-1), [['mp4', 'hevc,h264', 'aac,ac3,eac3', '6'], ['ts', 'h264', 'aac', '2']]);
  // Apple's own player draws the subtitles in full screen: text only, PGS burned in.
  assert.deepEqual((server.find('/Items/film/PlaybackInfo').at(-1)!.body!.DeviceProfile as DeviceProfile).SubtitleProfiles.map((p) => p.Format), ['vtt', 'ass', 'ssa']);
  e.emit({ type: 'error', kind: 'media', detail: 'MEDIA_ERR_DECODE' });
  await flush();
  assert.deepEqual(hls(-1), [['ts', 'h264', 'aac', '2']]);
  assert.equal(c.getSnapshot().phase, 'playing');
  assert.match(problems[0]!.cause, /\(safe stream asked\)$/);
  // The next video keeps it; a failure of that stream is one.
  e.emit({ type: 'error', kind: 'media', detail: 'MEDIA_ERR_DECODE' });
  await flush();
  assert.equal(c.getSnapshot().phase, 'error');
  c.dispose();
});
