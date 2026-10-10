// The web media engine: a <video> element, fed with the file itself, with an HLS
// stream through hls.js (Media Source Extensions), or with HLS played by the browser
// (Safari). hls.js is loaded on first use only: the other screens do not carry it.
//
// docs/SPIKE-LECTURE-WEB.md: hls.js needs `startPosition` to resume (pitfall 8), and is
// destroyed before the server is told to stop (pitfall 9).

import type HlsType from 'hls.js';
import type { ErrorData } from 'hls.js';
import type { HlsEngine } from './profile';
import { assToVtt } from './ass';
import type { EngineEvent, EngineSource, EngineState, EngineTextTrack, MediaEngine, PlayResult, TimeRange } from './engine';
import { reloadForNewCode } from '../webUpdate';

type Hls = HlsType;

/** Jellyfin holds a segment request until ffmpeg has made it: be patient on a slow start. */
const SLOW_SERVER = {
  maxTimeToFirstByteMs: 30_000,
  maxLoadTimeMs: 120_000,
  timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
  errorRetry: { maxNumRetry: 3, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
};

/** Fatal hls.js errors tried again before giving up: a network hiccup, a decoder reset. */
const MAX_RECOVERIES = 2;

let hlsModule: Promise<typeof HlsType> | null = null;
const loadHls = () => (hlsModule ??= import('hls.js').then((m) => m.default, (e: unknown) => {
  hlsModule = null;
  // The site changed since this page was opened and its hls.js is gone: the page reloads into the new version
  // (nothing more happens here meanwhile); any other failure is the player's to say.
  if (reloadForNewCode(e)) return new Promise<never>(() => {});
  throw e;
}));

function ranges(r: TimeRanges): TimeRange[] {
  const out: TimeRange[] = [];
  for (let i = 0; i < r.length; i++) out.push({ start: r.start(i), end: r.end(i) });
  return out;
}

/**
 * `nativeCues`: the browser draws the subtitles (iPhone: its own full-screen player shows
 * nothing else); otherwise the track stays hidden and the page draws its cues (Player.tsx),
 * where they can make room for the controls.
 */
export function createWebEngine(video: HTMLVideoElement, hlsMode: HlsEngine | null, o: { nativeCues: boolean }): MediaEngine {
  const listeners = new Set<(e: EngineEvent) => void>();
  const emit = (e: EngineEvent) => listeners.forEach((fn) => fn(e));
  let hls: Hls | null = null;
  /** Bumped on each load/unload: late callbacks of an older source are ignored. */
  let generation = 0;
  let loaded = false;
  let ready = false;
  let waiting = false;
  /** A start position the element still has to seek to (files, native HLS). */
  let pendingStart: number | null = null;
  let startSeconds = 0;
  let recoveries = 0;
  /** Seconds the subtitles show later (setSubtitleOffset); the cues' own times are kept to shift from. */
  let subtitleOffset = 0;
  /** An ASS or SSA file being fetched, and the WebVTT made of it (setTextTrack). */
  let trackRequest: AbortController | null = null;
  let trackUrl: string | null = null;
  /**
   * The track of cues that come while the video plays (EngineTextTrack.live): made once (a track added by the page
   * cannot be taken off the element), emptied and filled again for each use; what stops its feed.
   */
  let liveTrack: TextTrack | null = null;
  let liveStop: (() => void) | null = null;
  const cueTimes = new WeakMap<TextTrackCue, [number, number]>();
  const shiftCues = (track: TextTrack | null | undefined) => {
    for (const cue of Array.from(track?.cues ?? [])) {
      let own = cueTimes.get(cue);
      if (!own) {
        own = [cue.startTime, cue.endTime];
        cueTimes.set(cue, own);
      }
      cue.startTime = Math.max(0, own[0] + subtitleOffset);
      cue.endTime = Math.max(0, own[1] + subtitleOffset);
    }
  };

  const markReady = () => {
    if (ready || pendingStart !== null || !loaded) return;
    ready = true;
    emit({ type: 'ready' });
  };

  const handlers: [string, () => void][] = [
    ['timeupdate', () => emit({ type: 'time' })],
    ['durationchange', () => emit({ type: 'time' })],
    ['progress', () => emit({ type: 'time' })],
    ['play', () => emit({ type: 'state' })],
    ['pause', () => { waiting = false; emit({ type: 'state' }); }],
    ['playing', () => { waiting = false; markReady(); emit({ type: 'state' }); }],
    ['waiting', () => { waiting = true; emit({ type: 'state' }); }],
    ['canplay', () => { waiting = false; markReady(); emit({ type: 'state' }); }],
    ['volumechange', () => emit({ type: 'state' })],
    ['loadedmetadata', () => {
      if (pendingStart !== null && loaded) video.currentTime = pendingStart;
    }],
    ['loadeddata', markReady],
    ['seeked', () => {
      if (pendingStart !== null) {
        pendingStart = null;
        if (video.readyState >= 2) markReady();
        return;
      }
      emit({ type: 'seeked' });
      emit({ type: 'time' });
    }],
    ['ended', () => emit({ type: 'ended' })],
    ['error', () => {
      // Errors of a source being removed are not errors.
      if (!loaded || hls) return;
      const code = video.error?.code;
      emit({ type: 'error', kind: code === 2 ? 'network' : code === 4 ? 'unsupported' : 'media', detail: `media error ${code ?? '?'} ${video.error?.message ?? ''}`.trim() });
    }],
  ];
  for (const [name, fn] of handlers) video.addEventListener(name, fn);

  function teardown() {
    generation++;
    loaded = false;
    ready = false;
    waiting = false;
    pendingStart = null;
    if (hls) {
      hls.destroy();
      hls = null;
    }
    if (video.getAttribute('src') || video.currentSrc) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }

  function onHlsError(H: typeof HlsType, data: ErrorData, gen: number) {
    if (gen !== generation || !data.fatal || !hls) return;
    if (recoveries < MAX_RECOVERIES && data.type === H.ErrorTypes.MEDIA_ERROR) {
      recoveries++;
      hls.recoverMediaError();
      return;
    }
    if (recoveries < MAX_RECOVERIES && data.type === H.ErrorTypes.NETWORK_ERROR && data.details !== H.ErrorDetails.MANIFEST_LOAD_ERROR) {
      recoveries++;
      hls.startLoad(video.currentTime || startSeconds);
      return;
    }
    const kind = data.type === H.ErrorTypes.NETWORK_ERROR ? 'network' : data.type === H.ErrorTypes.MEDIA_ERROR ? 'media' : 'unsupported';
    emit({ type: 'error', kind, detail: `hls.js ${data.type} ${data.details} ${data.response?.code ?? ''}`.trim() });
  }

  return {
    async load(source: EngineSource) {
      teardown();
      const gen = generation;
      startSeconds = source.startSeconds > 0 ? source.startSeconds : 0;
      recoveries = 0;
      if (source.delivery === 'hls' && hlsMode === 'hlsjs') {
        const H = await loadHls();
        if (gen !== generation) return;
        const instance = new H({
          startPosition: startSeconds > 0 ? startSeconds : -1,
          backBufferLength: 60,
          fragLoadPolicy: { default: SLOW_SERVER },
          manifestLoadPolicy: { default: { ...SLOW_SERVER, maxTimeToFirstByteMs: 20_000 } },
          playlistLoadPolicy: { default: { ...SLOW_SERVER, maxTimeToFirstByteMs: 20_000 } },
        });
        hls = instance;
        loaded = true;
        instance.on(H.Events.ERROR, (_e, data) => onHlsError(H, data, gen));
        instance.loadSource(source.url);
        instance.attachMedia(video);
        return;
      }
      if (source.delivery === 'hls' && hlsMode !== 'native') {
        emit({ type: 'error', kind: 'unsupported', detail: 'no HLS engine' });
        return;
      }
      pendingStart = startSeconds > 0 ? startSeconds : null;
      loaded = true;
      video.src = source.url;
    },

    unload: teardown,

    async play(): Promise<PlayResult> {
      try {
        await video.play();
        return 'playing';
      } catch (e) {
        return e instanceof Error && e.name === 'NotAllowedError' ? 'blocked' : 'aborted';
      }
    },

    pause: () => video.pause(),

    seek(seconds: number) {
      if (!loaded) return;
      if (pendingStart !== null) pendingStart = seconds;
      video.currentTime = Math.max(0, seconds);
    },

    setVolume(volume: number) {
      video.volume = Math.min(1, Math.max(0, volume));
    },

    setMuted(muted: boolean) {
      video.muted = muted;
    },

    setTextTrack(track: EngineTextTrack | null) {
      for (const el of Array.from(video.querySelectorAll('track'))) el.remove();
      for (const tt of Array.from(video.textTracks)) tt.mode = 'disabled';
      trackRequest?.abort();
      trackRequest = null;
      if (trackUrl) URL.revokeObjectURL(trackUrl);
      trackUrl = null;
      liveStop?.();
      liveStop = null;
      if (liveTrack) for (const cue of Array.from(liveTrack.cues ?? [])) liveTrack.removeCue(cue);
      if (!track) return;
      if (track.live) {
        const tt = liveTrack ?? (liveTrack = video.addTextTrack('subtitles', track.label, track.language));
        const add = (cues: readonly { start: number; end: number; text: string }[]) => {
          for (const c of cues) {
            const cue = new VTTCue(c.start, c.end, c.text);
            cueTimes.set(cue, [c.start, c.end]);
            cue.startTime = Math.max(0, c.start + subtitleOffset);
            cue.endTime = Math.max(0, c.end + subtitleOffset);
            tt.addCue(cue);
          }
        };
        add(track.live.cues());
        liveStop = track.live.subscribe(add);
        tt.mode = o.nativeCues ? 'showing' : 'hidden';
        return;
      }
      const add = (src: string) => {
        const el = document.createElement('track');
        el.kind = 'subtitles';
        el.label = track.label;
        el.srclang = track.language;
        el.src = src;
        el.default = true;
        // Its cues arrive later: shifted then, by the offset in force.
        el.addEventListener('load', () => shiftCues(el.track));
        video.appendChild(el);
        el.track.mode = o.nativeCues ? 'showing' : 'hidden';
      };
      if (track.format === 'vtt') {
        add(track.url);
        return;
      }
      // ASS or SSA ("Mon style partout"): a <track> reads WebVTT only, so the file is turned into it here (ass.ts).
      const request = new AbortController();
      trackRequest = request;
      fetch(track.url, { signal: request.signal })
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((text) => {
          if (request.signal.aborted) return;
          trackUrl = URL.createObjectURL(new Blob([assToVtt(text)], { type: 'text/vtt' }));
          add(trackUrl);
        })
        .catch(() => {
          // No subtitles this time: the video plays on.
        });
    },

    setSubtitleOffset(seconds: number) {
      subtitleOffset = seconds;
      for (const el of Array.from(video.querySelectorAll('track'))) shiftCues(el.track);
      shiftCues(liveTrack);
    },

    setLoop(on: boolean) {
      video.loop = on;
    },

    setRate(rate: number) {
      // A new source brings playbackRate back to defaultPlaybackRate (the media element's load algorithm).
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
    },

    state(): EngineState {
      const duration = video.duration;
      return {
        position: ready ? video.currentTime : (pendingStart ?? startSeconds),
        duration: Number.isFinite(duration) ? duration : NaN,
        buffered: ranges(video.buffered),
        paused: video.paused,
        waiting: waiting && !video.paused,
        ended: video.ended,
        volume: video.volume,
        muted: video.muted,
        ready,
      };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    destroy() {
      teardown();
      liveStop?.();
      trackRequest?.abort();
      if (trackUrl) URL.revokeObjectURL(trackUrl);
      for (const [name, fn] of handlers) video.removeEventListener(name, fn);
      listeners.clear();
    },
  };
}

/** What this browser plays, asked of a <video> element and of MSE. */
export function webMediaQuestions(video: HTMLVideoElement) {
  const w = window as unknown as { ManagedMediaSource?: typeof MediaSource; MediaSource?: typeof MediaSource };
  const mse = w.ManagedMediaSource ?? w.MediaSource;
  const ua = navigator.userAgent;
  // iPadOS says "Macintosh"; touch gives it away.
  const appleMobile = /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && navigator.maxTouchPoints > 1);
  return {
    canPlayType: (type: string) => video.canPlayType(type),
    isTypeSupported: mse ? (type: string) => mse.isTypeSupported(type) : undefined,
    appleMobile,
    userAgent: ua,
  };
}
