// The guide offered at the top of the home (asked 21/10/2026, "1re fois"): until closed for good, or until the guide is
// opened, on this device (lib/guide.ts). Not when the administrator turned the guide off.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { guideBannerDue, markGuideSeen } from '@/lib/guide';
import { guideHref } from '@/lib/jellycrowd/routes';
import { persistentStore } from '@/lib/storage';
import { ButtonLink } from '../jellycrowd/ButtonLink';
import type { PressState } from '../kit';
import { useNav } from '../nav/NavState';
import { colors, font, radius, space } from '../theme';

/** `gutter`: the page's side margin, kept around the band. */
export function GuideBanner({ gutter }: { gutter: number }) {
  const { rights } = useNav();
  const [due, setDue] = useState(() => guideBannerDue(persistentStore));
  if (!rights.guide || !due) return null;
  const close = () => {
    markGuideSeen(persistentStore);
    setDue(false);
  };
  return (
    <View style={{ paddingHorizontal: gutter }}>
      <View role="region" aria-label={t('guide.settingsCard.title')}
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg,
          backgroundColor: colors.surface, borderWidth: 1, borderColor: `${colors.accent}66` }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `${colors.accent}22`, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="map-outline" size={24} color={colors.accent} />
        </View>
        <Text style={{ flex: 1, minWidth: 220, color: colors.text, fontSize: font.body, lineHeight: 22 }}>{t('guide.banner.text')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Pressable role="button" onPress={close} hitSlop={6}>
            {({ hovered }: PressState) => (
              <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{t('guide.banner.close')}</Text>
            )}
          </Pressable>
          <ButtonLink href={guideHref as Href} compact icon="map-outline" title={t('guide.banner.open')} />
        </View>
      </View>
    </View>
  );
}
