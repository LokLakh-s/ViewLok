// The band of the administrator's tips (lib/jellycrowd/admin/tips.ts), above the administration's pages: one tip a
// visit. Its button, which leads to the setting, and its cross both deal with it: it never comes back.
// « Ne plus en afficher » turns them all off (Réglages › Général turns them on again).

import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { loadConfig, saveConfig } from '@/lib/jellycrowd/admin/settings/api';
import { settingsTransport } from '@/lib/jellycrowd/admin/settings/transport';
import { nextTip, seenTips, seenTipsBody, TIPS_PREFS_CLIENT, TIPS_PREFS_ID, type TIPS } from '@/lib/jellycrowd/admin/tips';
import { displayPreferencesApi } from '@/lib/jellyfin/displayPreferences';
import { jellyfin } from '@/lib/jellyfin';
import { useSession } from '@/lib/session';
import { IconButton } from '../kit';
import { colors, font, onAccent, pill, space } from '../theme';
import { useNotice } from './Notice';

type Shown = { tip: (typeof TIPS)[number]; seen: string[] };

export function AdminTip() {
  const userId = useSession().session?.user.id ?? null;
  const router = useRouter();
  const notice = useNotice();
  const [shown, setShown] = useState<Shown | null>(null);
  const busy = useRef(false);

  // A tip is a comfort: what cannot be read shows none, rather than one already seen.
  useEffect(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const settings = await loadConfig(settingsTransport, signal);
      if (settings.AdminTipsEnabled !== true) return;
      const seen = seenTips(await displayPreferencesApi.get(jellyfin, TIPS_PREFS_ID, userId, TIPS_PREFS_CLIENT, signal));
      const tip = await nextTip(settings, seen, () => adminApi.storage(jellyfin, signal).then((s) => s.Space, () => null));
      if (tip && !signal.aborted) setShown({ tip, seen });
    })().catch(() => {});
    return () => controller.abort();
  }, [userId]);

  const dealtWith = () => {
    if (!shown || !userId) return;
    setShown(null);
    displayPreferencesApi.update(jellyfin, TIPS_PREFS_ID, userId, TIPS_PREFS_CLIENT, seenTipsBody(shown.seen, shown.tip.id)).catch(() => {});
  };
  const turnOff = () => {
    if (busy.current) return;
    busy.current = true;
    saveConfig(settingsTransport, [{ kind: 'set', key: 'AdminTipsEnabled', from: true, to: false }])
      .then(() => { setShown(null); notice.show(t('admin.tips.off')); }, (e: unknown) => notice.show(adminErrorMessage(e), 'error'))
      .finally(() => { busy.current = false; });
  };

  if (!shown) return notice.element;
  const { id, href } = shown.tip;
  return (
    <>
      <View role="region" aria-label={t('admin.tips.label')} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceHigh,
        paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Ionicons name="bulb-outline" size={20} color={colors.gold} />
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.sm }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t(`admin.tips.items.${id}.title`)}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{t(`admin.tips.items.${id}.text`)}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Pressable role="button" onPress={() => { dealtWith(); router.push(href as Href); }}
              style={{ backgroundColor: colors.accent, borderRadius: pill(32), paddingHorizontal: space.md, paddingVertical: 6 }}>
              <Text style={{ color: onAccent(colors.accent), fontSize: font.small, fontWeight: '700' }}>{t('admin.tips.open')}</Text>
            </Pressable>
            <Pressable role="button" onPress={turnOff} hitSlop={6}>
              <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600', textDecorationLine: 'underline' }}>{t('admin.tips.never')}</Text>
            </Pressable>
          </View>
        </View>
        <IconButton icon="close" size={32} label={t('admin.tips.close')} onPress={dealtWith} />
      </View>
      {notice.element}
    </>
  );
}
