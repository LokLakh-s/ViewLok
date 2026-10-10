// A streaming platform's logo (TMDB's image CDN), a rounded square; its initial when TMDB
// has none or it fails.

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { logoUrl } from '@/lib/jellycrowd/images';
import { colors } from '../theme';
import { imagePixelRatio } from '@/lib/uiScale';

export function ProviderLogo({ path, name, size }: { path: string | null | undefined; name: string; size: number }) {
  const uri = logoUrl(path, Math.round(size * imagePixelRatio()));
  const [failed, setFailed] = useState<string | null>(null);
  const radius = Math.round(size * 0.24);
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surfaceHigh,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}>
      {uri && failed !== uri
        ? <Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed(uri)} style={{ width: size, height: size }} />
        : <Text style={{ color: colors.textDim, fontSize: Math.round(size * 0.45), fontWeight: '800' }}>{name.slice(0, 1).toUpperCase()}</Text>}
    </View>
  );
}
