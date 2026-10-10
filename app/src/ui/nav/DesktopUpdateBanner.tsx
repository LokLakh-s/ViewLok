// The desktop app found its next version (lib/desktopUpdate.ts): offered in one click, which opens the app's update
// screen (downloading, a progress bar, then the app starts again; desktop/updates.js); "Plus tard" hides it, and the
// next start offers it again (a music app's banner, asked 10/10/2026; nothing installed on quitting since the desktop app
// 0.88.0, a member's word of 09/12/2026). An app older than 0.88.0 downloaded it first: the click restarts into it.
// The Mac app and Windows' 0.88.0 cannot update themselves: the click opens the download; nor can the Android app
// (lib/androidUpdate.ts).

import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import { useAndroidUpdate } from '@/lib/androidUpdate';
import { mustReinstall } from '@/lib/apps';
import { installDesktopUpdate, useDesktopUpdate } from '@/lib/desktopUpdate';
import { colors, font, pill, space } from '../theme';

/** The version put off with "Plus tard" (a newer one is offered again). */
let putOff: string | null = null;

export function DesktopUpdateBanner() {
  const desktop = useDesktopUpdate();
  const android = useAndroidUpdate();
  const update = desktop ?? (android ? { version: android.version, manual: true } : null);
  const [later, setLater] = useState(() => putOff);
  const [going, setGoing] = useState(false);
  if (!update || later === update.version) return null;
  const { version, manual } = update;
  return (
    <View role="region" aria-label={t('nav.update.label')} accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.md, backgroundColor: colors.accent, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
      <Text style={{ color: colors.accentText, fontSize: font.small + 1, flex: 1, minWidth: 200 }}>
        {going ? t('nav.update.installing') : t(mustReinstall() ? 'nav.update.reinstallText' : android ? 'nav.update.androidText' : manual ? 'nav.update.manualText' : 'nav.update.text', { version })}
      </Text>
      {going ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginLeft: 'auto' }}>
          <Pressable accessibilityRole="button" onPress={() => { putOff = version; setLater(version); }} hitSlop={6}>
            <Text style={{ color: colors.accentText, fontSize: font.small + 1, fontWeight: '600', textDecorationLine: 'underline' }}>{t('nav.update.later')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => {
            if (android) return void Linking.openURL(android.url).catch(() => undefined);
            if (!manual) setGoing(true);
            installDesktopUpdate();
          }}
            style={{ backgroundColor: colors.accentText, borderRadius: pill(32), paddingHorizontal: space.md, paddingVertical: 6 }}>
            <Text style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '700' }}>{t(manual ? 'nav.update.download' : 'nav.update.restart')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
