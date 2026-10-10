// What the player asks of a media engine: play a file or an HLS stream from a position,
// show a subtitle track, and say what happens. The web has one (webEngine.ts: <video>
// and hls.js); native platforms will bring theirs behind the same interface.

export interface EngineSource {
  /** 'file': played as it is; 'hls': a playlist made by the server. */
  delivery: 'file' | 'hls';
  url: string;
  /** Where to start, in seconds of the video. */
  startSeconds: number;
}

/**
 * Cues that come while the video plays (subtitles translated live by ViewLok's server, lib/subtitleTranslation.ts): those
 * known so far, and each new lot as it comes.
 */
export interface LiveCues {
  cues(): readonly { start: number; end: number; text: string }[];
  /** `listener` gets the cues added since; returns what stops it. */
  subscribe(listener: (added: readonly { start: number; end: number; text: string }[]) => void): () => void;
}

export interface EngineTextTrack {
  url: string;
  /** WebVTT, as Jellyfin converts text subtitles; or ASS/SSA as the file has them (ass.ts reads them). */
  format: 'vtt' | 'ass';
  language: string;
  label: string;
  /** A copy kept on the phone (lib/offline/): its text read from there instead of fetched from `url`. */
  load?: () => Promise<string | null>;
  /** Cues that come while the video plays, instead of a file (`url` unused): their text may hold <i>. */
  live?: LiveCues;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface EngineState {
  /** Seconds; the start position until the first frame. */
  position: number;
  /** Seconds; NaN until known. */
  duration: number;
  buffered: TimeRange[];
  paused: boolean;
  /** Waiting for data while it should play. */
  waiting: boolean;
  ended: boolean;
  /** 0–1 */
  volume: number;
  muted: boolean;
  /** The first frame of the current source is on screen. */
  ready: boolean;
}

export type EngineErrorKind = 'media' | 'network' | 'unsupported';

export type EngineEvent =
  | { type: 'time' }
  | { type: 'state' }
  | { type: 'ready' }
  | { type: 'seeked' }
  | { type: 'ended' }
  | { type: 'error'; kind: EngineErrorKind; detail: string };

export type PlayResult = 'playing' | 'blocked' | 'aborted';

export interface MediaEngine {
  /** Replaces whatever was playing (torn down first). */
  load(source: EngineSource): Promise<void>;
  /** Stops all loading: the HLS player first, so it asks nothing more of the server. */
  unload(): void;
  /** 'blocked': the browser wants a press first (autoplay policy). */
  play(): Promise<PlayResult>;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setTextTrack(track: EngineTextTrack | null): void;
  /** Shows the subtitles of the text track this many seconds later (earlier when negative); kept across tracks. */
  setSubtitleOffset(seconds: number): void;
  /** Plays the video again from the start when it ends (no 'ended' then). */
  setLoop(on: boolean): void;
  /** The playing speed (1: normal); kept when another stream of the same video loads. */
  setRate(rate: number): void;
  /**
   * A file played as it is, from the phone (lib/offline/): its audio track by its rank among the file's (0: the first),
   * chosen by the player itself, there being no server to send another stream. Engines that cannot: absent.
   */
  setAudioTrack?(rank: number): void;
  state(): EngineState;
  subscribe(listener: (event: EngineEvent) => void): () => void;
  destroy(): void;
}
