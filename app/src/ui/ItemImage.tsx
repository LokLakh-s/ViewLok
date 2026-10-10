// A picture from Jellyfin at the size it is shown (sharp on high-density screens),
// with a placeholder - the mark, faded, and the title - when there is none or it fails.

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { jellyfinUrl } from '@/lib/config';
import { imageUrl, type ImageRef } from '@/lib/jellyfin/urls';
import { Mark } from './Brand';
import { colors, font, radius } from './theme';
import { imagePixelRatio } from '@/lib/uiScale';

export function ItemImage({ image, width, height, title, rounded = radius.sm, quality }: {
  image: ImageRef | null;
  width: number;
  height: number;
  /** Shown on the placeholder. */
  title?: string;
  rounded?: number;
  quality?: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const uri = image ? imageUrl(jellyfinUrl(), image, { maxWidth: Math.round(width * imagePixelRatio()), quality }) : null;
  const show = uri !== null && failed !== uri;
  return (
    <View style={{ width, height, borderRadius: rounded, overflow: 'hidden', backgroundColor: colors.surfaceHigh }}>
      {show ? (
        <Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed(uri)} style={{ width, height }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 8 }}>
          <View style={{ opacity: 0.35 }}><Mark height={Math.min(width, height) * 0.3} /></View>
          {title ? (
            <Text numberOfLines={3} style={{ color: colors.textDim, fontSize: font.small, textAlign: 'center' }}>{title}</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}
