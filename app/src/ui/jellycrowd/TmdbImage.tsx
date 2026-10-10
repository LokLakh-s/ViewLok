// A JellyCrowd title's picture (poster or backdrop) at the size it shows, with the same
// placeholder as the library's pictures (the mark, faded, and the title) when there is
// none or it fails. A poster falls back to the library's own picture (Jellyfin's Primary
// image) when TMDB has none or it fails, for a title already in the library
// (lib/jellycrowd/poster.ts): the one poster component of JellyCrowd's screens.

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { backdropUrl } from '@/lib/jellycrowd/images';
import { posterSources } from '@/lib/jellycrowd/poster';
import { Mark } from '../Brand';
import { colors, font, radius } from '../theme';
import { imagePixelRatio } from '@/lib/uiScale';

export function TmdbImage({ path, kind, width, height, title, rounded = radius.sm, jellyfinItemId }: {
  path: string | null | undefined;
  kind: 'poster' | 'backdrop';
  width: number;
  height: number;
  /** Shown on the placeholder. */
  title?: string;
  rounded?: number;
  /** The title's library item, when it has one: its picture when TMDB has none (posters). */
  jellyfinItemId?: string | null;
}) {
  const px = Math.round(width * imagePixelRatio());
  const sources = kind === 'poster' ? posterSources(path, jellyfinItemId, px) : [backdropUrl(path, px)].filter((u): u is string => u !== null);
  // The sources that failed to load: the next one is tried, then the placeholder.
  const [failed, setFailed] = useState<readonly string[]>([]);
  const uri = sources.find((s) => !failed.includes(s)) ?? null;
  return (
    <View style={{ width, height, borderRadius: rounded, overflow: 'hidden', backgroundColor: colors.surfaceHigh }}>
      {uri ? (
        <Image key={uri} source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed((f) => [...f, uri])} style={{ width, height }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 8 }}>
          <View style={{ opacity: 0.35 }}><Mark height={Math.min(width, height) * 0.3} /></View>
          {title ? <Text numberOfLines={3} style={{ color: colors.textDim, fontSize: font.small, textAlign: 'center' }}>{title}</Text> : null}
        </View>
      )}
    </View>
  );
}
