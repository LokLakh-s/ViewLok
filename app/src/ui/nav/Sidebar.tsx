// The navigation on a wide screen (a music app's sidebar, ui/Sidebar.tsx there): the ViewLok
// wordmark (home, always in sight), the main entries, the member's video libraries, a separator, the
// member's JellyCrowd pages and "Administration", then the admin's own links
// (./DrawerLinks.tsx); at the bottom, the quota, the account (its menu: ./AccountMenu.tsx)
// with the announcement and the bell. Pressing the current entry goes back to its first page;
// a short window scrolls the entries, the top and the bottom stay. Its right edge is dragged (or moved
// with the arrow keys) to change its width, kept on this device. Its libraries fold under their
// heading, kept on this device too.

import { useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { TV_LAYOUT } from '@/lib/auth/onTv';
import { usePathname, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { myMediaHref } from '@/lib/jellycrowd/routes';
import { adminEntries, isCurrent, mainEntries, personalEntries, readLibrariesFolded, secondaryEntries, settingsEntries, SIDEBAR_MAX, SIDEBAR_MIN, writeLibrariesFolded } from '@/lib/nav';
import { useNewsUnread } from '@/lib/news';
import { shownPad, usePadStatuses } from '@/lib/padStatus';
import { persistentStore } from '@/lib/storage';
import { WEB_TV } from '@/lib/tvMode';
import { Wordmark } from '../Brand';
import { MemberButtons } from '../jellycrowd/member/MemberBar';
import { CompactQuota, quotaLinkLabel } from '../jellycrowd/member/QuotaViews';
import type { IconName, PressState } from '../kit';
import { setSidebarWidth, useSidebarWidth } from '../layout';
import { LinkBox } from '../LinkBox';
import { PadBadge } from '../PadBadge';
import { colors, font, radius, space } from '../theme';
import { SidebarDrawerLinks } from './DrawerLinks';
import { useNav } from './NavState';
import { Avatar, entryIcon, GroupLabel, useAccountLabel } from './parts';
import { UnreadDot } from '../NewsScreen';
import { toLayout } from '@/lib/uiScale';

function Entry({ href, label, icon, current, dot = false }: { href: string; label: string; icon: IconName; current: boolean; dot?: boolean }) {
  return (
    // Pressing the current entry goes back to its first page (the screens opened from it close).
    <LinkBox href={href as Href} label={dot ? `${label}, ${t('news.unread')}` : label} current={current} dismissTo={current}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: radius.md,
        backgroundColor: current ? colors.surfaceHigh : 'transparent' }}
      hoverStyle={current ? null : { backgroundColor: colors.surface }}>
      <Ionicons name={icon} size={20} color={current ? colors.text : colors.textDim} />
      <Text numberOfLines={1} style={{ flex: 1, color: current ? colors.text : colors.textDim, fontSize: font.body, fontWeight: current ? '700' : '500' }}>{label}</Text>
      {/* What's new unread ("Réglages" › Nouveautés), as a music app's sidebar. */}
      {dot ? <UnreadDot /> : null}
    </LinkBox>
  );
}

/** The sidebar's right edge: dragged, or focused and moved with the arrows (Home, End: the limits). */
function ResizeHandle({ width }: { width: number }) {
  const start = useRef({ x: 0, w: width });
  const [lit, setLit] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = (on: boolean) => {
    setDragging(on);
    // While dragging, the page neither selects text nor changes its cursor.
    if (Platform.OS === 'web') {
      document.body.style.userSelect = on ? 'none' : '';
      document.body.style.cursor = on ? 'col-resize' : '';
    }
  };
  const onKeyDown = (e: { key: string; shiftKey: boolean; preventDefault(): void }) => {
    const step = e.shiftKey ? 48 : 16;
    const next = e.key === 'ArrowLeft' ? width - step : e.key === 'ArrowRight' ? width + step
      : e.key === 'Home' ? SIDEBAR_MIN : e.key === 'End' ? SIDEBAR_MAX : null;
    if (next === null) return;
    e.preventDefault();
    setSidebarWidth(next);
  };
  return (
    <View role="separator" aria-orientation="vertical" aria-label={t('nav.sidebarWidth')}
      aria-valuenow={width} aria-valuemin={SIDEBAR_MIN} aria-valuemax={SIDEBAR_MAX}
      {...({ tabIndex: 0, onKeyDown, onMouseEnter: () => setLit(true), onMouseLeave: () => setLit(false) } as object)}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      // The pointer is on screen; the width, in the page's units (lib/uiScale.ts).
      onResponderGrant={(e) => { start.current = { x: toLayout(e.nativeEvent.pageX), w: width }; drag(true); }}
      onResponderMove={(e) => setSidebarWidth(start.current.w + toLayout(e.nativeEvent.pageX) - start.current.x, false)}
      onResponderRelease={(e) => { setSidebarWidth(start.current.w + toLayout(e.nativeEvent.pageX) - start.current.x); drag(false); }}
      onResponderTerminate={() => { setSidebarWidth(width); drag(false); }}
      style={{ position: 'absolute', top: 0, bottom: 0, right: -5, width: 10, zIndex: 3, cursor: 'col-resize' } as object}>
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 4, width: 2, backgroundColor: lit || dragging ? colors.accent : 'transparent' }} />
    </View>
  );
}

/** The account's row: the avatar (its ring: the quota) and the name; it opens the account's menu. */
function AccountRow() {
  const nav = useNav();
  const label = useAccountLabel();
  const open = nav.open === 'account';
  return (
    // The column's bottom on a TV, with the announcement and the bell: ⬇ stays (ui/Pressable.tsx).
    <Pressable ref={nav.accountButton} accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" aria-expanded={open} holdFocus="down"
      onPress={open ? nav.close : nav.openAccount}
      style={({ hovered }: PressState) => ({
        flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs + 2, paddingHorizontal: space.xs + 2,
        borderRadius: radius.md, backgroundColor: hovered || open ? colors.surfaceHigh : 'transparent',
      })}>
      <Avatar size={32} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '600' }}>{nav.name}</Text>
    </Pressable>
  );
}

/** "Bibliothèques", which folds them away or shows them again. */
function LibrariesHeading({ folded, onToggle }: { folded: boolean; onToggle(): void }) {
  return (
    <Pressable role="button" aria-label={t('nav.libraries')} aria-expanded={!folded} onPress={onToggle}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radius.sm,
        backgroundColor: hovered ? colors.surface : 'transparent' })}>
      <View style={{ flex: 1 }}><GroupLabel>{t('nav.libraries')}</GroupLabel></View>
      <Ionicons name={folded ? 'chevron-forward' : 'chevron-down'} size={14} color={colors.textDim} style={{ paddingTop: space.md - 2, paddingRight: space.md }} />
    </Pressable>
  );
}

/** The TV mode on a Steam Deck: the controller in hand, its number and battery (nothing: no row). */
function PadRow() {
  const pad = shownPad(usePadStatuses());
  if (!pad) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs + 2, paddingHorizontal: space.md }}>
      <Ionicons name="game-controller-outline" size={20} color={colors.textDim} />
      <PadBadge pad={pad} size={22} />
    </View>
  );
}

export function Sidebar() {
  const width = useSidebarWidth();
  const path = usePathname();
  const nav = useNav();
  const { rights, libraries, quota } = nav;
  const secondary = [...secondaryEntries(rights), ...settingsEntries(), ...adminEntries(rights)];
  const unread = useNewsUnread();
  const [folded, setFolded] = useState(() => readLibrariesFolded(persistentStore));
  const [scrolled, setScrolled] = useState(false);
  const fold = () => setFolded((f) => {
    writeLibrariesFolded(persistentStore, !f);
    return !f;
  });
  // The wordmark fills the sidebar's width, within reason: 6.1 font sizes wide (mark, gap, name).
  const brand = Math.max(20, Math.min(28, Math.floor((width - space.md * 2 - space.sm * 2) / 6.1)));
  const logo = (
    // The column's top on a TV: ⬆ stays (ui/Pressable.tsx).
    <LinkBox href="/" label={t('nav.homeLink')} holdFocus="up"
      style={{ alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingTop: space.sm, paddingBottom: space.sm, borderRadius: radius.md }}>
      <Wordmark size={brand} />
    </LinkBox>
  );
  return (
    // testID: the TV mode starts on the page's content, not here (ui/TvRemote.tsx).
    <View testID="sidebar" style={{ width, backgroundColor: colors.bg, borderRightWidth: 1, borderRightColor: colors.border, zIndex: 2,
      boxShadow: '4px 0 18px rgba(0,0,0,0.28)' } as object}>
      {/* The wordmark stays at the top (asked 22/10/2026); a hairline under it once the entries scroll beneath. On a TV it
          heads the entries instead (24/11/2026): fixed above them, the remote skipped Accueil, Recherche and Découvrir
          between it and the list (the TV bench, run 44974808921). */}
      {TV_LAYOUT ? null : (
        <View style={{ paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm, borderBottomWidth: 1,
          borderBottomColor: scrolled ? colors.border : 'transparent' }}>
          {logo}
        </View>
      )}
      {/* A short window: the entries scroll, the wordmark and the account stay. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.md, paddingTop: TV_LAYOUT ? space.md : space.xs, gap: 2 }} scrollEventThrottle={32}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 0)}>
        {TV_LAYOUT ? <View style={{ paddingBottom: space.sm }}>{logo}</View> : null}
        <View role="navigation" aria-label={t('nav.main')} style={{ gap: 2 }}>
          {[...mainEntries(rights), ...personalEntries(rights)].map((e) => (
            <Entry key={e.id} href={e.href} label={t(e.label)} icon={entryIcon(e.icon, isCurrent(e, path))} current={isCurrent(e, path)} />
          ))}
          {libraries.length > 0 && <LibrariesHeading folded={folded} onToggle={fold} />}
          {folded ? null : libraries.map((l) => (
            <Entry key={l.id} href={l.href} label={l.name} icon={entryIcon(l.icon, path === l.href)} current={path === l.href} />
          ))}
          {secondary.length > 0 && <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.md, marginHorizontal: space.sm }} />}
          {secondary.map((e) => (
            <Entry key={e.id} href={e.href} label={t(e.label)} icon={entryIcon(e.icon, isCurrent(e, path))} current={isCurrent(e, path)}
              dot={e.id === 'settings' && unread} />
          ))}
          <SidebarDrawerLinks />
        </View>
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: colors.border, padding: space.sm, gap: space.xs }}>
        {WEB_TV ? <PadRow /> : null}
        {rights.visible && quota ? (
          <LinkBox href={myMediaHref} label={quotaLinkLabel(quota)}
            style={{ gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md }}
            hoverStyle={{ backgroundColor: colors.surface }}>
            <CompactQuota quota={quota} size="sidebar" />
          </LinkBox>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <AccountRow />
          <MemberButtons size={36} />
        </View>
      </View>
      {/* Not on a TV: a remote has nothing to drag, and the edge took ⬅ on the way to the column (the TV bench). */}
      {TV_LAYOUT ? null : <ResizeHandle width={width} />}
    </View>
  );
}
