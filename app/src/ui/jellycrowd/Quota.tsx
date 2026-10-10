// The member's storage quota: used / total and a bar (green, gold past 80 %, red when
// full), or the used size alone when unlimited. For an administrator, what requests in
// flight reserve follows the used part (an upper bound, said so; members get 0 from the
// server), as JellyCrowd's own gauges draw it (Web/requests.js renderQuota).

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatBytes, quotaView, reservedPart } from '@/lib/jellycrowd/quota';
import type { QuotaInfo } from '@/lib/jellycrowd/types';
import { colors, font, space } from '../theme';
import { reservedColor, ReservedLine } from './member/QuotaViews';

export function QuotaMeter({ quota, note }: { quota: QuotaInfo; note?: string }) {
  const v = quotaView(quota);
  const fill = v.full ? colors.danger : v.percent >= 80 ? colors.gold : colors.accent;
  const usedFill = Math.max(v.percent, v.percent > 0 ? 2 : 0);
  const reserved = reservedPart(quota, usedFill);
  const meterLabel = reserved && reserved.fill > 0
    ? t('parity.quota.reservedMeter', { percent: v.percent, size: formatBytes(reserved.bytes) })
    : t('catalog.quota.meter', { percent: v.percent });
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Ionicons name="server-outline" size={16} color={colors.textDim} />
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('catalog.quota.title')}</Text>
        <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{v.label}</Text>
        {v.full && <Text style={{ color: colors.danger, fontSize: font.small, fontWeight: '700' }}>· {t('catalog.quota.full')}</Text>}
      </View>
      {!v.unlimited && (
        <View role="meter" aria-valuenow={v.percent} aria-valuemin={0} aria-valuemax={100} aria-label={meterLabel}
          style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: 'hidden', flexDirection: 'row' }}>
          <View style={{ width: `${usedFill}%`, height: 6, backgroundColor: fill }} />
          {reserved && reserved.fill > 0 ? <View testID="quota-reserved" style={{ width: `${reserved.fill}%`, height: 6, backgroundColor: reservedColor() }} /> : null}
        </View>
      )}
      {reserved ? <ReservedLine reserved={reserved} /> : null}
      {note ? <Text style={{ color: colors.textDim, fontSize: 12, lineHeight: 17 }}>{note}</Text> : null}
    </View>
  );
}
