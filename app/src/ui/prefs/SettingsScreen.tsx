// "Réglages" (asked 10/10/2026: one page, as a music app's app/(main)/settings.tsx; in the sidebar since 18/10/2026): who is
// signed in, then the member's settings in groups, each a row leading to its page - Apparence (theme, home, interface
// size), Lecture (playback, subtitles, viewing), Compte (notifications, a TV's Quick Connect code, the password, the friends),
// Applis (the apps to install, their updates, the version), Nouveautés; the guide above them (21/10/2026). A row shows only when
// its page works for this member (viewing and notifications: the rules they had in the account menu). The profile photo is
// at the top (21/10/2026): a press on it changes it (ui/photo/ProfilePhoto.tsx).

import type { ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { brand } from '@/brand';
import { APP_VERSION } from '@/lib/config';
import { useSiteBrand } from '@/lib/siteBrand';
import { ExternalLink } from '@/ui/jellycrowd/ExternalLink';
import { guideHref } from '@/lib/jellycrowd/routes';
import { prefsHrefs } from '@/lib/nav';
import { desktopBridge } from '@/lib/tvMode';
import { photoSource, useMyPhoto } from '@/lib/photo';
import { brickSharedLook, brickSignIn } from '@/bricks/installed';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useNotice } from '../admin/Notice';
import type { IconName, PressState } from '../kit';
import { canPickPhoto, ProfilePhoto, usePhotoChange } from '../photo/ProfilePhoto';
import { useGutter } from '../layout';
import { LinkBox } from '../LinkBox';
import { useNav } from '../nav/NavState';
import { ScreenHeader } from '../nav/ScreenHeader';
import { colors, font, radius, space } from '../theme';
import { Columns } from '../Columns';
import { useNewsUnread } from '@/lib/news';
import { UnreadDot } from '../NewsScreen';
import { presetKey } from './presetKey';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';

function Group({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  return (
    <View role="group" aria-label={title}
      style={{ gap: space.xs, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingBottom: space.xs }}>
        <Ionicons name={icon} size={18} color={colors.accent} />
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Row({ href, icon, label, hint, dot = false }: { href: Href; icon: IconName; label: string; hint: string; dot?: boolean }) {
  return (
    <LinkBox href={href} label={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, paddingHorizontal: space.sm, borderRadius: radius.md }}
      hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
      <Ionicons name={icon} size={20} color={colors.textDim} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{hint}</Text>
      </View>
      {dot ? <UnreadDot /> : null}
      <Ionicons name="chevron-forward" size={16} color={colors.textDim} />
    </LinkBox>
  );
}

export function SettingsScreen() {
  const gutter = useGutter();
  const { session } = useSession();
  const { rights } = useNav();
  const { theme } = useTheme();
  const site = useSiteBrand();
  const user = session?.user;
  const notice = useNotice();
  const photo = usePhotoChange(notice.show);
  const { hasPhoto } = useMyPhoto(user?.name ?? '');
  const unread = useNewsUnread();
  const { access } = useCatalogAccess();
  const themeName = 'preset' in theme ? t(presetKey(theme.preset)) : t('prefs.theme.mine');
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <ScreenHeader title={t('prefs.title')} />
      {user ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface,
          borderWidth: 1, borderColor: colors.border }}>
          <ProfilePhoto size={72} busy={photo.busy} onPress={canPickPhoto ? () => void photo.change() : undefined} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.text, fontSize: font.body + 4, fontWeight: '800' }} accessibilityLabel={t('prefs.signedInAs', { name: user.name })}>{user.name}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{canPickPhoto ? t(photoSource().words.changeHint) : t('prefs.photo.webOnly')}</Text>
            {canPickPhoto && hasPhoto ? (
              <Pressable accessibilityRole="button" onPress={() => void photo.remove()} disabled={photo.busy} hitSlop={6} style={{ alignSelf: 'flex-start' }}>
                {({ hovered }: PressState) => (
                  <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{t('prefs.photo.remove')}</Text>
                )}
              </Pressable>
            ) : null}
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('prefs.version', { version: APP_VERSION })}</Text>
            {/* The site under a name of its own: the one mention of the software it runs (docs/VERSION-PUBLIQUE.md, decision 22). */}
            {site.name && brand.project ? (
              <ExternalLink href={brand.project.url} label={t('prefs.poweredByLabel', { app: brand.name })} style={() => ({ alignSelf: 'flex-start' })}>
                <Text style={{ color: colors.textDim, fontSize: font.small, textDecorationLine: 'underline' }}>
                  {t('prefs.poweredBy', { app: brand.name, licence: brand.project.licence })}
                </Text>
              </ExternalLink>
            ) : null}
          </View>
        </View>
      ) : null}
      {notice.element}
      {/* The guide, first (asked 21/10/2026): everything a member can do, in pictures (ui/guide/). */}
      {rights.guide ? (
        <LinkBox href={guideHref} label={t('guide.settingsCard.title')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface,
            borderWidth: 1, borderColor: colors.border }}
          hoverStyle={{ borderColor: colors.accent }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: `${colors.accent}22`, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="map-outline" size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{t('guide.settingsCard.title')}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{t('guide.settingsCard.hint')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textDim} />
        </LinkBox>
      ) : null}
      <Columns min={340} max={3} gap={space.lg}>
        <Group title={t('prefs.groups.appearance')} icon="color-palette-outline">
          <Row href={prefsHrefs.theme} icon="color-palette-outline" label={t('prefs.rows.theme')} hint={`${themeName} · ${t('prefs.rows.themeHint')}`} />
          <Row href={prefsHrefs.language} icon="globe-outline" label={t('prefs.rows.language')} hint={t(brickSharedLook()?.words.languageHint ?? 'prefs.rows.languageHint')} />
          <Row href={prefsHrefs.home} icon="grid-outline" label={t('prefs.rows.home')} hint={t('prefs.rows.homeHint')} />
          <Row href={prefsHrefs.display} icon="resize-outline" label={t('prefs.rows.display')} hint={t('prefs.rows.displayHint')} />
          {/* « Manette » (08/12/2026): in the desktop app, where the TV mode reads a controller. */}
          {desktopBridge() ? <Row href={prefsHrefs.controller} icon="game-controller-outline" label={t('prefs.rows.controller')} hint={t('prefs.rows.controllerHint')} /> : null}
        </Group>
        <Group title={t('prefs.groups.watching')} icon="play-circle-outline">
          <Row href={prefsHrefs.playback} icon="play-outline" label={t('prefs.rows.playback')} hint={t('prefs.rows.playbackHint')} />
          <Row href={prefsHrefs.subtitles} icon="text-outline" label={t('prefs.rows.subtitles')} hint={t('prefs.rows.subtitlesHint')} />
          <Row href={prefsHrefs.devicePlayback} icon="phone-portrait-outline" label={t('prefs.rows.devicePlayback')} hint={t('prefs.rows.devicePlaybackHint')} />
          {rights.visible && rights.viewing ? (
            <Row href={prefsHrefs.viewing} icon="language-outline" label={t('prefs.rows.viewing')} hint={t('prefs.rows.viewingHint')} />
          ) : null}
        </Group>
        <Group title={t('prefs.groups.account')} icon="person-circle-outline">
          {rights.catalog ? (
            <Row href={prefsHrefs.notifications} icon="notifications-outline" label={t('prefs.rows.notifications')} hint={t('prefs.rows.notificationsHint')} />
          ) : null}
          <Row href={prefsHrefs.quickConnect} icon="tv-outline" label={t('prefs.rows.quickConnect')} hint={t('prefs.rows.quickConnectHint')} />
          {/* The Jellyfin account's: a brick's provider keeps its own, a child's profile is opened by its parents. */}
          {!brickSignIn() && !rights.child ? <Row href={prefsHrefs.password} icon="key-outline" label={t('prefs.rows.password')} hint={t('prefs.rows.passwordHint')} /> : null}
          {rights.viewing ? <Row href={prefsHrefs.friends} icon="people-outline" label={t('prefs.rows.friends')} hint={t('prefs.rows.friendsHint')} /> : null}
          {/* « Médias signalés » (12/11/2026, lib/badMedia.ts): while ViewLok's server offers « Mauvais média ». */}
          {access.kind === 'visible' && access.badMedia ? <Row href={prefsHrefs.badMedia} icon="trash-bin-outline" label={t('badMedia.screen.title')} hint={t('badMedia.screen.rowHint')} /> : null}
        </Group>
        {/* The apps to install, their updates, the version (18/10/2026, as a music app's section "Appli PC et téléphone"). */}
        <Group title={t('prefs.groups.apps')} icon="download-outline">
          <Row href={prefsHrefs.apps} icon="download-outline" label={t('prefs.rows.apps')} hint={t('prefs.rows.appsHint')} />
        </Group>
        {/* What changed, version by version (ui/NewsScreen.tsx); a dot until read. */}
        <Group title={t('news.group')} icon="sparkles-outline">
          <Row href={prefsHrefs.news} icon="sparkles-outline" label={t('news.title')} hint={t('news.hint')} dot={unread} />
        </Group>
      </Columns>
    </ScrollView>
  );
}
