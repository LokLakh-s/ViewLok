// The inputs of the settings screens: a field frame (label, hint, error), text and number
// inputs, a masked secret, a colour, an image (with upload), the drawer links' editor.
// Every input is named by its visible label; an error is announced with the field.

import { useState, type ReactNode } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import type { LinkDraft, SecretDraft } from '@/lib/jellycrowd/admin/settings/form';
import { colors, font, radius, space } from '../../theme';
import { Checkbox, SmallButton } from '../controls';

const webOnly = (style: object) => (Platform.OS === 'web' ? style : null);

export interface FieldError {
  error: Key;
  params?: Record<string, number>;
}

/** A field's label, its control, then its hint and its error. */
export function FieldFrame({ label, hint, error, children, labelHidden = false, compact = false }: {
  label: string;
  hint?: string;
  error?: FieldError | null;
  children: ReactNode;
  /** The control shows its label itself (a checkbox). */
  labelHidden?: boolean;
  /** A small label, for the dense rows of the members' and groups' cards. */
  compact?: boolean;
}) {
  return (
    <View style={{ gap: space.xs, maxWidth: 720 }}>
      {!labelHidden && (
        <Text style={compact ? { color: colors.textDim, fontSize: font.small, fontWeight: '600' } : { color: colors.text, fontSize: font.body, fontWeight: '600' }}>{label}</Text>
      )}
      {children}
      {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19 }}>{hint}</Text> : null}
      {error ? (
        <Text role="alert" style={{ color: colors.danger, fontSize: font.small, lineHeight: 19 }}>
          {t(error.error, error.params)}
        </Text>
      ) : null}
    </View>
  );
}

export function Input({ label, value, onChangeText, placeholder, invalid = false, secure = false, multiline = false, mono = false, numeric = false, width, autoFocus, compact = false }: {
  label: string;
  value: string;
  onChangeText(text: string): void;
  placeholder?: string;
  invalid?: boolean;
  secure?: boolean;
  multiline?: boolean;
  mono?: boolean;
  numeric?: boolean;
  width?: number;
  autoFocus?: boolean;
  /** Lower, for a table's row. */
  compact?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput value={value} onChangeText={onChangeText} accessibilityLabel={label} placeholder={placeholder} placeholderTextColor={colors.textDim}
      aria-invalid={invalid || undefined} secureTextEntry={secure} multiline={multiline} numberOfLines={multiline ? 6 : 1} autoFocus={autoFocus}
      autoCapitalize="none" autoCorrect={false} spellCheck={false} keyboardType={numeric ? 'decimal-pad' : 'default'}
      {...(secure ? { autoComplete: 'new-password' as const } : {})}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={[{
        color: colors.text, fontSize: font.body, backgroundColor: colors.surface, borderWidth: 1, borderRadius: radius.sm,
        borderColor: invalid ? colors.danger : focused ? colors.accent : colors.border, paddingVertical: compact ? 4 : space.sm,
        paddingHorizontal: compact ? space.sm : space.md, minHeight: multiline ? 140 : compact ? 32 : 40, textAlignVertical: multiline ? 'top' : 'center', width: width ?? '100%', maxWidth: '100%',
        fontFamily: mono ? 'monospace' : undefined,
      }, webOnly({ outlineStyle: 'none' })]} />
  );
}

/** A box alone (selecting a row): its name is said, not shown. */
export function SelectBox({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <Pressable role="checkbox" aria-checked={checked} accessibilityLabel={label} onPress={() => onChange(!checked)} hitSlop={8}
      style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
        borderColor: checked ? colors.accent : colors.textDim, backgroundColor: checked ? colors.accent : 'transparent' }}>
      {checked && <Ionicons name="checkmark" size={14} color={colors.accentText} />}
    </Pressable>
  );
}

/** A box to tick, with its hint under it. */
export function CheckField({ label, hint, checked, onChange, warning }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void; warning?: string | null }) {
  return (
    <View style={{ gap: 2, maxWidth: 720 }}>
      <Checkbox label={label} checked={checked} onChange={onChange} />
      {hint ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 19, marginLeft: 28 }}>{hint}</Text> : null}
      {warning ? <Text role="alert" style={{ color: colors.gold, fontSize: font.small, lineHeight: 19, marginLeft: 28 }}>{warning}</Text> : null}
    </View>
  );
}

/**
 * A secret: never shown. "Défini, masqué" or "Non défini", then "Remplacer" (a new value,
 * typed masked) or "Effacer". Kept as it is unless one of them is used.
 */
export function SecretInput({ label, isSet, value, onChange, multiline = false, placeholder }: {
  label: string;
  isSet: boolean;
  value: SecretDraft;
  onChange(value: SecretDraft): void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const replacing = value.mode === 'replace';
  return (
    <View role="group" aria-label={label} style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.xs + 2, paddingHorizontal: space.md,
          borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceHigh }}>
          <Ionicons name={isSet ? 'lock-closed' : 'lock-open-outline'} size={14} color={isSet ? colors.accent : colors.textDim} />
          <Text style={{ color: isSet ? colors.text : colors.textDim, fontSize: font.small, fontWeight: '600' }}>
            {isSet ? `•••••••• ${t('settings.secret.set')}` : t('settings.secret.unset')}
          </Text>
        </View>
        {value.mode !== 'keep' ? (
          <SmallButton title={t('settings.secret.keep')} icon="arrow-undo" label={`${t('settings.secret.keep')} : ${label}`} onPress={() => onChange({ mode: 'keep' })} />
        ) : (
          <>
            <SmallButton title={t('settings.secret.replace')} icon="create-outline" label={`${t('settings.secret.replace')} : ${label}`} onPress={() => onChange({ mode: 'replace', value: '' })} />
            {isSet && <SmallButton title={t('settings.secret.clear')} kind="danger" icon="close" label={`${t('settings.secret.clear')} : ${label}`}
              onPress={() => onChange({ mode: 'clear' })} />}
          </>
        )}
      </View>
      {replacing && (
        <View style={{ gap: space.xs }}>
          <Input label={t('settings.secret.newValue', { label })} value={value.value} onChangeText={(v) => onChange({ mode: 'replace', value: v })}
            secure={!multiline} multiline={multiline} placeholder={placeholder} mono={multiline} autoFocus />
          {value.value.trim() ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.secret.willReplace')}</Text> : null}
        </View>
      )}
      {value.mode === 'clear' && <Text style={{ color: colors.gold, fontSize: font.small }}>{t('settings.secret.willClear')}</Text>}
    </View>
  );
}

/** A colour typed as text (any CSS colour JellyCrowd accepts), with its swatch. */
export function ColorInput({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View accessibilityLabel={t('settings.appearance.swatch', { value: value || '-' })}
        style={{ width: 32, height: 32, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: value.trim() || 'transparent' }} />
      <View style={{ flex: 1, maxWidth: 240 }}>
        <Input label={label} value={value} onChangeText={onChange} placeholder="#rrggbb" />
      </View>
    </View>
  );
}

/** Picks a file in the browser (web only): the file chooser the browser opens. */
export function pickFile(accept: string): Promise<File | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.click();
  });
}

/** A picked file's content as base64 text (how Jellyfin takes an uploaded image). */
export const base64Of = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? '').split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/** The drawer links' editor (Web/admin.js:1914-1950): label, address, icon, new tab; add and remove. */
export function LinksEditor({ links, onChange }: { links: LinkDraft[]; onChange(links: LinkDraft[]): void }) {
  const set = (i: number, patch: Partial<LinkDraft>) => onChange(links.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <View style={{ gap: space.md }}>
      {links.length === 0 && <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('settings.appearance.noLinks')}</Text>}
      {links.map((link, i) => {
        const rowLabel = t('settings.appearance.linkRow', { n: i + 1 });
        return (
          <View key={i} role="group" aria-label={rowLabel}
            style={{ gap: space.sm, padding: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <View style={{ flexGrow: 1, flexBasis: 180 }}>
                <Input label={`${rowLabel} : ${t('settings.appearance.linkName')}`} placeholder={t('settings.appearance.linkName')} value={link.name} onChangeText={(v) => set(i, { name: v })} />
              </View>
              <View style={{ flexGrow: 2, flexBasis: 240 }}>
                <Input label={`${rowLabel} : ${t('settings.appearance.linkUrl')}`} placeholder={t('settings.appearance.linkUrl')} value={link.url} onChangeText={(v) => set(i, { url: v })} />
              </View>
              <View style={{ flexGrow: 1, flexBasis: 160 }}>
                <Input label={`${rowLabel} : ${t('settings.appearance.linkIcon')}`} placeholder={t('settings.appearance.linkIcon')} value={link.icon} onChangeText={(v) => set(i, { icon: v })} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
              <Checkbox label={t('settings.appearance.linkNewTab')} checked={link.newTab} onChange={(v) => set(i, { newTab: v })} />
              <SmallButton title={t('settings.secret.clear')} kind="danger" icon="trash-outline" label={t('settings.appearance.removeLink', { name: link.name || rowLabel })}
                onPress={() => onChange(links.filter((_, j) => j !== i))} />
            </View>
          </View>
        );
      })}
      <View style={{ alignItems: 'flex-start' }}>
        <SmallButton title={t('settings.appearance.addLink')} icon="add" onPress={() => onChange([...links, { name: '', url: '', icon: '', newTab: false }])} />
      </View>
    </View>
  );
}
