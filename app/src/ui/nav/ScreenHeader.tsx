// A screen's title, said once. On a computer it is the page's heading, with what goes beside
// it (`children`: links, a button). On a phone the header row shows it (it is handed to the
// navigation while the screen is the one shown) and the page keeps only what goes beside it.
// A screen without one gets its address's title in the phone's header (lib/nav.ts routeTitle).

import { useCallback, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, usePathname } from 'expo-router';
import { useNavFrame } from '../layout';
import { colors, font, space } from '../theme';
import { useTitleSetter } from './NavState';

export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  const frame = useNavFrame();
  const setTitle = useTitleSetter();
  const path = usePathname();
  useFocusEffect(useCallback(() => {
    if (title) setTitle?.({ path, title });
  }, [setTitle, path, title]));
  if (frame.top > 0) {
    return children ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>{children}</View> : null;
  }
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.hero, fontWeight: '800' }}>{title}</Text>
      {children}
    </View>
  );
}
