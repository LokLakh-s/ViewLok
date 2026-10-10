// The order of a grid, behind a small button (a music app's ViewOptions): its name and which
// way it goes; its choices in a menu (a popover on a computer, a sheet on a phone), then,
// for an order with a direction, both ways said plainly ("De A à Z", "De Z à A": asked
// 07/10/2026). An icon alone on a narrow phone.

import { Text } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import { Ionicons } from '@expo/vector-icons';
import type { IconName, PressState } from '../kit';
import { Menu, MenuDivider, MenuItem, useMenu } from '../Menu';
import { colors, font, radius, space } from '../theme';

export interface SortChoice<K extends string> {
  key: K;
  label: string;
  icon: IconName;
  /** Under the label: what this order does (and, for the current one, how to turn it around). */
  hint: string;
}

export function SortButton<K extends string>({ title, value, direction, options, buttonLabel, onPick, directions, onDirection, compact = false }: {
  /** The menu's title ("Trier par"). */
  title: string;
  value: K;
  /** The arrow beside the name; null: an order without a direction (random, popularity). */
  direction: 'asc' | 'desc' | null;
  options: readonly SortChoice<K>[];
  /** The button's accessible name ("Trier par : Titre, de A à Z"). */
  buttonLabel: string;
  onPick(key: K): void;
  /** Both ways of the current order, in words; with onDirection, offered under the orders. */
  directions?: { asc: string; desc: string } | null;
  onDirection?(direction: 'asc' | 'desc'): void;
  compact?: boolean;
}) {
  const menu = useMenu();
  const current = options.find((o) => o.key === value) ?? options[0];
  return (
    <>
      <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={buttonLabel} aria-haspopup="menu" aria-expanded={menu.open} onPress={menu.show}
        style={({ hovered, pressed }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38, paddingHorizontal: compact ? 0 : space.md,
          width: compact ? 42 : undefined, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, flexShrink: 1,
          backgroundColor: hovered || pressed ? colors.surfaceHigh : colors.surface,
        })}>
        <Ionicons name="swap-vertical" size={16} color={colors.textDim} />
        {compact || !current ? null : (
          <>
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600', flexShrink: 1 }}>{current.label}</Text>
            {direction ? <Ionicons name={direction === 'asc' ? 'arrow-up' : 'arrow-down'} size={14} color={colors.accent} /> : null}
          </>
        )}
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={title} title={title} onClose={menu.hide}>
        {options.map((o) => (
          <MenuItem key={o.key} icon={o.icon} label={o.label} hint={o.hint} selected={o.key === value}
            onPress={() => { menu.hide(); onPick(o.key); }} />
        ))}
        {directions && direction && onDirection ? (
          <>
            <MenuDivider />
            <Text accessibilityRole="header" style={{ color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase',
              paddingHorizontal: space.md, paddingTop: space.xs }}>{t('search.sort.order')}</Text>
            {(['asc', 'desc'] as const).map((d) => (
              <MenuItem key={d} icon={d === 'asc' ? 'arrow-up' : 'arrow-down'} label={directions[d]} selected={direction === d}
                onPress={() => { menu.hide(); onDirection(d); }} />
            ))}
          </>
        ) : null}
      </Menu>
    </>
  );
}
