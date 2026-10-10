// A form control's label, and a hint under it in small.

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { colors, font } from '../../theme';

export function Label({ children, hint }: { children: ReactNode; hint?: string | null }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{children}</Text>
      {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{hint}</Text> : null}
    </View>
  );
}
