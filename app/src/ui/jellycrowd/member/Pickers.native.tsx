// A day and a choice among many, in the app (Android): the web's are HTML elements (Pickers.tsx), which React Native
// cannot draw - opening one stopped the app (the request dialog's « Date souhaitée », 08/10/2026). Here: a button
// with the day that opens Android's own date picker, and a button with the choice that opens the app's menu (a
// sheet). Same props as the web's.

import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { isoDay } from '@/lib/jellycrowd/calendar';
import { formatDate } from '@/lib/jellycrowd/format';
import type { IconName, PressState } from '../../kit';
import { Menu, MenuItem, useMenu } from '../../Menu';
import { colors, font, radius, space } from '../../theme';
import { Label } from './FieldLabel';

/** "yyyy-MM-dd" as a local day (the picker's), or null. */
function dayOf(value: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function FieldButton({ icon, text, label, onPress, compact = false }: { icon: IconName; text: string; label: string; onPress(): void; compact?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', maxWidth: '100%',
        paddingVertical: compact ? 6 : 10, paddingHorizontal: compact ? 10 : 12, borderRadius: radius.md,
        borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfaceHigh : colors.bg,
      })}>
      <Ionicons name={icon} size={18} color={colors.textDim} />
      <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: font.body }}>{text}</Text>
    </Pressable>
  );
}

/** A day ("yyyy-MM-dd"), with Android's date picker; a day already set may be taken away (not below a minimum). */
export function DateField({ label, hint, value, onChange, min, compact = false }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  min?: string;
  compact?: boolean;
}) {
  const text = value ? formatDate(value) : t('common.noDate');
  const open = () => DateTimePickerAndroid.open({
    value: dayOf(value) ?? dayOf(min) ?? new Date(),
    mode: 'date',
    minimumDate: dayOf(min) ?? undefined,
    onChange: (event, picked) => { if (event.type === 'set' && picked) onChange(isoDay(picked)); },
  });
  const button = <FieldButton icon="calendar-outline" text={text} label={`${label} : ${text}`} onPress={open} compact={compact} />;
  if (compact) return button;
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {button}
        {value && !min ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.clearDate', { label })} hitSlop={8} onPress={() => onChange('')}
            style={({ pressed }: PressState) => ({ padding: space.xs, borderRadius: radius.sm, opacity: pressed ? 0.6 : 1 })}>
            <Ionicons name="close-circle" size={20} color={colors.textDim} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** "yyyy-MM-ddTHH:mm" as a local time, or null. */
function timeOf(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A day and a time ("yyyy-MM-ddTHH:mm", this device's time): Android's date picker, then its time picker; a value set may be cleared. */
export function DateTimeField({ label, hint, value, onChange, min, bare = false }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  min?: string;
  /** Without its label and hint (the form draws its own): the field and its clearing only. */
  bare?: boolean;
}) {
  const current = timeOf(value);
  const text = current ? current.toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t('common.noDate');
  const open = () => DateTimePickerAndroid.open({
    value: current ?? timeOf(min ?? '') ?? new Date(),
    mode: 'date',
    minimumDate: timeOf(min ?? '') ?? undefined,
    onChange: (event, day) => {
      if (event.type !== 'set' || !day) return;
      DateTimePickerAndroid.open({
        value: current ?? day,
        mode: 'time',
        is24Hour: true,
        onChange: (e, time) => {
          if (e.type !== 'set' || !time) return;
          onChange(`${isoDay(day)}T${pad(time.getHours())}:${pad(time.getMinutes())}`);
        },
      });
    },
  });
  const field = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <FieldButton icon="calendar-outline" text={text} label={`${label} : ${text}`} onPress={open} />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.clearDate', { label })} hitSlop={8} onPress={() => onChange('')}
          style={({ pressed }: PressState) => ({ padding: space.xs, borderRadius: radius.sm, opacity: pressed ? 0.6 : 1 })}>
          <Ionicons name="close-circle" size={20} color={colors.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
  if (bare) return field;
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      {field}
    </View>
  );
}

/** A choice among many: its button opens the app's menu (a sheet on a phone), the current one checked. */
export function SelectField({ label, hint, value, onChange, options }: {
  label: string;
  hint?: string | null;
  value: string;
  onChange(v: string): void;
  options: { value: string; label: string }[];
}) {
  const menu = useMenu();
  const current = options.find((o) => o.value === value)?.label ?? '-';
  return (
    <View style={{ gap: space.sm }}>
      <Label hint={hint}>{label}</Label>
      <View ref={menu.trigger} collapsable={false} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
        <FieldButton icon="chevron-down" text={current} label={`${label} : ${current}`} onPress={menu.show} />
      </View>
      <Menu open={menu.open} anchor={menu.anchor} label={label} title={label} onClose={menu.hide}>
        {options.map((o) => (
          <MenuItem key={o.value} icon={o.value === value ? 'radio-button-on' : 'radio-button-off'} label={o.label} selected={o.value === value}
            onPress={() => { menu.hide(); onChange(o.value); }} />
        ))}
      </Menu>
    </View>
  );
}
