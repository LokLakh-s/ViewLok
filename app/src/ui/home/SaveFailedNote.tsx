// A discreet line when the home's layout did not reach the account: it stays on this
// device, and "Réessayer" sends it again. Nothing otherwise (but the live region, so a
// screen reader hears it appear).

import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { useHomeLayout } from '@/lib/useHomeLayout';
import type { PressState } from '../kit';
import { colors, font, radius, space } from '../theme';

export function SaveFailedNote() {
  const { saveFailed, retry } = useHomeLayout();
  return (
    <View aria-live="polite">
      {saveFailed ? (
        <View role="status" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, maxWidth: 720 }}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.gold} />
          <Text style={{ flexShrink: 1, color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{t('homeLayout.saveFailed')}</Text>
          <Pressable accessibilityRole="button" onPress={retry} hitSlop={6}
            style={({ hovered }: PressState) => ({ paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{t('homeLayout.retry')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
