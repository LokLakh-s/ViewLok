// Subtitles translated live by ViewLok's server (gateway/src/subtitles/translator.ts, asked 17/11/2026): once started
// from the player, the cues translated are asked every few seconds with where the member watches (the server
// translates there first) and handed to the player as they come (LiveCues, lib/playback/engine.ts). The server goes on
// to the end whatever the player does; once the whole file is in Jellyfin, the player takes it instead (onDone).

import type { LiveCues } from './playback/engine';
import type { TranslatedCues } from './subtitles';

/** How often the cues are asked while the translation goes on. */
export const TRANSLATION_POLL_MS = 3000;
/** Calls failing in a row before the player gives up (about half a minute). */
const MAX_FAILURES = 10;

type Cue = { start: number; end: number; text: string };

/** Cues that come in lots: those known, and each new lot told to whoever listens. */
export function liveCueStore(): LiveCues & { add(cues: readonly Cue[]): void; size(): number } {
  const all: Cue[] = [];
  const listeners = new Set<(added: readonly Cue[]) => void>();
  return {
    cues: () => all,
    size: () => all.length,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    add(cues) {
      if (!cues.length) return;
      all.push(...cues);
      listeners.forEach((l) => l(cues));
    },
  };
}

export interface TranslationFeed {
  stop(): void;
}

/**
 * Asks the cues translated since the last answer, every TRANSLATION_POLL_MS, until the translation is done (onDone),
 * given up by the server or unreachable (onError), or stop().
 */
export function feedTranslation(o: {
  cuesSince(since: number, position: number, signal: AbortSignal): Promise<TranslatedCues>;
  store: { add(cues: readonly Cue[]): void };
  position(): number;
  onProgress(progress: number): void;
  onDone(): void;
  onError(): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}): TranslationFeed {
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let since = 0;
  let failures = 0;
  let stopped = false;
  let timer: unknown = null;
  let ask: AbortController | null = null;
  const tick = async () => {
    timer = null;
    ask = new AbortController();
    try {
      const answer = await o.cuesSince(since, o.position(), ask.signal);
      if (stopped) return;
      failures = 0;
      o.store.add(answer.Cues.map((c) => ({ start: c.Start, end: c.End, text: c.Text })));
      since = answer.Seq;
      o.onProgress(answer.Progress);
      if (answer.Status === 'done') {
        stopped = true;
        o.onDone();
        return;
      }
      if (answer.Status !== 'running') {
        stopped = true;
        o.onError();
        return;
      }
    } catch {
      if (stopped) return;
      if (++failures >= MAX_FAILURES) {
        stopped = true;
        o.onError();
        return;
      }
    }
    if (!stopped) timer = setTimer(() => void tick(), TRANSLATION_POLL_MS);
  };
  void tick();
  return {
    stop() {
      stopped = true;
      ask?.abort();
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
}
