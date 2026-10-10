// An address that leads nowhere (a stale link, a typo).

import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { t } from '@/i18n';
import { Mark } from '@/ui/Brand';
import { Body, Button, Screen } from '@/ui/kit';
import { colors, font, space } from '@/ui/theme';

export default function NotFound() {
  const router = useRouter();
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: space.lg }}>
        <View style={{ opacity: 0.5 }}><Mark height={64} /></View>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title, fontWeight: '700' }}>{t('common.notFound.title')}</Text>
        <Body dim center>{t('common.notFound.body')}</Body>
      </View>
      <Button icon="home-outline" title={t('common.notFound.home')} onPress={() => router.replace('/')} />
    </Screen>
  );
}
