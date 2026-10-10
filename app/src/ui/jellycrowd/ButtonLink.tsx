// A link that looks like a button (kit's Button): "Regarder", "Mes demandes". A real
// <a href> on the web, so it opens in a new tab too.

import { Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { IconName } from '../kit';
import { LinkBox } from '../LinkBox';
import { colors, font, radius, space } from '../theme';

export function ButtonLink({ href, title, icon, kind = 'primary', label, compact = false }: {
  href: Href;
  title: string;
  icon?: IconName;
  kind?: 'primary' | 'secondary';
  /** Accessible name when it says more than the title. */
  label?: string;
  compact?: boolean;
}) {
  const primary = kind === 'primary';
  const fg = primary ? colors.accentText : colors.text;
  return (
    <LinkBox href={href} label={label}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, alignSelf: 'flex-start',
        backgroundColor: primary ? colors.accent : colors.surfaceHigh, borderRadius: radius.md,
        paddingVertical: compact ? space.sm : space.md, paddingHorizontal: compact ? space.lg : space.xl }}
      hoverStyle={{ backgroundColor: primary ? colors.accent : colors.border, opacity: primary ? 0.9 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {icon && <Ionicons name={icon} size={20} color={fg} />}
        <Text style={{ color: fg, fontSize: font.body, fontWeight: '700' }}>{title}</Text>
      </View>
    </LinkBox>
  );
}
