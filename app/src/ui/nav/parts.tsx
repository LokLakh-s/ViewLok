// What the sidebar, the phone's header, its tab bar and its sheets share: an entry's icon
// (filled when current), the avatar (the member's photo, 21/10/2026) with its quota ring, a menu entry that is a link,
// the small label over a group, and the account's actions (changing the photo among them).

import { forwardRef, type ReactNode } from 'react';
import { Image, Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { usePathname, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { myChildrenHref, myMediaHref } from '@/lib/jellycrowd/routes';
import { useAdminAccountLinks } from '@/lib/jellycrowd/useAccess';
import { brickAccountLinks, brickSignIn } from '@/bricks/installed';
import { donateLink, feedbackHref } from '@/lib/accountLinks';
import { APP_VERSION } from '@/lib/config';
import { isNative } from '@/lib/platform';
import { accountActions, accountHrefs, type NavIcon } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { useKidsProfile } from '@/lib/useKidsProfile';
import { CommunityLinks } from '../jellycrowd/member/CommunityLinks';
import { ExternalLink } from '../jellycrowd/ExternalLink';
import { MenuQuota, QuotaRing } from '../jellycrowd/member/QuotaViews';
import type { IconName, PressState } from '../kit';
import { LinkBox } from '../LinkBox';
import { MenuDivider, MenuItem } from '../Menu';
import { colors, font, pill, radius, space } from '../theme';
import { useNav } from './NavState';
import { UnreadDot } from '../NewsScreen';
import { canPickPhoto, ProfilePhoto } from '../photo/ProfilePhoto';

/** The entry's icon: filled when it is the page shown, outlined otherwise (a music app's sidebar and tabs). */
export const entryIcon = (icon: NavIcon, current: boolean) => (current || icon.startsWith('logo-') ? icon : `${icon}-outline`) as IconName;

/** The member's profile photo (without one, what lib/photo.ts gives), inside the quota's ring when there is one. */
export function Avatar({ size = 32 }: { size?: number }) {
  const { ring } = useNav();
  return (
    <QuotaRing ring={ring} size={size}>
      <ProfilePhoto size={size} />
    </QuotaRing>
  );
}

/** The account button's name: whose account, and the quota when the ring shows it. */
export function useAccountLabel(): string {
  const { name, ring } = useNav();
  return ring ? `${t('nav.account', { name })}, ${ring.label}` : t('nav.account', { name });
}

/** The avatar alone as the account's button (the phone's header). */
export const AvatarButton = forwardRef<View, { size?: number }>(function AvatarButton({ size = 32 }, ref) {
  const nav = useNav();
  const label = useAccountLabel();
  const open = nav.open === 'account';
  return (
    <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" aria-expanded={open}
      onPress={open ? nav.close : nav.openAccount} hitSlop={4}
      style={({ hovered }: PressState) => ({ padding: 4, borderRadius: pill(999), backgroundColor: hovered || open ? colors.surfaceHigh : 'transparent' })}>
      <Avatar size={size} />
    </Pressable>
  );
});

/** The small capitals over a group of entries ("Bibliothèques"). */
export function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={{ color: colors.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase',
      paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.xs }}>
      {children}
    </Text>
  );
}

/**
 * An entry of a menu or a sheet that leads to a page: a real link (its address under the
 * mouse, a new tab on a middle click), in a menu's look; the current page marked.
 */
export function MenuLink({ href, icon, label, current = false, dot = false, onPick }: { href: string; icon: IconName; label: string; current?: boolean; dot?: boolean; onPick(): void }) {
  const color = current ? colors.accent : colors.text;
  return (
    <LinkBox href={href as Href} role="menuitem" label={label} current={current} dismissTo={current} onPress={onPick}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.sm,
        backgroundColor: current ? colors.surfaceHigh : 'transparent' }}
      hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
      <Ionicons name={icon} size={20} color={color} />
      <Text numberOfLines={1} style={{ flex: 1, color, fontSize: font.body, fontWeight: current ? '700' : '500' }}>{label}</Text>
      {dot ? <UnreadDot /> : null}
    </LinkBox>
  );
}

/** « Soutenir » (lib/accountLinks.ts): out of ViewLok (a new tab, the browser on a phone), with a brick's mark or a heart. */
function DonateLink({ onPick }: { onPick(): void }) {
  const link = donateLink(useAdminAccountLinks(), brickAccountLinks());
  if (!link) return null;
  const label = t(link.label);
  return (
    <ExternalLink href={link.url} role="menuitem" label={t('explore.community.newTab', { label })} onPress={onPick}
      style={({ hovered, pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md,
        borderRadius: radius.sm, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
      {link.mark
        ? <Image source={link.mark} style={{ width: 20, height: 20 }} accessibilityIgnoresInvertColors />
        : <Ionicons name="heart-outline" size={20} color={colors.text} />}
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '500' }}>{label}</Text>
      <Ionicons name="open-outline" size={14} color={colors.textDim} />
    </ExternalLink>
  );
}

/** « Donner mon avis » (lib/accountLinks.ts): out of ViewLok; a brick's form is told this screen and the app's version. */
function FeedbackLink({ onPick }: { onPick(): void }) {
  const label = t('member.nav.feedback');
  const path = usePathname();
  const admin = useAdminAccountLinks();
  const desktop = typeof window !== 'undefined' && 'lokviewDesktop' in window;
  const platform = desktop ? 'desktop' : isNative ? Platform.OS : 'web';
  const href = feedbackHref(admin, brickAccountLinks(), { version: APP_VERSION, platform, screen: path });
  if (!href) return null;
  return (
    <ExternalLink href={href} role="menuitem" label={t('explore.community.newTab', { label })} onPress={onPick}
      style={({ hovered, pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md,
        borderRadius: radius.sm, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.text} />
      <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '500' }}>{label}</Text>
      <Ionicons name="open-outline" size={14} color={colors.textDim} />
    </ExternalLink>
  );
}

/**
 * The account's actions, in a menu: "Donner mon avis" and "Soutenir" (when set), the guide, a report, the instance's links, then both
 * ways to sign out (each under the rule the top bar had). "Réglages" and the apps are in
 * the sidebar and "Plus" since 18/10/2026, as a music app's.
 */
export function AccountActions({ onPick, onChangePhoto }: { onPick(): void; onChangePhoto?(): void }) {
  const nav = useNav();
  const { signOut, signOutEverywhere } = useSession();
  const actions = accountActions(nav.rights, brickSignIn() !== null);
  const profile = useKidsProfile();
  const children = profile?.Children ?? [];
  const backTo = profile?.ReturnTo ?? null;
  return (
    <>
      {/* The profile photo (21/10/2026): changed from here too, where the browser can pick one. */}
      {onChangePhoto && canPickPhoto ? (
        <>
          <MenuItem icon="camera-outline" label={t('prefs.photo.change')} onPress={() => { onPick(); onChangePhoto(); }} />
          <MenuDivider />
        </>
      ) : null}
      {backTo ? (
        <MenuItem icon="arrow-undo-outline" label={t('kids.menu.returnTo', { name: backTo.Name })}
          onPress={() => { onPick(); nav.setProfileFlow({ kind: 'return', parent: backTo }); }} />
      ) : null}
      {children.map((c) => (
        <MenuItem key={c.UserId} icon="person-outline" label={t('kids.menu.switchTo', { name: c.Name })}
          onPress={() => { onPick(); nav.setProfileFlow({ kind: 'switch', child: c, hasPin: profile?.HasPin === true }); }} />
      ))}
      {children.length ? <MenuLink href={String(myChildrenHref)} icon="people-outline" label={t('kids.page.navLabel')} onPick={onPick} /> : null}
      {backTo || children.length ? <MenuDivider /> : null}
      {actions.includes('feedback') && (nav.rights.feedback
        ? <MenuItem icon="chatbubble-ellipses-outline" label={t('member.nav.feedback')} onPress={() => { onPick(); nav.setReporting(true); }} />
        : <FeedbackLink onPick={onPick} />)}
      {actions.includes('donate') && <DonateLink onPick={onPick} />}
      {actions.includes('guide') && <MenuLink href={accountHrefs.guide} icon="help-circle-outline" label={t('member.nav.guide')} onPick={onPick} />}
      {actions.includes('report') && (
        <MenuItem icon="warning-outline" label={t('member.nav.report')} onPress={() => { onPick(); nav.setReporting(true); }} />
      )}
      {actions.includes('community') && <CommunityLinks onPick={onPick} />}
      {actions[0] !== 'signOut' && <MenuDivider />}
      <MenuItem icon="log-out-outline" label={t('auth.signOut')} onPress={() => { onPick(); void signOut(); }} />
      {actions.includes('signOutEverywhere') && (
        <MenuItem icon="power-outline" label={t('auth.signOutEverywhere')} hint={t('auth.signOutEverywhereHint')}
          onPress={() => { onPick(); void signOutEverywhere(); }} />
      )}
    </>
  );
}

/** The quota's block in a menu (the phone's): bar and figures, the way to "Mes médias". */
export function MenuQuotaBlock({ onPick }: { onPick(): void }) {
  const nav = useNav();
  const router = useRouter();
  if (!nav.rights.visible || !nav.quota) return null;
  return <MenuQuota quota={nav.quota} onPress={() => { onPick(); router.push(myMediaHref); }} />;
}
