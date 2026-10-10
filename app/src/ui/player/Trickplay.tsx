// The picture of a moment over the position bar (lib/playback/trickplay.ts), on the web: its tile fetched with the
// member's header (an address alone would need the token in it), kept while the video plays, a dark frame until it
// comes. The phone's: Trickplay.native.tsx.

import { useCallback, useEffect, useRef, useState } from 'react';
import { jellyfin } from '@/lib/jellyfin';
import { trickplaySpot, trickplayTilePath, type TrickplayPlan } from '@/lib/playback/trickplay';

export interface TrickplayTiles {
  /** The tiles already here: a local address each. */
  urls: Readonly<Record<number, string>>;
  /** Fetches a tile once (and the next one, where the bar is likely to go). */
  want(tile: number): void;
}

/** The tiles of one plan, fetched once each; their addresses freed when the video changes or the player closes. */
export function useTrickplayTiles(plan: TrickplayPlan | null): TrickplayTiles {
  const [urls, setUrls] = useState<Record<number, string>>({});
  const asked = useRef(new Set<number>());
  const made = useRef<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const planRef = useRef(plan);
  planRef.current = plan;
  const key = plan ? `${plan.itemId}|${plan.mediaSourceId}|${plan.width}` : null;
  useEffect(() => {
    asked.current = new Set();
    setUrls({});
    const controller = new AbortController();
    abort.current = controller;
    return () => {
      controller.abort();
      made.current.forEach((u) => URL.revokeObjectURL(u));
      made.current = [];
    };
  }, [key]);
  const fetchTile = useCallback((tile: number) => {
    const current = planRef.current;
    const signal = abort.current?.signal;
    if (!current || !signal || signal.aborted || asked.current.has(tile)) return;
    if (tile < 0 || tile * current.columns * current.rows >= current.count) return;
    asked.current.add(tile);
    jellyfin.request<Blob>('GET', trickplayTilePath(current, tile), { blob: true, signal }).then((blob) => {
      if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      made.current.push(url);
      setUrls((u) => ({ ...u, [tile]: url }));
    }, () => {
      // Tried again next time the bar comes over it.
      asked.current.delete(tile);
    });
  }, []);
  const want = useCallback((tile: number) => {
    fetchTile(tile);
    fetchTile(tile + 1);
  }, [fetchTile]);
  return { urls, want };
}

/** The picture of `seconds`, `width` points wide (its height as the pictures are). */
export function TrickplayThumb({ plan, seconds, tiles, width }: { plan: TrickplayPlan; seconds: number; tiles: TrickplayTiles; width: number }) {
  const spot = trickplaySpot(plan, seconds);
  const { want } = tiles;
  useEffect(() => { want(spot.tile); }, [want, spot.tile]);
  const url = tiles.urls[spot.tile];
  const scale = width / plan.width;
  return (
    <div aria-hidden data-testid="lv-trickplay" data-tile={spot.tile}
      style={{
        width, height: Math.round(plan.height * scale), borderRadius: 6, overflow: 'hidden', flexShrink: 0,
        border: '2px solid rgba(255,255,255,0.85)', boxShadow: '0 6px 18px rgba(0,0,0,0.55)', backgroundColor: 'rgba(12,16,14,0.92)',
        backgroundImage: url ? `url("${url}")` : undefined, backgroundRepeat: 'no-repeat',
        backgroundSize: `${plan.columns * plan.width * scale}px ${plan.rows * plan.height * scale}px`,
        backgroundPosition: `${-spot.x * scale}px ${-spot.y * scale}px`,
      }} />
  );
}
