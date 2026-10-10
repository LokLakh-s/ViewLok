// What a screen that broke shows instead of stopping the app (expo-router's ErrorBoundary, exported by the
// layouts): it says so, the failure goes to the gateway's log (lib/report), and the member may try again or go
// home. Drawn with nothing a broken screen could have taken down: no session, no navigation frame.

import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { router, type ErrorBoundaryProps } from 'expo-router';
import { t } from '@/i18n';
import { reportProblem } from '@/lib/report';
import { Mark } from './Brand';
import { Button } from './kit';
import { colors, font, space } from './theme';

export function ScreenError({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    void reportProblem('render', error);
  }, [error]);
  return (
    <View role="alert" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl, backgroundColor: colors.bg }}>
      <Mark height={48} />
      <Text style={{ color: colors.text, fontSize: font.title, fontWeight: '700', textAlign: 'center' }}>{t('common.screenError.title')}</Text>
      <Text style={{ color: colors.textDim, fontSize: font.body, lineHeight: 22, textAlign: 'center', maxWidth: 460 }}>{t('common.screenError.body')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md }}>
        <Button title={t('common.retry')} icon="refresh" onPress={() => void retry()} />
        <Button title={t('common.notFound.home')} kind="secondary" icon="home-outline" onPress={() => { void retry(); router.replace('/'); }} />
      </View>
    </View>
  );
}
