// Before the player opens (app/player/[id].tsx): the intros the server plays before this item (lib/intros.ts), or none.
// Asked of the server and of Jellyfin (the item's type and numbers) for a few seconds at most: out of reach, or slow,
// the item plays without them. A copy kept on the phone plays without them too: it is there for when the network is not.

import { useEffect, useState } from 'react';
import { jellycrowd } from '@/lib/jellycrowd';
import { api, jellyfin } from '@/lib/jellyfin';
import { offline } from '@/lib/offline/store';
import { introsBefore, introsMayPlay, loadLocalIntros, type IntroDto, type PlaybackStart } from '@/lib/intros';

/** How long the intros are looked for before the item plays without them. */
const WAIT_MS = 3000;

export interface IntroPlan {
  intros: IntroDto[];
  /** No "Passer" while one plays. */
  locked: boolean;
}

/** 'wait' while it is asked; then the plan (no intro: an empty one). */
export function useIntros(itemId: string, start: PlaybackStart): 'wait' | IntroPlan {
  const [plan, setPlan] = useState<'wait' | IntroPlan>(() => (introsMayPlay(start) ? 'wait' : NONE));
  useEffect(() => {
    if (plan !== 'wait') return undefined;
    let live = true;
    const abort = new AbortController();
    const done = (p: IntroPlan) => { if (live) setPlan(p); };
    const timer = setTimeout(() => { abort.abort(); done(NONE); }, WAIT_MS);
    void (async () => {
      const settings = await loadLocalIntros(jellycrowd, Date.now(), abort.signal);
      if (!settings?.Enabled) return done(NONE);
      await offline.load();
      if (offline.playable(itemId)) return done(NONE);
      const item = await api.item(jellyfin, itemId, abort.signal).catch(() => null);
      done({ intros: introsBefore(settings, item, start), locked: settings.NonSkippable });
    })().catch(() => done(NONE)).finally(() => clearTimeout(timer));
    return () => {
      live = false;
      abort.abort();
      clearTimeout(timer);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one plan per mount (the route keys the player)
  return plan;
}

const NONE: IntroPlan = { intros: [], locked: false };
