// The admin's own links (JellyCrowd's "Apparence" tab: lib/jellycrowd/branding.ts), after
// the member's entries: in the sidebar, and in the phone's "Plus" sheet. Real <a href>
// links that leave ViewLok, in a new tab when the admin asked for one (rel="noopener
// noreferrer"), in this one otherwise, as in jellyfin-web's drawer.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { NavExternalLink } from '@/lib/jellycrowd/branding';
import { useDrawerLinks } from '@/lib/jellycrowd/useDrawerLinks';
import { NEW_TAB } from '../jellycrowd/ExternalLink';
import { MenuDivider } from '../Menu';
import { colors, font, radius, space } from '../theme';

/** The accessible name: the link's, and that it opens a new tab. */
const linkLabel = (l: NavExternalLink) => (l.newTab ? t('explore.community.newTab', { label: l.name }) : l.name);

/** react-native-web renders a Pressable with `href` as <a>, and `hrefAttrs` as its target and rel. */
const anchor = (l: NavExternalLink) => ({ href: l.href, ...(l.newTab ? { hrefAttrs: NEW_TAB } : {}) }) as object;

function SidebarLink({ link }: { link: NavExternalLink }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable accessibilityRole="link" aria-label={linkLabel(link)} {...anchor(link)}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: radius.md,
        backgroundColor: hovered ? colors.surface : 'transparent' }}>
      <Ionicons name={link.icon} size={20} color={colors.textDim} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.textDim, fontSize: font.body, fontWeight: '500' }}>{link.name}</Text>
      {link.newTab && <Ionicons name="open-outline" size={14} color={colors.textDim} />}
    </Pressable>
  );
}

/** In the sidebar, after "Administration": a separator, then the links (nothing without any). */
export function SidebarDrawerLinks() {
  const links = useDrawerLinks();
  if (!links.length) return null;
  return (
    <View role="group" aria-label={t('parity.drawer.label')} style={{ gap: 2 }}>
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.md, marginHorizontal: space.sm }} />
      {links.map((l) => <SidebarLink key={`${l.name}|${l.href}`} link={l} />)}
    </View>
  );
}

function MenuExternalLink({ link, onPick }: { link: NavExternalLink; onPick(): void }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable role="menuitem" aria-label={linkLabel(link)} {...anchor(link)} onPress={onPick}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.sm,
        backgroundColor: hovered ? colors.surfaceHigh : 'transparent' }}>
      <Ionicons name={link.icon} size={20} color={colors.text} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '500' }}>{link.name}</Text>
      {link.newTab && <Ionicons name="open-outline" size={14} color={colors.textDim} />}
    </Pressable>
  );
}

/** In the "Plus" sheet, after the member's pages: a divider, then the links (nothing without any). `onPick`: the sheet closes. */
export function MenuDrawerLinks({ onPick }: { onPick(): void }) {
  const links = useDrawerLinks();
  if (!links.length) return null;
  return (
    <>
      <MenuDivider />
      {links.map((l) => <MenuExternalLink key={`${l.name}|${l.href}`} link={l} onPick={onPick} />)}
    </>
  );
}
