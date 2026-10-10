// "Mises à jour" of "Réglages" › Appli PC et téléphone (asked 18/10/2026, as a music app's): « Rechercher les mises à
// jour » looks at once (lib/updates.ts) and says, for each thing this device runs, what it found, with what to do:
// « Recharger » a site behind, « Installer » a desktop app's update found (its update screen; « Télécharger » on a Mac
// and for Windows' 0.88.0), « Télécharger » the Android app's, or its app manager's page (bricks/types.ts, AppsSource).

import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { t } from '@/i18n';
import { desktopApp, mustReinstall } from '@/lib/apps';
import { appsSource, publishedAndroid } from '@/lib/appsSource';
import { APP_VERSION } from '@/lib/config';
import { checkDesktopUpdate, DESKTOP_CHECK_FROM, installDesktopUpdate } from '@/lib/desktopUpdate';
import { lookForUpdates, type UpdateFinding } from '@/lib/updates';
import { reloadIntoUpdate, siteVersion } from '@/lib/webUpdate';
import { Body, Button } from '../kit';
import { colors, font, space } from '../theme';

type Line = { text: string; action?: { title: string; run(): void } };

function lineOf(f: UpdateFinding): Line {
  switch (f.kind) {
    case 'web':
      if (f.state === 'unknown') return { text: t('prefs.updates.unknown') };
      return f.state === 'new'
        ? { text: t('prefs.updates.webNew', { version: f.version }), action: { title: t('prefs.updates.reload'), run: reloadIntoUpdate } }
        : { text: t('prefs.updates.webCurrent', { version: f.version }) };
    case 'desktop':
      if (f.state === 'old') return { text: t('prefs.updates.desktopOld', { version: f.version, next: DESKTOP_CHECK_FROM }) };
      if (f.state === 'unavailable') return { text: t('prefs.updates.desktopUnknown') };
      if (f.state === 'none') return { text: t('prefs.updates.desktopCurrent', { version: f.version }) };
      if (f.state === 'downloading') return { text: t('prefs.updates.desktopDownloading', { version: f.version }) };
      return f.manual
        ? { text: t(mustReinstall() ? 'prefs.updates.desktopReinstall' : 'prefs.updates.desktopPublished', { version: f.version }), action: { title: t('prefs.updates.download'), run: installDesktopUpdate } }
        : { text: t('prefs.updates.desktopReady', { version: f.version }), action: { title: t('prefs.updates.restart'), run: installDesktopUpdate } };
    case 'android':
      if (f.state === 'unknown') return { text: t('prefs.updates.unknown') };
      return f.state === 'new'
        ? { text: t('prefs.updates.androidNew', { version: f.version }), action: { title: t(appsSource().manager?.open ?? 'prefs.updates.download'), run: () => void Linking.openURL(f.url) } }
        : { text: t('prefs.updates.androidCurrent', { version: f.version }) };
  }
}

export function Updates() {
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<Line[] | null>(null);
  async function look() {
    setBusy(true);
    try {
      const found = await lookForUpdates({
        platform: Platform.OS, appVersion: APP_VERSION, siteVersion, desktop: desktopApp(), checkDesktop: checkDesktopUpdate, android: publishedAndroid,
      });
      setLines(found.map(lineOf));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: space.md }}>
      <Body dim>{t('prefs.updates.hint')}</Body>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button kind="secondary" icon="refresh-outline" title={t('prefs.updates.check')} busy={busy} onPress={() => void look()} />
      </View>
      {lines ? (
        <View role="status" aria-live="polite" style={{ gap: space.md }}>
          {lines.map((l) => (
            <View key={l.text} style={{ gap: space.sm }}>
              <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{l.text}</Text>
              {l.action ? <View style={{ alignSelf: 'flex-start' }}><Button title={l.action.title} onPress={l.action.run} /></View> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
