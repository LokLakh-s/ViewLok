// « Statistiques de lecture » over the Android player (lib/playback/stats.ts), as the web one (StatsPanel.tsx) in native
// views: a panel at the top left, its sections one under the other, closed by its cross.

import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { StatsSection } from '@/lib/playback/stats';
import { playerColors as colors, radius } from '../theme';

export function StatsPanel({ sections, top, left, maxHeight, onClose }: { sections: StatsSection[]; top: number; left: number; maxHeight: number; onClose(): void }) {
  return (
    <View accessibilityLabel={t('player.stats.toggle')} testID="lv-stats"
      style={{ position: 'absolute', top, left, zIndex: 4, width: 320, maxHeight, borderRadius: radius.md, backgroundColor: 'rgba(7,13,10,0.88)',
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }}>
      <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }}>
        {sections.map((section) => (
          <View key={section.key} style={{ gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: colors.accent, fontSize: 13, fontWeight: '800', marginRight: 32, marginBottom: 4 }}>{section.title}</Text>
            {section.rows.map((row, j) => (
              <Text key={`${row.label}${j}`} style={{ color: colors.text, fontSize: 13, lineHeight: 18 }}>
                <Text style={{ color: colors.textDim, fontWeight: '600' }}>{row.label} : </Text>{row.value}
              </Text>
            ))}
          </View>
        ))}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel={t('player.stats.close')} onPress={onClose} hitSlop={8}
        style={{ position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="close" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}
