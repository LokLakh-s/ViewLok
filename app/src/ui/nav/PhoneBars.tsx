// The navigation on a phone (a music app's NavBar and Header):
//
// - the header row: a way back (except on the tabs' own pages), the screen's title (the one
//   it gave, ScreenHeader.tsx; otherwise its address's, lib/nav.ts routeTitle: the wordmark
//   at home), then, at home, the pencil that edits it (26/10/2026) and the gear of "Réglages" (a music app's, 18/10/2026), the announcement,
//   the bell and the avatar with its quota ring. The quota stays in sight, the bell one tap away.
// - the tab bar (asked 26/10/2026): ≡, which slides the side panel in from the left (./Overlays.tsx: everything
//   else, « Réglages » included), then Accueil, Recherche, Mes médias and Découvrir (when the catalogue's pages
//   show). Icons and small labels, filled when current, above the phone's own bar (safe area). Pressing the
//   current tab goes back to its first page.

import { brickScreenTitles } from '@/bricks/installed';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { accountHrefs, isCurrent, isTabRoot, moreIsCurrent, phoneTabs, routeTitle } from '@/lib/nav';
import { useNewsUnread } from '@/lib/news';
import { Wordmark } from '../Brand';
import { MemberButtons } from '../jellycrowd/member/MemberBar';
import { IconButton, type PressState } from '../kit';
import { LinkBox } from '../LinkBox';
import { colors, space } from '../theme';
import { useNav } from './NavState';
import { AvatarButton, entryIcon } from './parts';
import { UnreadDot } from '../NewsScreen';

/** The header row's height, without the safe area. */
export const HEADER_HEIGHT = 56;
/** The tab bar's height, without the safe area. */
export const TAB_BAR_HEIGHT = 56;

/** Home's gear (a music app's): "Réglages", the dot while news are unread. */
function SettingsButton() {
  const router = useRouter();
  const unread = useNewsUnread();
  return (
    <View>
      <IconButton icon="settings-outline" label={unread ? `${t('prefs.navLabel')}, ${t('news.unread')}` : t('prefs.navLabel')} size={40}
        onPress={() => router.push(accountHrefs.settings as Href)} />
      {unread ? <View pointerEvents="none" style={{ position: 'absolute', top: 7, right: 7 }}><UnreadDot /></View> : null}
    </View>
  );
}

/** Home's pencil (asked 26/10/2026): the home in edit mode; hidden while it is. */
function EditButton() {
  const router = useRouter();
  // The header is outside the home's screen: the address's own parameters.
  const editing = useGlobalSearchParams<{ edit?: string }>().edit === '1';
  if (editing) return null;
  return <IconButton icon="pencil" label={t('homeLayout.edit.pencil')} size={40} onPress={() => router.push('/?edit=1' as Href)} />;
}

export function PhoneHeader() {
  const nav = useNav();
  const path = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const own = nav.title && nav.title.path === path ? nav.title.title : null;
  const library = nav.libraries.find((l) => l.href === path)?.name;
  const fallback = routeTitle(path, brickScreenTitles);
  const title = own ?? library ?? (fallback.kind === 'text' ? t(fallback.key) : null);
  const back = !isTabRoot(path);
  return (
    <View role="banner" style={{ height: HEADER_HEIGHT + insets.top, paddingTop: insets.top, flexDirection: 'row', alignItems: 'center', gap: space.xs,
      paddingLeft: back ? space.xs : space.lg, paddingRight: space.sm, backgroundColor: colors.bg, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      {back && (
        <IconButton icon="chevron-back" label={t('common.back')} size={40}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        {!own && fallback.kind === 'brand'
          ? <Wordmark size={20} />
          : title ? <Text accessibilityRole="header" numberOfLines={1} style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.2 }}>{title}</Text> : null}
      </View>
      {path === '/' ? <EditButton /> : null}
      {path === '/' ? <SettingsButton /> : null}
      <MemberButtons size={36} />
      <AvatarButton ref={nav.accountButton} size={30} />
    </View>
  );
}

export function TabBar() {
  const nav = useNav();
  const path = usePathname();
  const insets = useSafeAreaInsets();
  const more = nav.open === 'more' || moreIsCurrent(path, nav.rights, nav.libraries);
  // "Réglages" is in its sheet: the news unread show on it.
  const unread = useNewsUnread();
  const label = (text: string, current: boolean) => (
    <Text numberOfLines={1} style={{ color: current ? colors.text : colors.textDim, fontSize: 11, fontWeight: current ? '700' : '500' }}>{text}</Text>
  );
  const tab = { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: space.sm } as const;
  const menu = (
    <Pressable ref={nav.moreButton} accessibilityRole="button" accessibilityLabel={unread ? `${t('nav.more')}, ${t('news.unread')}` : t('nav.more')} aria-haspopup="menu" aria-expanded={nav.open === 'more'}
      onPress={nav.open === 'more' ? nav.close : nav.openMore} style={({ pressed }: PressState) => ({ ...tab, opacity: pressed ? 0.7 : 1 })}>
      <View>
        <Ionicons name="menu" size={24} color={more ? colors.text : colors.textDim} />
        {unread ? <View pointerEvents="none" style={{ position: 'absolute', top: -2, right: -4 }}><UnreadDot /></View> : null}
      </View>
      {label(t('nav.more'), more)}
    </Pressable>
  );
  return (
    <View role="navigation" aria-label={t('nav.main')}
      style={{ height: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom, flexDirection: 'row', backgroundColor: colors.surface,
        borderTopWidth: 1, borderTopColor: colors.border }}>
      {menu}
      {phoneTabs(nav.rights).map((e) => {
        const current = isCurrent(e, path);
        return (
          <LinkBox key={e.id} href={e.href as Href} label={t(e.label)} current={current} dismissTo={current} style={tab}>
            <Ionicons name={entryIcon(e.icon, current)} size={22} color={current ? colors.text : colors.textDim} />
            {label(t(e.label), current)}
          </LinkBox>
        );
      })}
    </View>
  );
}
