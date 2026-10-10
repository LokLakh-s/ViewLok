// Recherche's filters at a glance (both modes): the "Filtres" button (how many are on), and a
// removable chip per active filter, as JellyCrowd's catalogue shows them (Web/catalog.js,
// renderActiveFilters): in the catalogue, the person, the platform, then the panel's. Beside
// them (asked 15/10/2026): the padlock that keeps the filters and the sort (lib/search/keptFilters.ts),
// and, over the library's titles, "J'aime".

import type { ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { IconName, PressState } from '../../kit';
import { colors, font, pill, radius, space } from '../../theme';

/** `compact`: the icon and the count only (a narrow phone). */
export function FiltersButton({ count, onPress, compact = false }: { count: number; onPress(): void; compact?: boolean }) {
  const on = count > 0;
  return (
    <Pressable accessibilityRole="button" aria-haspopup="dialog" onPress={onPress}
      accessibilityLabel={on ? t('explore.filters.buttonCount', { count }) : t('explore.filters.button')}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38,
        paddingLeft: compact ? space.sm + 2 : space.md, paddingRight: on ? space.xs + 2 : compact ? space.sm + 2 : space.md,
        borderRadius: pill(999), borderWidth: 1, borderColor: on ? colors.accent : colors.border,
        backgroundColor: hovered || pressed ? colors.surfaceHigh : colors.surface,
      })}>
      <Ionicons name="options-outline" size={16} color={on ? colors.accent : colors.text} />
      {compact ? null : <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('explore.filters.button')}</Text>}
      {on && (
        <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: '800' }}>{count}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** A pill that is on or off (the padlock, "J'aime"): its icons, its words, and its name for a screen reader. */
function TogglePill({ on, onPress, icon, iconOn, text, label, hint, compact }: {
  on: boolean;
  onPress(): void;
  icon: IconName;
  iconOn: IconName;
  text: string;
  label: string;
  /** Said on hovering (a computer) and to a screen reader. */
  hint?: string;
  compact: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" aria-pressed={on} accessibilityLabel={label} accessibilityHint={hint} onPress={onPress}
      {...(Platform.OS === 'web' && hint ? ({ title: hint } as object) : null)}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38,
        paddingHorizontal: compact ? space.sm + 2 : space.md,
        borderRadius: pill(999), borderWidth: 1, borderColor: on ? colors.accent : colors.border,
        backgroundColor: on ? `${colors.accent}26` : hovered || pressed ? colors.surfaceHigh : colors.surface,
      })}>
      <Ionicons name={on ? iconOn : icon} size={16} color={on ? colors.accent : colors.text} />
      {compact ? null : <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{text}</Text>}
    </Pressable>
  );
}

/** "Garder": the page's filters and sort kept until it is pressed again. */
export function KeepButton({ on, onPress, compact = false }: { on: boolean; onPress(): void; compact?: boolean }) {
  return (
    <TogglePill on={on} onPress={onPress} icon="lock-open-outline" iconOn="lock-closed" compact={compact}
      text={t(on ? 'search.keep.on' : 'search.keep.off')} label={t(on ? 'search.keep.onLabel' : 'search.keep.offLabel')} hint={t('search.keep.hint')} />
  );
}

/** "J'aime": only the titles the member liked. */
export function LikedButton({ on, onPress, compact = false }: { on: boolean; onPress(): void; compact?: boolean }) {
  return (
    <TogglePill on={on} onPress={onPress} icon="heart-outline" iconOn="heart" compact={compact}
      text={t('search.library.liked')} label={t('search.library.likedLabel')} />
  );
}

export interface ActiveChip {
  key: string;
  label: string;
  /** Before the label (the platform's logo, a person's icon). */
  leading?: ReactNode;
  /** The button's accessible name, when "Retirer le filtre « … »" does not fit (the words of a search). */
  a11y?: string;
  onRemove(): void;
}

export function Chip({ chip }: { chip: ActiveChip }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={chip.a11y ?? t('explore.filters.remove', { label: chip.label })} onPress={chip.onRemove}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingLeft: chip.leading ? 5 : space.md, paddingRight: space.sm,
        borderRadius: pill(999), borderWidth: 1, borderColor: `${colors.accent}88`,
        backgroundColor: hovered || pressed ? `${colors.accent}33` : `${colors.accent}1a`,
      })}>
      {chip.leading}
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600', maxWidth: 220 }}>{chip.label}</Text>
      <Ionicons name="close" size={15} color={colors.textDim} />
    </Pressable>
  );
}

/** The active filters, removable one by one, and "Tout effacer" as soon as there is one (JellyCrowd's Reset, A-53). */
export function ActiveFilters({ chips, onClearAll }: { chips: ActiveChip[]; onClearAll(): void }) {
  if (!chips.length) return null;
  return (
    <View role="group" aria-label={t('explore.filters.active')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
      {chips.map((c) => <Chip key={c.key} chip={c} />)}
      <Pressable accessibilityRole="button" onPress={onClearAll}
        style={({ hovered }: PressState) => ({ paddingVertical: 5, paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700', textDecorationLine: 'underline' }}>{t('explore.filters.clearAll')}</Text>
      </Pressable>
    </View>
  );
}
