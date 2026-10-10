// The pieces of "Lecture sur cet appareil" (DevicePlaybackScreen.tsx), a brick's section of it included: a block, a setting
// and its menu, what to do with a passage.

import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import type { SegmentAction } from '@/lib/playback/devicePrefs';
import { SelectMenu } from '../admin/controls';
import { colors, font, radius, space } from '../theme';

const ACTIONS: SegmentAction[] = ['AskToSkip', 'Skip', 'None'];

/** What to do with a passage, as a menu's choices. */
export const actionOptions = () => ACTIONS.map((a) => ({ value: a, label: t(`prefs.device.actions.${a}`) }));

export function Block({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={title}
      style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{title}</Text>
      {intro ? <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{intro}</Text> : null}
      {children}
    </View>
  );
}

/** A setting as a row: its name (and a line under it) on the left, its menu on the right; stacked on a phone. */
export function Choose<T extends string | number>({ label, hint, value, options, onChange }: {
  label: string; hint?: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space.md, rowGap: space.xs,
      paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{label}</Text>
        {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{hint}</Text> : null}
      </View>
      <View style={{ maxWidth: '100%' }}>
        <SelectMenu label={label} value={String(value)} minWidth={230} placeholder={t('settings.choices.choose')}
          options={options.map((o) => ({ value: String(o.value), label: o.label }))}
          onChange={(v) => onChange(options.find((o) => String(o.value) === v)!.value)} />
      </View>
    </View>
  );
}
