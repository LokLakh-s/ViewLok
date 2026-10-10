// The native app's media engine (Android): ExoPlayer, through expo-video's VideoPlayer, behind the interface the
// web's engine has (engine.ts) - so the playback controller (controller.ts) runs unchanged. The screen shows the
// picture in a VideoView (ui/player/Player.native.tsx) and tells the engine its first frame.
//
// Text subtitles: ExoPlayer takes no separate subtitle file, so the engine fetches the WebVTT Jellyfin serves for
// the track (vtt.ts), or the ASS/SSA file itself ("Mon style partout": ass.ts), and the screen draws its cues over the
// picture, as the web's page draws its own; the offset shifts them (setSubtitleOffset). Picture subtitles are burned in
// by Jellyfin (profile.ts).

import { createVideoPlayer, type VideoPlayer } from 'expo-video';
import { parseAss } from './ass';
import type { EngineErrorKind, EngineEvent, EngineSource, EngineState, EngineTextTrack, MediaEngine, PlayResult } from './engine';
import { parseVtt, plainText, type Cue } from './vtt';

export interface NativeEngine extends MediaEngine {
  readonly player: VideoPlayer;
  /** The VideoView drew the current source's first frame (onFirstFrameRender). */
  firstFrame(): void;
  /** The current text track's cues and the offset in force: what the screen draws. */
  subtitles(): { cues: readonly Cue[]; offset: number };
}

/** ExoPlayer's error, by its message: the network, or a format this device cannot read. */
export function errorKind(message: string): EngineErrorKind {
  if (/Http|Source error|Unable to connect|UnknownHost|timeout|ERROR_CODE_IO/i.test(message)) return 'network';
  if (/Decoder|MediaCodec|format|unsupported|ERROR_CODE_DECOD|ERROR_CODE_PARSING/i.test(message)) return 'unsupported';
  return 'media';
}

export function createNativeEngine(): NativeEngine {
  const player = createVideoPlayer(null);
  player.timeUpdateEventInterval = 0.25;
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  const fresh = (): EngineState => ({
    position: 0, duration: Number.NaN, buffered: [], paused: true, waiting: false, ended: false, volume: player.volume, muted: player.muted, ready: false,
  });
  let state = fresh();
  /** Play asked for (paused: not); ExoPlayer's own "playing" is false while it buffers. */
  let wanted = false;
  /** Where to go once the source is ready (a start position, a seek asked before). */
  let startAt: number | null = null;
  /** A seek on its way: 'seeked' once the position is reported there. */
  let seekingTo: number | null = null;
  let loaded: ((error?: Error) => void) | null = null;
  /** The current source reached readyToPlay: its end is a real one (ExoPlayer, empty or between sources, says
   *  "ended" too). */
  let sourceReady = false;
  /**
   * ExoPlayer's status as its events said it: when "playing" stops for a wait, "loading" came just before, while
   * player.status, read then, may already say readyToPlay again (a short wait on a busy phone) - a wait taken for a pause.
   */
  let status: typeof player.status = player.status;
  let cues: Cue[] = [];
  let offset = 0;
  let cueRequest: AbortController | null = null;
  /** What stops the feed of cues that come while the video plays (EngineTextTrack.live). */
  let liveStop: (() => void) | null = null;
  /**
   * The audio track wanted by its rank in the file (setAudioTrack), applied once ExoPlayer lists them - once: each
   * choice makes ExoPlayer list its tracks again, under new ids, and choosing again each time would stall the sound.
   * The track already playing is not chosen again, for the same reason.
   */
  let audioRank: number | null = null;
  let audioApplied = false;
  const applyAudio = () => {
    const track = audioRank === null || audioApplied ? undefined : player.availableAudioTracks[audioRank];
    if (!track) return;
    audioApplied = true;
    const playing = player.audioTrack;
    if (playing && track.id !== undefined && playing.id === track.id) return;
    player.audioTrack = track;
  };

  const subscriptions = [
    player.addListener('availableAudioTracksChange', () => applyAudio()),
    player.addListener('statusChange', ({ status: now, error }) => {
      status = now;
      if (status === 'readyToPlay') {
        sourceReady = true;
        applyAudio();
        if (startAt !== null) {
          player.currentTime = startAt;
          startAt = null;
        }
        state.waiting = false;
        loaded?.();
        loaded = null;
      } else if (status === 'loading') {
        state.waiting = wanted;
      } else if (status === 'error') {
        const message = error?.message ?? 'playback error';
        loaded?.(new Error(message));
        loaded = null;
        emit({ type: 'error', kind: errorKind(message), detail: message });
      }
      emit({ type: 'state' });
    }),
    player.addListener('playingChange', ({ isPlaying }) => {
      // Paused or played from outside the app (a headset's button, the media notification, a call taking the
      // sound): the engine follows ExoPlayer. Stopped while ready is a pause; while loading, a wait.
      if (isPlaying && !wanted) {
        wanted = true;
        state.paused = false;
      } else if (!isPlaying && wanted && !state.ended && status === 'readyToPlay') {
        wanted = false;
        state.paused = true;
      }
      state.waiting = wanted && !isPlaying && !state.ended;
      // The first frame may come without the view saying so (a view not shown yet): playing is enough.
      if (isPlaying && !state.ready) {
        state.ready = true;
        emit({ type: 'ready' });
      }
      emit({ type: 'state' });
    }),
    player.addListener('timeUpdate', ({ currentTime, bufferedPosition }) => {
      state.position = currentTime;
      state.duration = player.duration > 0 ? player.duration : Number.NaN;
      state.buffered = bufferedPosition > 0 ? [{ start: currentTime, end: bufferedPosition }] : [];
      emit({ type: 'time' });
      if (seekingTo !== null && Math.abs(currentTime - seekingTo) < 2) {
        seekingTo = null;
        emit({ type: 'seeked' });
      }
    }),
    player.addListener('sourceLoad', ({ duration }) => {
      if (duration > 0) state.duration = duration;
      emit({ type: 'state' });
    }),
    player.addListener('playToEnd', () => {
      if (player.loop || !sourceReady) return;
      state.ended = true;
      wanted = false;
      state.paused = true;
      state.waiting = false;
      emit({ type: 'ended' });
      emit({ type: 'state' });
    }),
  ];

  const engine: NativeEngine = {
    player,
    load(source: EngineSource) {
      loaded?.(new Error('replaced'));
      const keep = { volume: state.volume, muted: state.muted };
      state = { ...fresh(), ...keep, position: source.startSeconds, paused: !wanted };
      startAt = source.startSeconds > 0 ? source.startSeconds : null;
      seekingTo = null;
      audioRank = null;
      audioApplied = false;
      sourceReady = false;
      status = 'loading';
      return new Promise<void>((resolve, reject) => {
        loaded = (error) => (error ? reject(error) : resolve());
        player.replace({ uri: source.url, contentType: source.delivery === 'hls' ? 'hls' : 'progressive' }, true);
      });
    },
    unload() {
      loaded?.(new Error('unloaded'));
      loaded = null;
      wanted = false;
      sourceReady = false;
      player.pause();
      player.replace(null, true);
      state = { ...fresh(), volume: state.volume, muted: state.muted };
    },
    async play(): Promise<PlayResult> {
      wanted = true;
      state.paused = false;
      if (state.ended) {
        state.ended = false;
        player.currentTime = 0;
      }
      player.play();
      emit({ type: 'state' });
      return 'playing';
    },
    pause() {
      wanted = false;
      state.paused = true;
      state.waiting = false;
      player.pause();
      emit({ type: 'state' });
    },
    seek(seconds) {
      const to = Math.max(0, seconds);
      state.position = to;
      state.ended = false;
      if (startAt !== null) startAt = to;
      else player.currentTime = to;
      seekingTo = to;
      emit({ type: 'time' });
    },
    setVolume(volume) {
      state.volume = Math.min(1, Math.max(0, volume));
      player.volume = state.volume;
      emit({ type: 'state' });
    },
    setMuted(muted) {
      state.muted = muted;
      player.muted = muted;
      emit({ type: 'state' });
    },
    setTextTrack(track: EngineTextTrack | null) {
      cueRequest?.abort();
      cueRequest = null;
      liveStop?.();
      liveStop = null;
      cues = [];
      emit({ type: 'state' });
      if (!track) return;
      const live = track.live;
      if (live) {
        // Plain text here, as the other tracks; in time order for the screen's lookup.
        const read = () => live.cues().map((c) => ({ ...c, text: plainText(c.text) })).sort((a, b) => a.start - b.start);
        cues = read();
        liveStop = live.subscribe(() => {
          cues = read();
          emit({ type: 'state' });
        });
        emit({ type: 'state' });
        return;
      }
      const request = new AbortController();
      cueRequest = request;
      const text = track.load
        ? track.load().then((t) => t ?? Promise.reject(new Error('missing')))
        : fetch(track.url, { signal: request.signal }).then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))));
      text
        .then((text) => {
          if (request.signal.aborted) return;
          // ASS and SSA ("Mon style partout"): their lines, without the file's styles (nor italics: plain text here).
          cues = track.format === 'ass' ? parseAss(text).map((c) => ({ ...c, text: plainText(c.text) })) : parseVtt(text);
          emit({ type: 'state' });
        })
        .catch(() => {
          // No subtitles this time: the video plays on.
        });
    },
    setSubtitleOffset(seconds) {
      offset = seconds;
      emit({ type: 'state' });
    },
    setLoop(on) {
      player.loop = on;
    },
    setRate(rate) {
      player.playbackRate = rate;
    },
    setAudioTrack(rank) {
      audioRank = rank;
      audioApplied = false;
      applyAudio();
    },
    state: () => ({ ...state, buffered: [...state.buffered] }),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    firstFrame() {
      if (state.ready) return;
      state.ready = true;
      emit({ type: 'ready' });
    },
    subtitles: () => ({ cues, offset }),
    destroy() {
      cueRequest?.abort();
      liveStop?.();
      subscriptions.forEach((s) => s.remove());
      listeners.clear();
      player.release();
    },
  };
  return engine;
}
