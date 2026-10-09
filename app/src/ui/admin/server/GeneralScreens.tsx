// Serveur → Général and Marque, as jellyfin-web 12.1 (src/apps/dashboard/routes/settings, routes/branding).
// Général edits the server's configuration; Marque the site's own brand (SiteBrandSection.tsx), then Jellyfin's "branding" part and the splash screen image.

import { useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { t } from '@/i18n';
import { jellyfinUrl } from '@/lib/config';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import { jellyfin } from '@/lib/jellyfin';
import { imageContentType } from '@/lib/jellyfin/itemAdmin';
import { serverApi } from '@/lib/jellyfin/server/api';
import type { FieldGroup, FormOptions } from '@/lib/jellyfin/server/form';
import { namedSource, systemSource } from '@/lib/jellyfin/server/sources';
import { buildUrl } from '@/lib/jellyfin/urls';
import { useSiteBrand } from '@/lib/siteBrand';
import { colors, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { SmallButton } from '../controls';
import { base64Of, pickFile } from '../settings/inputs';
import { Note, ServerFormScreen } from './ServerForm';
import { SiteBrandSection } from './SiteBrandSection';

const GENERAL: FieldGroup[] = [
  {
    id: 'settings',
    heading: 'server.general.settings',
    fields: [
      { key: 'ServerName', kind: 'text', label: 'server.general.serverName', hint: 'server.general.serverNameHint' },
      { key: 'UICulture', kind: 'select', options: 'languages', label: 'server.general.language', hint: 'server.general.languageHint' },
    ],
  },
  {
    id: 'paths',
    heading: 'server.general.paths',
    fields: [
      { key: 'CachePath', kind: 'path', label: 'server.general.cachePath', hint: 'server.general.cachePathHint' },
      { key: 'MetadataPath', kind: 'path', label: 'server.general.metadataPath', hint: 'server.general.metadataPathHint' },
    ],
  },
  {
    id: 'quickConnect',
    heading: 'server.general.quickConnect',
    fields: [{ key: 'QuickConnectAvailable', kind: 'check', label: 'server.general.quickConnectEnable' }],
  },
  {
    id: 'performance',
    heading: 'server.general.performance',
    fields: [
      { key: 'LibraryScanFanoutConcurrency', kind: 'int', min: 0, empty: 0, label: 'server.general.scanTasks', hint: 'server.general.scanTasksHint' },
      { key: 'ParallelImageEncodingLimit', kind: 'int', min: 0, empty: 0, label: 'server.general.imageEncodings', hint: 'server.general.imageEncodingsHint' },
    ],
  },
];

const loadLanguages = async (signal: AbortSignal): Promise<FormOptions> => ({
  languages: (await serverApi.languages(jellyfin, signal)).map((l) => ({ value: l.Value ?? '', text: l.Name ?? l.Value ?? '' })),
});

export function GeneralScreen() {
  return <ServerFormScreen title={t('admin.sections.general')} groups={GENERAL} source={systemSource} loadOptions={loadLanguages} />;
}

const BRANDING: FieldGroup[] = [
  {
    id: 'splash',
    heading: 'server.branding.splash',
    fields: [{ key: 'SplashscreenEnabled', kind: 'check', label: 'server.branding.splashEnable', hint: 'server.branding.splashSize' }],
  },
  {
    id: 'login',
    fields: [
      { key: 'LoginDisclaimer', kind: 'text', multiline: true, label: 'server.branding.disclaimer', hint: 'server.branding.disclaimerHint' },
      { key: 'CustomCss', kind: 'text', multiline: true, mono: true, label: 'server.branding.css', hint: 'server.branding.cssHint' },
    ],
  },
];

/** The splash screen as the server serves it, a new image or none (the server's own then). */
function SplashImage() {
  const [stamp, setStamp] = useState(() => Date.now());
  const [state, setState] = useState<{ busy: boolean; note: string | null; error: boolean }>({ busy: false, note: null, error: false });
  const { element, ask } = useConfirm();
  const upload = async () => {
    const file = await pickFile('image/*');
    if (!file) return;
    setState({ busy: true, note: null, error: false });
    try {
      await serverApi.uploadSplash(jellyfin, await base64Of(file), imageContentType(file.name, file.type));
      setStamp(Date.now());
      setState({ busy: false, note: t('server.branding.uploaded'), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };
  const remove = async () => {
    if (!(await ask({ title: t('server.branding.delete'), message: t('server.branding.deleteConfirm'), confirmLabel: t('server.branding.delete'), danger: true }))) return;
    setState({ busy: true, note: null, error: false });
    try {
      await serverApi.deleteSplash(jellyfin);
      setStamp(Date.now());
      setState({ busy: false, note: t('server.branding.deleted'), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };
  return (
    <View style={{ gap: space.sm }}>
      <Image source={{ uri: buildUrl(jellyfinUrl(), '/Branding/Splashscreen', { t: stamp }) }} accessibilityLabel={t('server.branding.splash')}
        style={{ width: '100%', maxWidth: 480, aspectRatio: 16 / 9, borderRadius: radius.sm, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}
        resizeMode="cover" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {Platform.OS === 'web' ? <SmallButton title={t('server.branding.upload')} icon="cloud-upload-outline" busy={state.busy} onPress={() => void upload()} /> : null}
        <SmallButton title={t('server.branding.delete')} icon="trash-outline" kind="danger" disabled={state.busy} onPress={() => void remove()} />
      </View>
      {state.note ? <Note text={state.note} error={state.error} /> : null}
      {element}
    </View>
  );
}

/** « Marque »: the site's own brand first, where the brand lets its administrator set it (SiteBrandSection.tsx), then Jellyfin's. */
export function BrandingScreen() {
  const site = useSiteBrand();
  return (
    <ServerFormScreen title={t('admin.sections.branding')} subtitle={t(site.editable ? 'server.branding.subtitleSite' : 'server.branding.subtitle')} groups={BRANDING}
      source={namedSource('branding')} top={<SiteBrandSection />} after={(id) => (id === 'splash' ? <SplashImage /> : null)} />
  );
}
