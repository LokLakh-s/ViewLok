// The picture of a moment over the position bar (lib/playback/trickplay.ts), on the phone: the tile's address with the
// member's header (the image cache keeps it), cut to the picture by a frame. The web's: Trickplay.tsx.

import { useState } from 'react';
import { Image, View } from 'react-native';
import { jellyfinUrl } from '@/lib/config';
import { jellyfinAuthorization } from '@/lib/jellyfin';
import { trickplaySpot, trickplayTilePath, type TrickplayPlan } from '@/lib/playback/trickplay';

export interface TrickplayTiles {
  urls: Readonly<Record<number, string>>;
  want(tile: number): void;
}

const NONE: TrickplayTiles = { urls: {}, want: () => {} };

/** Nothing to keep here: the image cache does it. */
export function useTrickplayTiles(_plan: TrickplayPlan | null): TrickplayTiles {
  return NONE;
}

/** The picture of `seconds`, `width` points wide (its height as the pictures are). */
export function TrickplayThumb({ plan, seconds, width }: { plan: TrickplayPlan; seconds: number; tiles: TrickplayTiles; width: number }) {
  const spot = trickplaySpot(plan, seconds);
  const scale = width / plan.width;
  const [failed, setFailed] = useState<number | null>(null);
  return (
    <View pointerEvents="none" testID="lv-trickplay"
      style={{ width, height: Math.round(plan.height * scale), borderRadius: 6, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)',
        backgroundColor: 'rgba(12,16,14,0.92)' }}>
      {failed === spot.tile ? null : (
        <Image source={{ uri: `${jellyfinUrl()}${trickplayTilePath(plan, spot.tile)}`, headers: { Authorization: jellyfinAuthorization() } }}
          onError={() => setFailed(spot.tile)} fadeDuration={0}
          style={{ position: 'absolute', left: -spot.x * scale, top: -spot.y * scale, width: plan.columns * plan.width * scale, height: plan.rows * plan.height * scale }} />
      )}
    </View>
  );
}
