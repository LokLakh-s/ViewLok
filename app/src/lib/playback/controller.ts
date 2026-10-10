// One video being watched: asks Jellyfin how to play it, feeds the media engine, changes
// tracks and quality at the same position, and keeps the server informed (playing,
// progress, stopped; its ffmpeg stopped). Screens read its state (subscribe/getSnapshot,
// for useSyncExternalStore) and call its methods; it knows nothing of React.
//
// Order on every change of stream and at the end (docs/SPIKE-LECTURE-WEB.md §4, pitfall 9):
// the engine is torn down first (hls.js asks nothing more), then the server is told.

import { t } from '@/i18n';
import { api } from '../jellyfin/api';
import { channelsQuery, neighbours, sortChannels } from '../liveTv';
import { errorMessage, isAbort, JellyfinError, type JellyfinClient } from '../jellyfin/client';
import type { BaseItem, MediaSegment, MediaSourceInfo, MediaStream, PlayMethod, UserConfiguration } from '../jellyfin/types';
import { displayPreferencesApi } from '../jellyfin/displayPreferences';
// Where jellyfin-web keeps a member's settings (userSettings.js): Jellyfin adds the jump lengths to them.
import { JELLYFIN_WEB_PREFS } from '../jellyfin/userSettings';
import { lastWatchedTracks } from '../lastWatched';
import { persistentStore, type KeyValueStore } from '../storage';
import type { EngineEvent, LiveCues, MediaEngine, TimeRange } from './engine';
import { nextEpisode, previousEpisode } from './episodes';
import { queueNeighbours } from './queue';
import { isAssUrl } from './ass';
import { isPgsUrl, parsePgs, type PgsTrack } from './pgs';
import { buildDeviceProfile, hlsEngine, withMaxWidth, withoutPictureSubtitles, withStyledSubtitlesAsText, type BrowserCaps, type DeviceProfile } from './profile';
import { playingPayload, progressPayload, PROGRESS_INTERVAL_MS, stoppedPayload, toSeconds, toTicks, type PlaybackSnapshot } from './progress';
import { DEFAULT_SEGMENTS, maxWidthFor, readDevicePrefs, type SegmentAction, type SegmentType } from './devicePrefs';
import { maxBitrateFor, readQualityCap, writeQualityCap, type Network } from './quality';
import { segmentAt, skippableSegments } from './segments';
import { trackStop } from './stopping';
import { audioStreams, needsAudioRemux, NO_SUBTITLE, planStream, playbackInfoBody, subtitleNeedsNewStream, subtitlePlan, type SubtitlePlan } from './stream';
import { addedSubtitle, carryOverTracks, initialTracks, languageName, sameStreamIndex, type TrackHints } from './tracks';
import {
  DEFAULT_SKIP_LENGTHS, frameSeconds, nextChapterStart, previousChapterStart, skipLengthsFrom, steppedRate, type SkipLengths,
} from './shortcuts';
import { DEFAULT_STILL_WATCHING, stillWatchingFrom } from './stillWatching';
import { steppedVolume } from './volume';

export type PlayerPhase = 'loading' | 'playing' | 'ended' | 'error';

export interface PlayerSnapshot {
  phase: PlayerPhase;
  item: BaseItem | null;
  config: UserConfiguration;
  /** The media source as PlaybackInfo answered it (subtitle delivery methods included). */
  source: MediaSourceInfo | null;
  method: PlayMethod | null;
  /** The file itself, or Jellyfin's HLS stream (« Statistiques de lecture »). */
  delivery: 'file' | 'hls' | null;
  audio: number | null;
  subtitle: number;
  subtitlePlan: SubtitlePlan;
  /**
   * Subtitles translated live by ViewLok's server shown (setLiveSubtitle), in place of a track: `subtitle` is then
   * NO_SUBTITLE (Jellyfin serves none); null otherwise.
   */
  liveSubtitle: { label: string } | null;
  /** The PGS pictures of the subtitles shown, once read (pgs.ts): the screen draws them; null otherwise. */
  pictures: PgsTrack | null;
  /** null: Auto (for the network the device is on). */
  qualityCap: number | null;
  /** On the server's network or not, once the server said (GET /System/Endpoint); null before. */
  network: Network | null;
  /** What to do with each kind of media segment (this device's "Lecture" settings). */
  segmentActions: Record<SegmentType, SegmentAction>;
  /** A new stream is on its way (track or quality change). */
  switching: boolean;
  /** The browser refused to start by itself: a press on "Lecture" is needed. */
  blocked: boolean;
  /** For the member, in their language. */
  error: string | null;
  segments: MediaSegment[];
  next: BaseItem | null;
  /** The episode before (Shift+P), found with the next one. */
  previous: BaseItem | null;
  /**
   * A play queue's (queue.ts: « Tout lire à partir d'ici », a playlist…): `next` and `previous` are its videos, at these
   * places in it; null: a series' episodes, or nothing.
   */
  queued: { next: number | null; previous: number | null } | null;
  /** Whether looking for a next episode is over (found or not). */
  nextChecked: boolean;
  position: number;
  duration: number;
  buffered: TimeRange[];
  paused: boolean;
  waiting: boolean;
  /** The first frame is on screen. */
  ready: boolean;
  volume: number;
  muted: boolean;
  /** Seconds the subtitles show later (earlier when negative); back to 0 for each new video. */
  subtitleOffset: number;
  /** The video plays again from the start when it ends; off for each new video. */
  repeat: boolean;
  /** The playing speed (1: normal); back to 1 for each new video. */
  rate: number;
  /** The member's jump lengths (jellyfin-web's settings): ←/J and →/L, the buttons, the media keys. */
  skips: SkipLengths;
  /** « Tu regardes toujours ? » after this many episodes without a gesture (stillWatching.ts); null: never. */
  stillWatching: number | null;
  /**
   * A live TV channel ("TV en direct", 18/10/2026): no going back nor forward, no segments; `next` and `previous` are
   * the channels after and before it (channel up and down), not episodes.
   */
  live: boolean;
}

/**
 * The copies kept on the phone (lib/offline/, the Android app): one is played from there, its file as it is, its text
 * subtitles from their files, its audio track chosen in the file; the server is neither asked nor told while it plays
 * (the position kept on the phone, sent once it answers).
 */
export interface OfflinePlayback {
  playable(itemId: string): {
    item: BaseItem; file: string; subtitles: readonly { index: number; path: string; format: 'vtt' | 'ass' }[]; config?: UserConfiguration | null;
  } | null;
  uri(path: string): string | null;
  readText(path: string): Promise<string | null>;
  record(itemId: string, seconds: number, played: boolean): void;
  sync(): Promise<void>;
}

/** Watched past this share of a video: played (Jellyfin's own rule, MaxResumePct 90). */
const PLAYED_SHARE = 0.9;

export interface ControllerDeps {
  client: JellyfinClient;
  /** Jellyfin's address (config.ts). */
  server: string;
  deviceId: string;
  token(): string | null;
  userId: string;
  caps: BrowserCaps;
  /**
   * The device profile, when the platform makes its own (the native app: nativeProfile.ts, from the device's
   * decoders; its player reads HLS itself); else built from `caps` (the browser's).
   */
  profile?: (o: { maxBitrate: number }) => DeviceProfile;
  /** A file's bytes (a PGS track): fetch by default; tests give theirs. */
  fetchBytes?(url: string, signal: AbortSignal): Promise<Uint8Array>;
  /** The screen's width in its own pixels (the "screen's" largest picture). */
  screenPixels?(): number;
  engine: MediaEngine;
  store?: KeyValueStore;
  /** A playback that failed, or fell back to Jellyfin's stream: for the gateway's log (lib/report). */
  onProblem?(problem: PlaybackProblem): void;
  /** Waits that long (tests make it instant). */
  sleep?(ms: number): Promise<void>;
  /** The copies kept on the phone (the Android app). */
  offline?: OfflinePlayback;
}

/** What the gateway's log needs to trace a playback failure. */
export interface PlaybackProblem {
  /** What the member read. */
  message: string;
  /** What actually failed: the engine's error, Jellyfin's ErrorCode, an exception. */
  cause: string;
  /** Another way was tried (a file the device could not read: Jellyfin's stream instead). */
  recovered: boolean;
  itemId: string;
  mediaSourceId: string | null;
  method: string | null;
  delivery: string | null;
  container: string | null;
  videoCodec: string | null;
  audioCodec: string | null;
  audio: number | null;
  subtitle: number | null;
  position: number;
}

const causeOf = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

/**
 * « Regarder ensemble » (together.ts): while set, the member's play, pause and seek go to the group (Jellyfin's
 * SyncPlay), which orders every member's video; the session drives it with localPlay, localPause and localSeek.
 */
export interface RemoteControl {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
}

export interface StartOptions {
  itemId: string;
  startSeconds: number;
  requested?: TrackHints;
  /** The previous episode's tracks, to keep alike (Remember*Selections). */
  carried?: CarriedTracks | null;
  /** The play queue the video is in, and its place there (queue.ts). */
  queue?: { ids: readonly string[]; at: number } | null;
}

export interface CarriedTracks {
  streams: MediaStream[];
  audio: number | null;
  subtitle: number;
}

interface PlaySession {
  playSessionId: string;
  mediaSourceId: string;
  method: PlayMethod;
  delivery: 'file' | 'hls';
  /** Playing sent: progress reports may follow. */
  started: boolean;
  /** Stopped already sent. */
  closed: boolean;
  /** The live stream PlaybackInfo opened for a channel, or null. */
  liveStreamId: string | null;
}

interface OpenOptions {
  position: number;
  audio: number | null;
  subtitle: number;
  enableDirectPlay: boolean;
  autoplay: boolean;
}

const VOLUME_KEY = 'lokview.volume';

/** Playing is reported once the video starts, or after this long whatever it does. */
const START_REPORT_WAIT_MS = 4000;
/** How long the start waits for the tracks of the series' episode last watched (lastWatchedTracks). */
const LAST_WATCHED_WAIT_MS = 2000;
/**
 * Subtitles just added: Jellyfin writes the file, then re-reads the item (QueueRefresh, high priority; under a second
 * for a small file on a throwaway 12.1). Asked this often, this long.
 */
const ADDED_SUBTITLE_POLL_MS = 1500;
const ADDED_SUBTITLE_WAIT_MS = 60_000;
const noop = () => {};

/** `p`, or 'timeout' after `ms`. */
function within<T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export const INITIAL_SNAPSHOT: PlayerSnapshot = {
  phase: 'loading', item: null, config: {}, source: null, method: null, delivery: null, audio: null, subtitle: NO_SUBTITLE,
  subtitlePlan: null, liveSubtitle: null, pictures: null, qualityCap: null, network: null, segmentActions: DEFAULT_SEGMENTS, switching: false, blocked: false, error: null, segments: [], next: null,
  previous: null, queued: null, nextChecked: false, position: 0, duration: NaN, buffered: [], paused: true, waiting: false, ready: false, volume: 1, muted: false,
  subtitleOffset: 0, repeat: false, rate: 1, skips: DEFAULT_SKIP_LENGTHS, stillWatching: DEFAULT_STILL_WATCHING, live: false,
};

/** A file's bytes, by fetch (a PGS track: Jellyfin's address with its ApiKey). */
async function fetchFileBytes(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The subtitle offset's bounds, in seconds: the menus' slider goes as far (asked 11/10/2026; jellyfin-web's, ±30 s). */
export const MAX_SUBTITLE_OFFSET = 60;

/** The subtitle offset's steps in the players' menus, in seconds (and G / H on the web's keyboard: the small one). */
export const SUBTITLE_OFFSET_STEPS = [-1, -0.1, 0.1, 1] as const;

/** The member-facing text of a failure. */
export function playbackErrorText(e: unknown): string {
  if (e instanceof JellyfinError) {
    if (e.status === 404 || e.status === 400) return t('player.errors.notFound');
    if (e.status === 403) return t('player.errors.notAllowed');
  }
  return errorMessage(e);
}

export function playbackErrorCodeText(code: string): string {
  switch (code) {
    case 'NotAllowed': return t('player.errors.notAllowed');
    case 'RateLimitExceeded': return t('player.errors.rateLimit');
    default: return t('player.errors.noCompatibleStream');
  }
}

export class PlaybackController {
  private snap: PlayerSnapshot;
  private listeners = new Set<() => void>();
  private generation = 0;
  private networkAsked: Promise<Network> | null = null;
  /** The segments skipped by themselves in this video (each once: going back into one replays it). */
  private readonly skippedSegments = new Set<string>();
  private session: PlaySession | null = null;
  private itemId = '';
  /** The item's default media source (GET /Items): its id and streams. */
  private base: MediaSourceInfo | null = null;
  /** The copy on the phone being played (OfflinePlayback), or null. */
  private copy: ReturnType<OfflinePlayback['playable']> = null;
  /** Where the current stream was asked to start: the position until its first frame. */
  private openPosition = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private triedWithoutDirectPlay = false;
  /**
   * The stream every browser has played, asked after one that did not play (profile.ts `safe`: Apple's player in
   * MPEG-TS and H.264, no Dolby sound copied); kept for the player's life, the next videos would fail alike.
   */
  private safeStream = false;
  /** This video's PGS subtitles burned in by the server: ViewLok could not read a track of them. */
  private noPictureSubtitles = false;
  private picturesRequest: AbortController | null = null;
  /** The PGS track read or being read (its address). */
  private picturesUrl: string | null = null;
  /** The subtitles translated live being shown (setLiveSubtitle): their name and their cues as they come. */
  private live: { label: string; cues: LiveCues } | null = null;
  /** The pause state last seen on a ready stream, to report its changes; null on a new stream. */
  private reportedPaused: boolean | null = null;
  private disposed = false;
  /** The member's jump lengths are asked once per player. */
  private skipsAsked = false;
  private readonly store: KeyValueStore;
  private readonly unsubscribeEngine: () => void;
  /** « Regarder ensemble »: the group the member's gestures go to; null alone. */
  private remote: RemoteControl | null = null;

  constructor(private readonly deps: ControllerDeps) {
    this.store = deps.store ?? persistentStore;
    const volume = Number(this.store.get(VOLUME_KEY));
    if (this.store.get(VOLUME_KEY) !== null && Number.isFinite(volume)) deps.engine.setVolume(volume);
    this.snap = { ...INITIAL_SNAPSHOT, qualityCap: readQualityCap('away', this.store), segmentActions: readDevicePrefs(this.store).segments, ...this.media() };
    this.unsubscribeEngine = deps.engine.subscribe((e) => this.onEngine(e));
  }

  // ------------------------------------------------------------ store for React
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getSnapshot = () => this.snap;

  private set(patch: Partial<PlayerSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private media() {
    const s = this.deps.engine.state();
    return { position: s.position, duration: s.duration, buffered: s.buffered, paused: s.paused, waiting: s.waiting, ready: s.ready, volume: s.volume, muted: s.muted };
  }

  /** The position to report: the engine's once its first frame is there, the asked start before. */
  private position(): number {
    const s = this.deps.engine.state();
    return s.ready ? s.position : this.openPosition;
  }

  // ------------------------------------------------------------ start
  async start(o: StartOptions): Promise<void> {
    const gen = ++this.generation;
    this.itemId = o.itemId;
    this.openPosition = o.startSeconds;
    this.triedWithoutDirectPlay = false;
    this.noPictureSubtitles = false;
    this.dropPictures();
    this.live = null;
    this.skippedSegments.clear();
    this.set({
      ...INITIAL_SNAPSHOT, qualityCap: this.snap.qualityCap, network: this.snap.network, skips: this.snap.skips, stillWatching: this.snap.stillWatching,
      segmentActions: readDevicePrefs(this.store).segments,
      ...this.media(), position: o.startSeconds,
    });
    // A new video: its subtitles in time, played once, at normal speed.
    this.deps.engine.setSubtitleOffset(0);
    this.deps.engine.setLoop(false);
    this.deps.engine.setRate(1);
    if (!this.skipsAsked) {
      this.skipsAsked = true;
      void this.loadSkips();
    }
    // A copy on the phone: played from there, the server's item kept with it.
    const copy = this.deps.offline?.playable(o.itemId) ?? null;
    this.copy = copy;
    try {
      const [item, me, network] = copy
        ? [copy.item, await api.me(this.deps.client).catch(() => (copy.config ? { Configuration: copy.config } : null)), null]
        : await Promise.all([api.item(this.deps.client, o.itemId), api.me(this.deps.client), this.whereAmI()]);
      if (gen !== this.generation) return;
      // The ceiling of the network the device is on (the server said where it is).
      if (network && network !== this.snap.network) this.set({ network, qualityCap: readQualityCap(network, this.store) });
      if (item.IsFolder || item.MediaType !== 'Video') {
        this.fail(t('player.errors.notPlayable'), `not a video: ${item.Type}, ${item.MediaType}`);
        return;
      }
      const config = me?.Configuration ?? {};
      this.base = item.MediaSources?.[0] ?? null;
      const streams = this.base?.MediaStreams ?? [];
      // Not handed over by the episode before (another day, from a page): those of the series' episode last watched.
      const carried = o.carried ?? (copy ? null : await this.lastWatchedTracks(item, config, o.requested));
      if (gen !== this.generation) return;
      const tracks = initialTracks({
        streams,
        config,
        server: this.base ? { audio: this.base.DefaultAudioStreamIndex, subtitle: this.base.DefaultSubtitleStreamIndex } : null,
        requested: o.requested,
        carried: carried ? carryOverTracks(carried, streams, config) : undefined,
      });
      const live = item.Type === 'TvChannel';
      this.set({ item, config, live });
      void (live ? this.loadChannels(gen, item) : this.loadNext(gen, item, o.queue ?? null));
      await this.open(gen, { position: live ? 0 : o.startSeconds, audio: tracks.audio, subtitle: tracks.subtitle, enableDirectPlay: true, autoplay: true });
    } catch (e) {
      if (gen === this.generation && !isAbort(e)) this.fail(playbackErrorText(e), causeOf(e));
    }
  }

  /**
   * The tracks chosen in the series' episode last watched (lib/lastWatched.ts), for an episode whose own were not
   * chosen later, when the member keeps them (Remember*Selections) and asked for none; null past a short wait.
   */
  private async lastWatchedTracks(item: BaseItem, config: UserConfiguration, requested?: TrackHints): Promise<CarriedTracks | null> {
    if (item.Type !== 'Episode' || (config.RememberAudioSelections === false && config.RememberSubtitleSelections === false)) return null;
    if (requested?.audio != null && requested.subtitle != null) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LAST_WATCHED_WAIT_MS); });
    try {
      return await Promise.race([lastWatchedTracks(this.deps.client, item).catch(() => null), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** What PlaybackInfo answers for these tracks, at this position, under this device's quality. */
  private askPlaybackInfo(o: Pick<OpenOptions, 'position' | 'audio' | 'subtitle' | 'enableDirectPlay'>) {
    const { deps } = this;
    const maxBitrate = maxBitrateFor(this.snap.qualityCap);
    const hls = deps.profile ? 'native' : hlsEngine(deps.caps);
    const prefs = readDevicePrefs(this.store);
    const profile = deps.profile ? deps.profile({ maxBitrate }) : buildDeviceProfile(deps.caps, { maxBitrate, hls, safe: this.safeStream });
    const body = playbackInfoBody({
      userId: deps.userId,
      mediaSourceId: this.base?.Id ?? this.itemId,
      audioIndex: o.audio,
      subtitleIndex: o.subtitle,
      startTicks: toTicks(o.position),
      maxBitrate,
      profile: withStyledSubtitlesAsText(withMaxWidth(this.noPictureSubtitles ? withoutPictureSubtitles(profile) : profile,
        maxWidthFor(prefs, deps.screenPixels?.() ?? 0)), prefs.ownStyleEverywhere),
      enableDirectPlay: o.enableDirectPlay && !needsAudioRemux(this.base ?? undefined, o.audio),
      live: this.snap.live,
    });
    return api.playbackInfo(deps.client, this.itemId, body);
  }

  /** Asks PlaybackInfo for a stream and plays it. */
  private async open(gen: number, o: OpenOptions): Promise<void> {
    if (this.copy) return this.openCopy(gen, o);
    const { deps } = this;
    const token = deps.token();
    if (!token) return;
    const hls = deps.profile ? 'native' : hlsEngine(deps.caps);
    const mediaSourceId = this.base?.Id ?? this.itemId;
    const res = await this.askPlaybackInfo(o);
    if (gen !== this.generation) return;
    if (res.ErrorCode) {
      this.fail(playbackErrorCodeText(res.ErrorCode), `PlaybackInfo ErrorCode ${res.ErrorCode}`);
      return;
    }
    const plan = planStream(res, { server: deps.server, itemId: this.itemId, mediaSourceId, deviceId: deps.deviceId, token, subtitleIndex: o.subtitle });
    if (!plan) {
      this.fail(t('player.errors.noCompatibleStream'), `PlaybackInfo: no playable source among ${res.MediaSources?.length ?? 0}`);
      return;
    }
    if (plan.delivery === 'hls' && !hls) {
      this.fail(t('player.errors.unsupported'), 'an HLS stream and no HLS engine');
      return;
    }
    this.session = {
      playSessionId: plan.playSessionId, mediaSourceId: plan.source.Id, method: plan.method, delivery: plan.delivery, started: false, closed: false,
      liveStreamId: plan.source.LiveStreamId ?? null,
    };
    this.reportedPaused = null;
    this.openPosition = o.position;
    this.set({
      phase: 'playing', source: plan.source, method: plan.method, delivery: plan.delivery, audio: o.audio, subtitle: o.subtitle,
      subtitlePlan: plan.subtitle, error: null, blocked: false,
    });
    await deps.engine.load({ delivery: plan.delivery, url: plan.url, startSeconds: o.position });
    if (gen !== this.generation) return;
    if (plan.delivery === 'file') this.chooseFileAudio(o.audio);
    this.showSubtitle(plan.subtitle);
    this.startTimer();
    if (!this.snap.live && plan.source.HasSegments !== false && !this.snap.segments.length) void this.loadSegments(gen);
    if (o.autoplay) {
      const result = await within(deps.engine.play(), START_REPORT_WAIT_MS);
      if (gen !== this.generation) return;
      if (result === 'blocked') this.set({ blocked: true });
    }
    this.report('start');
  }

  /** A copy on the phone: its file as it is, its tracks chosen here; nothing asked of the server. */
  private async openCopy(gen: number, o: OpenOptions): Promise<void> {
    const { deps } = this;
    const url = this.copy ? deps.offline?.uri(this.copy.file) : null;
    const source = this.base;
    if (!url || !source) {
      this.fail(t('player.errors.notFound'), 'offline copy without its file');
      return;
    }
    this.session = { playSessionId: 'offline', mediaSourceId: source.Id, method: 'DirectPlay', delivery: 'file', started: false, closed: false, liveStreamId: null };
    this.reportedPaused = null;
    this.openPosition = o.position;
    const subtitle = this.copySubtitle(o.subtitle);
    this.set({
      phase: 'playing', source, method: 'DirectPlay', delivery: 'file', audio: o.audio, subtitle: subtitle ? o.subtitle : NO_SUBTITLE,
      subtitlePlan: subtitle, error: null, blocked: false,
    });
    await deps.engine.load({ delivery: 'file', url, startSeconds: o.position });
    if (gen !== this.generation) return;
    this.chooseFileAudio(o.audio);
    this.showSubtitle(subtitle);
    this.startTimer();
    if (source.HasSegments !== false && !this.snap.segments.length) void this.loadSegments(gen);
    if (o.autoplay) {
      const result = await within(deps.engine.play(), START_REPORT_WAIT_MS);
      if (gen !== this.generation) return;
      if (result === 'blocked') this.set({ blocked: true });
    }
    this.report('start');
  }

  /** A text track of the copy, from its file beside the video; none when it was not kept (pictures stay online). */
  private copySubtitle(index: number | null): SubtitlePlan {
    const kept = this.copy?.subtitles.find((s) => s.index === index);
    const stream = kept && this.base?.MediaStreams?.find((s) => s.Index === kept.index);
    const url = kept && this.deps.offline?.uri(kept.path);
    return kept && stream && url ? { kind: 'external', index: kept.index, url, stream } : null;
  }

  /**
   * A file played as it is (a copy, or a direct play): its audio track chosen in the player, by its rank among the
   * file's own, when it has more than one. Left alone, ExoPlayer plays the track flagged default, else the one in the
   * phone's language, not always the first.
   */
  private chooseFileAudio(index: number | null) {
    const audio = this.base ? audioStreams(this.base) : [];
    const rank = index === null || audio.length < 2 ? -1 : audio.findIndex((s) => s.Index === index);
    if (rank >= 0) this.deps.engine.setAudioTrack?.(rank);
  }

  private showSubtitle(plan: SubtitlePlan) {
    // No track, subtitles translated live chosen: theirs (again, after a new stream).
    if (!plan && this.live) {
      this.dropPictures();
      this.deps.engine.setTextTrack({ url: '', format: 'vtt', language: 'fre', label: this.live.label, live: this.live.cues });
      return;
    }
    const pgs = plan?.kind === 'external' && isPgsUrl(plan.url) ? plan.url : null;
    // The same PGS track on a new stream (another quality, another audio track): kept, not fetched again.
    if (pgs && pgs === this.picturesUrl) {
      this.deps.engine.setTextTrack(null);
      return;
    }
    this.dropPictures();
    if (plan?.kind !== 'external') {
      this.deps.engine.setTextTrack(null);
      return;
    }
    if (pgs) {
      this.deps.engine.setTextTrack(null);
      this.loadPictures(pgs);
      return;
    }
    const s = plan.stream;
    const kept = this.copy?.subtitles.find((x) => x.index === plan.index);
    const offline = this.deps.offline;
    this.deps.engine.setTextTrack({
      url: plan.url, format: kept ? kept.format : isAssUrl(plan.url) ? 'ass' : 'vtt', language: s.Language ?? 'und', label: languageName(s.Language) ?? s.Title ?? s.Codec ?? '',
      ...(kept && offline ? { load: () => offline.readText(kept.path) } : {}),
    });
  }

  /**
   * A PGS track: its file fetched and read here (pgs.ts), its pictures drawn by the screen. One that cannot be: this
   * video's stream asked again with it burned in, as before 23/10/2026.
   */
  private loadPictures(url: string) {
    const request = new AbortController();
    this.picturesRequest = request;
    this.picturesUrl = url;
    const fetchBytes = this.deps.fetchBytes ?? fetchFileBytes;
    fetchBytes(url, request.signal).then((bytes) => {
      if (request !== this.picturesRequest) return;
      if (bytes.length && (bytes[0] !== 0x50 || bytes[1] !== 0x47)) throw new Error('not a PGS track');
      this.picturesRequest = null;
      this.set({ pictures: parsePgs(bytes) });
    }).catch((e: unknown) => {
      if (request !== this.picturesRequest || isAbort(e) || this.snap.phase !== 'playing') return;
      this.dropPictures();
      this.noPictureSubtitles = true;
      this.tell(t('player.errors.media'), `PGS subtitles: ${causeOf(e)}`, true);
      void this.reopen({});
    });
  }

  private dropPictures() {
    this.picturesRequest?.abort();
    this.picturesRequest = null;
    this.picturesUrl = null;
    if (this.snap.pictures) this.set({ pictures: null });
  }

  private async loadSegments(gen: number) {
    try {
      const res = await api.mediaSegments(this.deps.client, this.itemId);
      // The kinds this device does nothing with are left out (no button, no skip).
      const actions = this.snap.segmentActions;
      if (gen === this.generation) this.set({ segments: skippableSegments(res.Items ?? []).filter((s) => (actions[s.Type as SegmentType] ?? 'None') !== 'None') });
    } catch {
      // No segments: no button.
    }
  }

  private async loadNext(gen: number, item: BaseItem, queue: StartOptions['queue']) {
    let next: BaseItem | null = null;
    let previous: BaseItem | null = null;
    // A play queue's videos come first: its own next and previous, whatever they are.
    const around = queue ? queueNeighbours(queue.ids, queue.at, item.Id) : null;
    if (around) {
      try {
        const wanted = [around.next?.id, around.previous?.id].filter((id): id is string => !!id);
        // Only those the member may see come back (cardsByIds).
        const cards = wanted.length ? (await api.cardsByIds(this.deps.client, wanted)).Items : [];
        const find = (id: string | undefined) => (id ? cards.find((c) => c.Id.replace(/-/g, '').toLowerCase() === id.replace(/-/g, '').toLowerCase()) ?? null : null);
        next = find(around.next?.id);
        previous = find(around.previous?.id);
      } catch {
        // No next video offered.
      }
      if (gen === this.generation || this.itemId === item.Id) {
        this.set({ next, previous, queued: { next: next ? around.next!.at : null, previous: previous ? around.previous!.at : null }, nextChecked: true });
      }
      return;
    }
    if (item.Type === 'Episode' && item.SeriesId) {
      try {
        const around = (await api.adjacentEpisodes(this.deps.client, item.SeriesId, item.Id)).Items;
        next = nextEpisode(around, item.Id);
        previous = previousEpisode(around, item.Id);
      } catch {
        // No next episode offered.
      }
    }
    if (gen === this.generation || this.itemId === item.Id) this.set({ next, previous, nextChecked: true });
  }

  /** A channel's neighbours, in the guide's order (lib/liveTv.ts): the player's channel up and down. */
  private async loadChannels(gen: number, item: BaseItem) {
    let around: ReturnType<typeof neighbours> = { previous: null, next: null };
    try {
      around = neighbours(sortChannels((await api.liveChannels(this.deps.client, channelsQuery(this.deps.userId))).Items), item.Id);
    } catch {
      // No channel up and down.
    }
    if (gen === this.generation || this.itemId === item.Id) this.set({ ...around, nextChecked: true });
  }

  private async loadSkips() {
    try {
      const prefs = await displayPreferencesApi.get(this.deps.client, JELLYFIN_WEB_PREFS.id, this.deps.userId, JELLYFIN_WEB_PREFS.client);
      if (!this.disposed) this.set({ skips: skipLengthsFrom(prefs.CustomPrefs), stillWatching: stillWatchingFrom(prefs.CustomPrefs) });
    } catch {
      // jellyfin-web's defaults.
    }
  }

  // ------------------------------------------------------------ reporting
  private playback(positionSeconds = this.position()): PlaybackSnapshot | null {
    const s = this.session;
    if (!s) return null;
    const e = this.deps.engine.state();
    return {
      itemId: this.itemId, mediaSourceId: s.mediaSourceId, playSessionId: s.playSessionId, playMethod: s.method,
      positionSeconds, paused: e.paused, muted: e.muted, volume: e.volume, audioIndex: this.snap.audio, subtitleIndex: this.snap.subtitle,
      liveStreamId: s.liveStreamId,
    };
  }

  private report(kind: 'start' | 'progress') {
    const s = this.session;
    if (!s || s.closed || (kind === 'progress' && !s.started)) return;
    if (this.copy) {
      // A copy: the position kept on the phone, the server told later.
      if (kind === 'start') s.started = true;
      this.deps.offline?.record(this.itemId, this.position(), false);
      return;
    }
    const p = this.playback();
    if (!p) return;
    if (kind === 'start') s.started = true;
    api.reportPlayback(this.deps.client, kind, kind === 'start' ? playingPayload(p) : progressPayload(p)).catch(noop);
  }

  private startTimer() {
    if (this.timer) return;
    this.timer = setInterval(() => this.report('progress'), PROGRESS_INTERVAL_MS);
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Tells the server this play session is over: Stopped (it keeps the position, and stops
   * its ffmpeg), and for an HLS stream DELETE ActiveEncodings too. Once per session.
   */
  private closeSession(o: { positionSeconds: number; keepalive: boolean; failed?: boolean }) {
    const s = this.session;
    if (!s || s.closed) return;
    if (this.copy) {
      s.closed = true;
      const offline = this.deps.offline;
      if (!offline || o.failed) return;
      const duration = toSeconds(this.snap.item?.RunTimeTicks);
      const played = duration > 0 && o.positionSeconds >= duration * PLAYED_SHARE;
      offline.record(this.itemId, played ? 0 : o.positionSeconds, played);
      void offline.sync();
      return;
    }
    const p = this.playback(o.positionSeconds);
    s.closed = true;
    if (p) trackStop(api.reportPlayback(this.deps.client, 'stopped', stoppedPayload(p, o.failed), o.keepalive).catch(noop));
    if (s.delivery === 'hls') api.stopEncoding(this.deps.client, this.deps.deviceId, s.playSessionId, o.keepalive).catch(noop);
  }

  /** A change of stream at the same position: the old one ends quietly (no Stopped), its ffmpeg stops. */
  private async reopen(o: Partial<OpenOptions>) {
    const gen = ++this.generation;
    const position = this.position();
    const wasPaused = this.deps.engine.state().paused && this.snap.ready;
    const old = this.session;
    this.deps.engine.unload();
    this.set({ switching: true, position });
    if (old && !old.closed && old.delivery === 'hls') {
      old.closed = true;
      await api.stopEncoding(this.deps.client, this.deps.deviceId, old.playSessionId).catch(noop);
      // A channel's stream is opened again with the new one: the old one is released (no Stopped to close it).
      if (old.liveStreamId) await api.closeLiveStream(this.deps.client, old.liveStreamId).catch(noop);
      if (gen !== this.generation) return;
    }
    try {
      await this.open(gen, {
        position, audio: this.snap.audio, subtitle: this.snap.subtitle, enableDirectPlay: !this.triedWithoutDirectPlay,
        autoplay: !wasPaused, ...o,
      });
    } catch (e) {
      if (gen === this.generation && !isAbort(e)) this.fail(playbackErrorText(e), causeOf(e));
    } finally {
      if (gen === this.generation) this.set({ switching: false });
    }
  }

  /** On the server's network or not: asked once per player (GET /System/Endpoint); away when it cannot say. */
  private whereAmI(): Promise<Network> {
    this.networkAsked ??= this.deps.client.request<{ IsInNetwork?: boolean }>('GET', '/System/Endpoint')
      .then((r) => (r?.IsInNetwork ? 'home' as const : 'away' as const), () => 'away' as const);
    return this.networkAsked;
  }

  /** A segment this device skips by itself ("Passer"): once, as soon as the video is in it (jellyfin-web's Skip). */
  private autoSkip() {
    // Together, nobody's device moves the group by itself: the « Passer » button asks it.
    if (this.remote) return;
    const segment = segmentAt(this.snap.segments, toTicks(this.snap.position));
    if (!segment || this.snap.segmentActions[segment.Type as SegmentType] !== 'Skip') return;
    const key = `${segment.Type}:${segment.StartTicks}`;
    if (this.skippedSegments.has(key)) return;
    this.skippedSegments.add(key);
    this.seek(toSeconds(segment.EndTicks));
  }

  // ------------------------------------------------------------ engine events
  private onEngine(e: EngineEvent) {
    if (this.disposed) return;
    switch (e.type) {
      case 'time':
      case 'state':
      case 'ready': {
        this.set(this.media());
        // Paused or playing again: said at once (a pause fires timeupdate before pause).
        const { ready, paused } = this.snap;
        if (ready && this.reportedPaused !== null && paused !== this.reportedPaused) this.report('progress');
        if (ready) this.reportedPaused = paused;
        if (!paused && this.snap.blocked) this.set({ blocked: false });
        if (ready && e.type === 'time') this.autoSkip();
        break;
      }
      case 'seeked':
        this.set(this.media());
        this.report('progress');
        break;
      case 'ended':
        this.onEnded();
        break;
      case 'error':
        this.onError(e.kind, e.detail);
        break;
    }
  }

  private onEnded() {
    // A live stream has no end: one that stops is a failure, offered again (never the next channel by itself).
    if (this.snap.live) {
      this.fail(t('player.errors.liveEnded'), 'live stream ended');
      return;
    }
    const s = this.deps.engine.state();
    const end = Number.isFinite(s.duration) ? s.duration : toSeconds(this.snap.item?.RunTimeTicks);
    this.stopTimer();
    this.closeSession({ positionSeconds: end, keepalive: false });
    this.set({ ...this.media(), phase: 'ended' });
  }

  private onError(kind: 'media' | 'network' | 'unsupported', detail: string) {
    if (this.snap.phase !== 'playing') return;
    const cause = `engine ${kind}: ${detail}`;
    // A file the browser claimed to play but cannot: once, ask Jellyfin for a stream instead
    // (as jellyfin-web does).
    if (this.session?.delivery === 'file' && !this.triedWithoutDirectPlay && kind !== 'network' && !this.copy) {
      this.triedWithoutDirectPlay = true;
      this.tell(t('player.errors.media'), cause, true);
      void this.reopen({ enableDirectPlay: false, autoplay: true });
      return;
    }
    // A stream the browser did not play although it said it could (Apple's player in fMP4, Dolby sound copied:
    // 23/10/2026, untried on every device): once, the one every browser has played.
    if (this.session?.delivery === 'hls' && !this.safeStream && kind !== 'network' && !this.deps.profile && this.boldStream()) {
      this.safeStream = true;
      this.tell(t('player.errors.media'), `${cause} (safe stream asked)`, true);
      void this.reopen({ autoplay: true });
      return;
    }
    this.fail(t(kind === 'network' ? 'player.errors.stream' : kind === 'unsupported' ? 'player.errors.unsupported' : 'player.errors.media'), cause);
  }

  /** Whether the HLS stream playing is one only some browsers take: what `safe` leaves out (fMP4 for Apple's player, Dolby). */
  private boldStream(): boolean {
    const url = this.snap.source?.TranscodingUrl ?? '';
    const query = new URL(url, 'http://relative.invalid').searchParams;
    const audio = (query.get('AudioCodec') ?? '').toLowerCase();
    const apple = this.deps.caps.appleMobile && /\/master\.m3u8/i.test(url) && (query.get('SegmentContainer') ?? '').toLowerCase() === 'mp4';
    return apple || /(^|,)e?ac3(,|$)/.test(audio);
  }

  /** Tells the app's report what failed and how the playback stood (onProblem). */
  private tell(message: string, cause: string, recovered: boolean) {
    if (!this.deps.onProblem) return;
    const streams = this.base?.MediaStreams ?? [];
    const audio = this.snap.audio ?? null;
    try {
      this.deps.onProblem({
        message,
        cause,
        recovered,
        itemId: this.itemId,
        mediaSourceId: this.session?.mediaSourceId ?? this.base?.Id ?? null,
        method: this.session?.method ?? null,
        delivery: this.session?.delivery ?? null,
        container: this.base?.Container ?? null,
        videoCodec: streams.find((s) => s.Type === 'Video')?.Codec ?? null,
        audioCodec: (audio !== null ? streams.find((s) => s.Type === 'Audio' && s.Index === audio) : streams.find((s) => s.Type === 'Audio'))?.Codec ?? null,
        audio,
        subtitle: this.snap.subtitle ?? null,
        position: Math.round(this.position()),
      });
    } catch {
      // A report never stops the player.
    }
  }

  private fail(message: string, cause: string = message) {
    this.tell(message, cause, false);
    const position = this.position();
    this.generation++;
    this.stopTimer();
    this.deps.engine.unload();
    this.closeSession({ positionSeconds: position, keepalive: false, failed: true });
    this.set({ phase: 'error', error: message, switching: false, waiting: false, position });
  }

  // ------------------------------------------------------------ commands
  /** « Regarder ensemble » on (the group) or off (null). */
  setRemote(remote: RemoteControl | null) {
    this.remote = remote;
  }

  /** Whether the member watches with others (their gestures go to the group). */
  get together(): boolean {
    return this.remote !== null;
  }

  play() {
    if (this.remote && this.snap.phase === 'playing') {
      this.remote.play();
      return;
    }
    this.localPlay();
  }

  pause() {
    if (this.remote && this.snap.phase === 'playing') {
      this.remote.pause();
      return;
    }
    this.localPause();
  }

  /** Plays this video, whatever the group: the group's own orders (together.ts). */
  localPlay() {
    if (this.snap.phase === 'ended') {
      void this.restart(0);
      return;
    }
    if (this.snap.phase !== 'playing') return;
    void this.deps.engine.play().then((r) => { if (r === 'blocked') this.set({ blocked: true }); });
  }

  localPause() {
    if (this.snap.phase === 'playing') this.deps.engine.pause();
  }

  /** The player itself, now: the snapshot on screen may be one event late. */
  isPlaying(): boolean {
    return this.snap.phase === 'playing' && !this.deps.engine.state().paused;
  }

  togglePlay() {
    if (this.isPlaying()) this.pause();
    else this.play();
  }

  seek(seconds: number) {
    if (this.remote && this.snap.phase === 'playing' && !this.snap.live) {
      this.remote.seek(this.clampSeek(seconds));
      return;
    }
    this.localSeek(seconds);
  }

  private clampSeek(seconds: number) {
    const duration = this.snap.duration;
    return Math.max(0, Number.isFinite(duration) ? Math.min(seconds, Math.max(0, duration - 0.5)) : seconds);
  }

  /** Moves this video, whatever the group: the group's own orders (together.ts). */
  localSeek(seconds: number) {
    // Live: what is on now, nothing else.
    if (this.snap.live) return;
    const target = this.clampSeek(seconds);
    if (this.snap.phase === 'ended') {
      void this.restart(target);
      return;
    }
    if (this.snap.phase !== 'playing') return;
    this.deps.engine.seek(target);
    this.set({ position: target });
  }

  seekBy(delta: number) {
    this.seek(this.position() + delta);
  }

  /** Back by the member's jump length (jellyfin-web's rewind). */
  rewind() {
    this.seekBy(-this.snap.skips.back);
  }

  /** On by the member's jump length (jellyfin-web's fastForward). */
  fastForward() {
    this.seekBy(this.snap.skips.forward);
  }

  /** To that share of the video (0–100). */
  seekPercent(percent: number) {
    const duration = Number.isFinite(this.snap.duration) && this.snap.duration > 0 ? this.snap.duration : toSeconds(this.snap.item?.RunTimeTicks);
    if (duration > 0) this.seek((duration * percent) / 100);
  }

  /** One picture back or on, only while paused (jellyfin-web's seekFrames). */
  seekFrames(frames: number) {
    if (this.snap.phase !== 'playing' || !this.deps.engine.state().paused) return;
    const video = (this.snap.source?.MediaStreams ?? []).find((s) => s.Type === 'Video');
    if (!video) return;
    this.seekBy(frames * frameSeconds(video.ReferenceFrameRate));
  }

  /** To the next chapter's start; false when none follows (the next episode then). */
  nextChapter(): boolean {
    const at = nextChapterStart(this.snap.item?.Chapters, this.position());
    if (at === null) return false;
    this.seek(at);
    return true;
  }

  /** To the previous chapter's start (that of the current one, after its first 10 s). */
  previousChapter() {
    const at = previousChapterStart(this.snap.item?.Chapters, this.position());
    if (at !== null) this.seek(at);
  }

  setVolume(volume: number) {
    const v = Math.min(1, Math.max(0, volume));
    this.deps.engine.setVolume(v);
    if (v > 0 && this.deps.engine.state().muted) this.deps.engine.setMuted(false);
    this.store.set(VOLUME_KEY, String(v));
  }

  toggleMute() {
    this.deps.engine.setMuted(!this.deps.engine.state().muted);
  }

  /** The volume a few steps up or down (the arrows, the wheel). */
  stepVolume(steps: number) {
    this.setVolume(steppedVolume(this.deps.engine.state().volume, steps));
  }

  setRate(rate: number) {
    if (rate === this.snap.rate) return;
    this.deps.engine.setRate(rate);
    this.set({ rate });
  }

  /** A speed faster or slower (Shift+. and Shift+,). */
  stepRate(steps: number) {
    this.setRate(steppedRate(this.snap.rate, steps));
  }

  setAudio(index: number) {
    if (index === this.snap.audio || this.snap.phase !== 'playing') return;
    if (this.copy) {
      // A copy: the track chosen in the file, the video goes on.
      this.chooseFileAudio(index);
      this.set({ audio: index });
      return;
    }
    // Online, another track needs a new stream (a remux when the player could pick the wrong one: needsAudioRemux).
    void this.reopen({ audio: index });
  }

  setSubtitle(index: number) {
    const { source, subtitlePlan: current } = this.snap;
    if ((index === this.snap.subtitle && !this.live) || this.snap.phase !== 'playing' || !source) return;
    // Another choice ends the subtitles translated live ("Aucun" included).
    this.dropLive();
    if (this.copy) {
      const plan = this.copySubtitle(index);
      this.showSubtitle(plan);
      this.set({ subtitle: plan ? index : NO_SUBTITLE, subtitlePlan: plan });
      return;
    }
    if (subtitleNeedsNewStream(current, source, index)) {
      void this.reopen({ subtitle: index });
      return;
    }
    // A WebVTT file beside the video (or none): swapped here, the stream goes on.
    const next = subtitlePlan(source, index, { server: this.deps.server, token: this.deps.token() ?? '' }, false);
    this.showSubtitle(next);
    this.set({ subtitle: index, subtitlePlan: next });
    this.report('progress');
  }

  /**
   * Subtitles just added to this video (lib/subtitles.ts download, from the player's search): waits for Jellyfin to
   * list them, then shows them. Jellyfin numbers every stream again (lib/playback/tracks.ts addedSubtitle), so the
   * tracks playing are found again by what they are. A file plays on, the new subtitles beside it; an HLS stream is
   * asked again at the same position (its ffmpeg would read the old numbers). 'missing': not listed in time;
   * 'gone': the player left this video meanwhile.
   */
  async showAddedSubtitle(language?: string | null): Promise<'shown' | 'missing' | 'gone'> {
    const itemId = this.itemId;
    const before = this.base?.MediaStreams ?? [];
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const left = () => this.disposed || this.itemId !== itemId;
    let found: { source: MediaSourceInfo; index: number } | null = null;
    for (let waited = 0; !found && waited < ADDED_SUBTITLE_WAIT_MS; waited += ADDED_SUBTITLE_POLL_MS) {
      await sleep(ADDED_SUBTITLE_POLL_MS);
      if (left()) return 'gone';
      try {
        const sources = (await api.item(this.deps.client, itemId)).MediaSources ?? [];
        const source = sources.find((m) => m.Id === this.base?.Id) ?? sources[0];
        const stream = source && addedSubtitle(before, source.MediaStreams ?? [], language);
        if (source && stream) found = { source, index: stream.Index };
      } catch {
        // Asked again.
      }
      if (left()) return 'gone';
    }
    if (!found) return 'missing';
    const { source, index } = found;
    // The file of subtitles translated live, now listed: it takes their place.
    this.dropLive();
    const now = this.snap.audio;
    const audio = now === null ? null : sameStreamIndex(before, source.MediaStreams ?? [], now) ?? source.DefaultAudioStreamIndex ?? null;
    this.base = source;
    if (this.snap.phase !== 'playing') {
      // Ended or failed: played again with them.
      this.set({ audio, subtitle: index });
      return 'shown';
    }
    if (this.session?.delivery === 'file' && !this.snap.switching) {
      try {
        const session = this.session;
        const res = await this.askPlaybackInfo({ position: this.position(), audio, subtitle: index, enableDirectPlay: !this.triedWithoutDirectPlay });
        if (left()) return 'gone';
        const fresh = res.MediaSources?.find((m) => m.Id === session.mediaSourceId);
        const plan = fresh && subtitlePlan(fresh, index, { server: this.deps.server, token: this.deps.token() ?? '' }, false);
        if (fresh && plan?.kind === 'external' && this.session === session && !this.snap.switching) {
          this.showSubtitle(plan);
          this.set({ source: fresh, audio, subtitle: index, subtitlePlan: plan });
          this.report('progress');
          return 'shown';
        }
      } catch {
        // A new stream instead.
      }
      if (left()) return 'gone';
    }
    void this.reopen({ audio, subtitle: index });
    return 'shown';
  }

  /**
   * Subtitles translated live by ViewLok's server (lib/subtitleTranslation.ts, asked 17/11/2026): their cues shown as
   * they come, in place of a track; Jellyfin is told of none (it serves none). Another track chosen, or another video,
   * ends them; subtitles in the picture need a stream without them first.
   */
  setLiveSubtitle(o: { label: string; cues: LiveCues }) {
    const { source, subtitlePlan: current } = this.snap;
    if (this.snap.phase !== 'playing' || !source) return;
    this.live = o;
    this.set({ liveSubtitle: { label: o.label } });
    if (!this.copy && current?.kind === 'burnedIn') {
      void this.reopen({ subtitle: NO_SUBTITLE });
      return;
    }
    this.showSubtitle(null);
    this.set({ subtitle: NO_SUBTITLE, subtitlePlan: null });
    this.report('progress');
  }

  private dropLive() {
    if (!this.live) return;
    this.live = null;
    this.set({ liveSubtitle: null });
  }

  /** Shows the subtitles later (positive) or earlier, to the tenth of a second, within ±60 s. */
  setSubtitleOffset(seconds: number) {
    const next = Math.round(Math.min(MAX_SUBTITLE_OFFSET, Math.max(-MAX_SUBTITLE_OFFSET, seconds)) * 10) / 10;
    if (next === this.snap.subtitleOffset) return;
    this.deps.engine.setSubtitleOffset(next);
    this.set({ subtitleOffset: next });
  }

  /** Plays the video again from the start when it ends, instead of what comes next. */
  setRepeat(on: boolean) {
    if (on === this.snap.repeat) return;
    this.deps.engine.setLoop(on);
    this.set({ repeat: on });
  }

  setQuality(cap: number | null) {
    if (cap === this.snap.qualityCap) return;
    writeQualityCap(cap, this.snap.network ?? 'away', this.store);
    this.set({ qualityCap: cap });
    // A copy plays as it is: no other quality to ask for.
    if (this.snap.phase === 'playing' && !this.copy) {
      this.triedWithoutDirectPlay = false;
      void this.reopen({});
    }
  }

  /** After an error, or the end: the same video again at `seconds` (the last position by default). */
  async restart(seconds = this.snap.position) {
    const gen = ++this.generation;
    this.deps.engine.unload();
    this.set({ phase: 'loading', error: null, position: seconds, switching: false });
    try {
      await this.open(gen, { position: seconds, audio: this.snap.audio, subtitle: this.snap.subtitle, enableDirectPlay: !this.triedWithoutDirectPlay, autoplay: true });
    } catch (e) {
      if (gen === this.generation && !isAbort(e)) this.fail(playbackErrorText(e), causeOf(e));
    }
  }

  /** "Réessayer" after an error: from the start if the item never loaded, else where it stopped. */
  retry() {
    if (!this.snap.item) void this.start({ itemId: this.itemId, startSeconds: this.openPosition });
    else void this.restart();
  }

  /** The tracks playing now, for the next episode to keep alike. */
  currentTracks(): CarriedTracks {
    return { streams: this.snap.source?.MediaStreams ?? this.base?.MediaStreams ?? [], audio: this.snap.audio, subtitle: this.snap.subtitle };
  }

  /**
   * Leaving (back, another screen): the engine stops, then the server is told. The page
   * itself going away (`pageExit`: the tab closing, another site): the server first, while
   * the page still may send (the engine dies with it); `keepalive` lets those calls outlive it.
   */
  stop(o: { keepalive: boolean; pageExit?: boolean }) {
    const position = this.position();
    this.generation++;
    this.dropPictures();
    this.stopTimer();
    const close = () => this.closeSession({ positionSeconds: position, keepalive: o.keepalive });
    if (o.pageExit) {
      close();
      this.deps.engine.unload();
    } else {
      this.deps.engine.unload();
      close();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.stop({ keepalive: true });
    this.disposed = true;
    this.unsubscribeEngine();
    this.deps.engine.destroy();
    this.listeners.clear();
  }
}
