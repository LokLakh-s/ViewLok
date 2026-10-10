// The instance's Discord link in the account menu, where JellyCrowd puts it in its header
// (Web/header.js, insertHeaderLinks: Settings/Language, DiscordInviteUrl, only when the admin
// set it, and only while JellyCrowd is shown to the member). Quiet: a thin separator, then the
// entry, opening a new tab. Its support link (SupportLinkUrl) is the menu's own « Soutenir » (ui/nav/parts.tsx,
// lib/accountLinks.ts), shown to every member whatever the catalogue's visibility.

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { useCommunityLinks } from '@/lib/jellycrowd/useAccess';
import type { IconName } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { ExternalLink } from '../ExternalLink';

function Entry({ href, icon, label, onPick }: { href: string; icon: IconName; label: string; onPick(): void }) {
  return (
    <ExternalLink href={href} role="menuitem" label={t('explore.community.newTab', { label })} onPress={onPick}
      style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.sm,
        backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={icon} size={20} color={colors.textDim} />
      <Text style={{ flex: 1, color: colors.text, fontSize: font.body }}>{label}</Text>
      <Ionicons name="open-outline" size={14} color={colors.textDim} />
    </ExternalLink>
  );
}

/** Nothing when the link is not set. `onPick`: the menu closes. */
export function CommunityLinks({ onPick }: { onPick(): void }) {
  const { discord } = useCommunityLinks();
  if (!discord) return null;
  return (
    <>
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.xs }} />
      <Entry href={discord} icon="logo-discord" label={t('explore.community.discord')} onPick={onPick} />
    </>
  );
}
