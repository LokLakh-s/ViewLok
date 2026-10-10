// "Rechercher des sous-titres" without leaving the player (asked 12/10/2026), for the web's menus and the app's
// sheets: what the providers offer in a language (the same search as a title's "…", ui/item/SubtitleSearch.tsx),
// and one added (any member, ten a day), then shown at once by the controller (showAddedSubtitle). The video plays
// on meanwhile. Each player draws it its own way; this is what they share.

import { useEffect, useRef, useState } from 'react';
import { num, t } from '@/i18n';
import type { PlaybackController } from '@/lib/playback/controller';
import { languageName } from '@/lib/playback/tracks';
import { defaultSearchLanguage, SEARCH_LANGUAGES, subtitleErrorText, subtitles, type RemoteSubtitle } from '@/lib/subtitles';

export interface SubtitleSearch {
  language: string;
  setLanguage(code: string): void;
  /** The languages to choose from, by name. */
  languages: { code: string; label: string }[];
  /** null while the providers are asked. */
  results: RemoteSubtitle[] | null;
  /** The search failed: why, for the member. */
  error: string | null;
  /** The subtitles being added, then waited for. */
  adding: string | null;
  /** What the last addition gave when it did not show (a limit, a failure, not listed yet). */
  message: string | null;
  add(sub: RemoteSubtitle): void;
}

/** A result's facts ("Open Subtitles · SRT · 22 902 téléchargements") and marks ("Fait pour ce fichier"…). */
export function subtitleFacts(sub: RemoteSubtitle): { detail: string; badges: string[] } {
  const facts = [sub.Provider, sub.Format?.toUpperCase(), sub.Downloads ? t('title.subtitles.downloads', { count: sub.Downloads, n: num(sub.Downloads) }) : null];
  const badges = [
    sub.HashMatch ? t('title.subtitles.exact') : null,
    sub.HearingImpaired ? t('player.tracks.hearingImpaired') : null,
    sub.Forced ? t('player.tracks.forced') : null,
    sub.MachineTranslated ? t('title.subtitles.machine') : null,
  ];
  return { detail: facts.filter((x): x is string => !!x).join(' · '), badges: badges.filter((x): x is string => !!x) };
}

/**
 * The search of the video playing, asked while `open` (the providers are not asked before the member opens it;
 * each language once per video). `onShown`: the added subtitles are on screen.
 */
export function useSubtitleSearch(o: { itemId: string | null; open: boolean; controller: PlaybackController | null; onShown(): void }): SubtitleSearch {
  const [language, setLanguage] = useState(defaultSearchLanguage);
  const [found, setFound] = useState<{ key: string; results: RemoteSubtitle[] | null; error: string | null } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [message, setMessage] = useState<{ itemId: string; text: string } | null>(null);
  const cache = useRef(new Map<string, RemoteSubtitle[]>());
  const key = o.itemId ? `${o.itemId}|${language}` : null;

  useEffect(() => {
    if (!o.open || !o.itemId || !key) return undefined;
    const known = cache.current.get(key);
    if (known) {
      setFound({ key, results: known, error: null });
      return undefined;
    }
    setFound({ key, results: null, error: null });
    const ask = new AbortController();
    subtitles.search(o.itemId, language, ask.signal).then(
      (list) => { cache.current.set(key, list); setFound({ key, results: list, error: null }); },
      (e) => { if (!ask.signal.aborted) setFound({ key, results: [], error: subtitleErrorText(e) }); },
    );
    return () => ask.abort();
  }, [o.open, o.itemId, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (sub: RemoteSubtitle) => {
    const { itemId, controller } = o;
    if (!itemId || !controller || adding) return;
    setAdding(sub.Id);
    setMessage(null);
    void (async () => {
      try {
        await subtitles.download(itemId, sub.Id);
      } catch (e) {
        setMessage({ itemId, text: subtitleErrorText(e) });
        setAdding(null);
        return;
      }
      const shown = await controller.showAddedSubtitle(sub.Language ?? language);
      setAdding(null);
      if (shown === 'shown') o.onShown();
      else if (shown === 'missing') setMessage({ itemId, text: t('player.subSearch.notYet') });
    })();
  };

  const current = found && found.key === key ? found : null;
  return {
    language,
    setLanguage,
    languages: SEARCH_LANGUAGES.map((code) => ({ code, label: languageName(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label)),
    results: current ? current.results : null,
    error: current?.error ?? null,
    adding,
    message: message && message.itemId === o.itemId ? message.text : null,
    add,
  };
}
