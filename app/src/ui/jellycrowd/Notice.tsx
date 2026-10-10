// What a catalogue screen shows instead of its content: JellyCrowd out of order (with a
// way to try again), not open to this member, or still being asked.

import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import { Body, Button, Loading } from '../kit';
import { colors, radius, space } from '../theme';

export function Notice({ icon, message, onRetry }: { icon: 'cloud-offline-outline' | 'lock-closed-outline' | 'alert-circle-outline'; message: string; onRetry?(): void }) {
  return (
    <View role="status" style={{ padding: space.lg, gap: space.md, alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md, maxWidth: 720 }}>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
        <Ionicons name={icon} size={22} color={colors.textDim} />
        <View style={{ flex: 1 }}><Body>{message}</Body></View>
      </View>
      {onRetry && <Button kind="secondary" icon="refresh" title={t('common.retry')} onPress={onRetry} />}
    </View>
  );
}

/** The screen's body when the catalogue cannot be shown; null when it can. */
export function AccessGate({ access, retry }: { access: CatalogAccess; retry(): void }) {
  if (access.kind === 'loading') return <Loading />;
  if (access.kind === 'unavailable') return <Notice icon="cloud-offline-outline" message={t('catalog.notice.unavailable')} onRetry={retry} />;
  if (access.kind === 'hidden') return <Notice icon="lock-closed-outline" message={t('catalog.notice.hidden')} />;
  return null;
}
