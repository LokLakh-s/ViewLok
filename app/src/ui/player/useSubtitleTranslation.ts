// « Traduire en français (auto) » in the subtitles' menu (asked 17/11/2026, docs/SOUS-TITRES-AUTO.md): a video without
// French subtitles but with a text track in another language is translated by the server's local LLM while the member
// watches, from where they are. The cues are shown as they come (controller.setLiveSubtitle); once the whole file is in
// Jellyfin, the player takes it (showAddedSubtitle), named "Français (auto)". Each player draws the entry its own way;
// this is what they share.

import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n';
import type { PlaybackController } from '@/lib/playback/controller';
import { languageName } from '@/lib/playback/tracks';
import { feedTranslation, liveCueStore, type TranslationFeed } from '@/lib/subtitleTranslation';
import { SubtitleCallError, subtitles, type TranslationState } from '@/lib/subtitles';

export interface SubtitleTranslation {
  /** The menu offers it: the server can translate this video (or does already, for someone). */
  offered: boolean;
  /** The language translated from, by name. */
  from: string | null;
  /** Shown now: the cues as they come. */
  active: boolean;
  /** 0–1 while it goes on; null otherwise. */
  progress: number | null;
  /** Shown, and no cue came yet: "Traduction en cours…". */
  waiting: boolean;
  /** What went wrong, for the member. */
  message: string | null;
  start(): void;
}

/**
 * The translation of the video playing: whether it can be, asked when the subtitles' menu opens (`open`), once per
 * video; started by start(). `live`: the controller shows its cues (another choice ends that, and the feed).
 */
export function useSubtitleTranslation(o: {
  itemId: string | null; mediaSourceId: string | null; open: boolean; live: boolean; controller: PlaybackController | null;
}): SubtitleTranslation {
  const key = o.itemId && o.mediaSourceId ? `${o.itemId}|${o.mediaSourceId}` : null;
  const [known, setKnown] = useState<{ key: string; state: TranslationState } | null>(null);
  const [run, setRun] = useState<{ key: string; progress: number | null; cues: number } | null>(null);
  const [message, setMessage] = useState<{ key: string; text: string } | null>(null);
  const feed = useRef<TranslationFeed | null>(null);

  // Whether it can be: asked when the menu opens, once per video.
  useEffect(() => {
    if (!o.open || !key || known?.key === key) return undefined;
    const [itemId, mediaSourceId] = key.split('|') as [string, string];
    const ask = new AbortController();
    subtitles.translation(itemId, mediaSourceId, ask.signal).then((state) => setKnown({ key, state }), () => {});
    return () => ask.abort();
  }, [o.open, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Another video, or another track chosen: the feed stops (the server goes on to the end).
  useEffect(() => {
    if (!o.live || run?.key !== key) {
      feed.current?.stop();
      feed.current = null;
    }
  }, [o.live, key, run?.key]);
  useEffect(() => () => feed.current?.stop(), []);

  const start = () => {
    const { controller } = o;
    if (!key || !controller || feed.current) return;
    const [itemId, mediaSourceId] = key.split('|') as [string, string];
    setMessage(null);
    void (async () => {
      try {
        await subtitles.translate(itemId, mediaSourceId, controller.getSnapshot().position);
      } catch (e) {
        const status = e instanceof SubtitleCallError ? e.status : 0;
        setMessage({ key, text: t(status === 409 ? 'player.translate.cannot' : 'player.translate.unavailable') });
        return;
      }
      const store = liveCueStore();
      setRun({ key, progress: 0, cues: 0 });
      controller.setLiveSubtitle({ label: t('player.tracks.auto', { language: languageName('fre') ?? 'Français' }), cues: store });
      feed.current = feedTranslation({
        cuesSince: (since, position, signal) => subtitles.translatedCues(itemId, since, position, signal),
        store: { add: (cues) => { store.add(cues); if (cues.length) setRun((r) => (r && r.key === key ? { ...r, cues: store.size() } : r)); } },
        position: () => controller.getSnapshot().position,
        onProgress: (progress) => setRun((r) => (r && r.key === key ? { ...r, progress } : r)),
        onDone: () => {
          feed.current = null;
          setRun((r) => (r && r.key === key ? { ...r, progress: null } : r));
          // French subtitles now: asked again when the menu opens (no longer offered).
          setKnown(null);
          // The whole file is in Jellyfin: it takes the place of the cues, if they are still the ones shown.
          if (controller.getSnapshot().liveSubtitle) void controller.showAddedSubtitle('fre');
        },
        onError: () => {
          feed.current = null;
          setRun((r) => (r && r.key === key ? { ...r, progress: null } : r));
          setMessage({ key, text: t('player.translate.failed') });
        },
      });
    })();
  };

  const state = known && known.key === key ? known.state : null;
  const mine = run && run.key === key ? run : null;
  const active = !!mine && o.live;
  return {
    offered: !!state?.Possible,
    from: state?.SourceLanguage ? languageName(state.SourceLanguage) ?? state.SourceLanguage : null,
    active,
    progress: active ? mine.progress : null,
    waiting: active && mine.cues === 0 && mine.progress !== null,
    message: message && message.key === key ? message.text : null,
    start,
  };
}
