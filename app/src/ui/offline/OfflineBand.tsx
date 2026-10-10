// The Android app without the network (lib/offline/): a band above the screens says the downloads still play, and
// leads to them. Looked at when shown, when the app comes back, and every 20 s; the network back, what was watched
// offline goes to the server at once.

import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { t } from '@/i18n';
import { offline, useOfflineCopies } from '@/lib/offline/store';
import { ButtonLink } from '../jellycrowd/ButtonLink';
import { colors, font, space } from '../theme';

const LOOK_MS = 20_000;

export function OfflineBand() {
  const copies = useOfflineCopies();
  const [none, setNone] = useState(() => offline.network() === 'none');
  useEffect(() => {
    if (!offline.available) return;
    let was = offline.network();
    const look = () => {
      const now = offline.network();
      if (was === 'none' && now && now !== 'none') void offline.upkeep();
      was = now;
      setNone(now === 'none');
    };
    const timer = setInterval(look, LOOK_MS);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') look(); });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  if (!none || !copies.some((c) => c.state === 'done')) return null;
  return (
    <View role="status" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceHigh,
      paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: font.small, flex: 1, minWidth: 200 }}>{t('offline.offlineBand')}</Text>
      <ButtonLink href={'/offline' as Href} compact icon="phone-portrait-outline" title={t('offline.offlineBandOpen')} />
    </View>
  );
}
