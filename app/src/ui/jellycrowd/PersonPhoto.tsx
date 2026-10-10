// A person's photo (TMDB's image CDN), round; their initial when TMDB has none or it fails
// (as JellyCrowd's cast strip does: Web/catalog.js, renderCast).

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { profileUrl } from '@/lib/jellycrowd/images';
import { colors } from '../theme';
import { imagePixelRatio } from '@/lib/uiScale';

export function PersonPhoto({ path, name, size }: { path: string | null | undefined; name: string; size: number }) {
  const uri = profileUrl(path, Math.round(size * imagePixelRatio()));
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: colors.surfaceHigh,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}>
      {uri && failed !== uri
        ? <Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed(uri)} style={{ width: size, height: size }} />
        : <Text style={{ color: colors.textDim, fontSize: Math.round(size * 0.38), fontWeight: '800' }}>{(name || '?').slice(0, 1).toUpperCase()}</Text>}
    </View>
  );
}
