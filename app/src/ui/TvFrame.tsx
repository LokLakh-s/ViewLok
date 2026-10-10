// A TV crops the edges of the picture (overscan: up to 5 % of each side; 21/11/2026 on a member's TV, the tabs' names
// and the titles' first letters cut off): there, the screens keep Android TV's safe margins (48 × 27 dp), on the
// theme's background; the desktop app's TV mode too (a Steam Deck on a TV, lib/tvMode.ts). Anywhere else, nothing.

import type { ReactNode } from 'react';
import { View } from 'react-native';
import { TV_LAYOUT } from '@/lib/auth/onTv';
import { colors } from './theme';

export function TvFrame({ children }: { children: ReactNode }) {
  if (!TV_LAYOUT) return <>{children}</>;
  return <View style={{ flex: 1, backgroundColor: colors.bg, paddingHorizontal: 48, paddingVertical: 27 }}>{children}</View>;
}
