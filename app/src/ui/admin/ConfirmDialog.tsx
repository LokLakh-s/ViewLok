// The question asked before a destructive action, in our own dialog (not
// window.confirm: it cannot be styled nor translated, and arrives detached on a phone).
// Escape, "Annuler" and a click outside all mean no. A typed confirmation (deleting a
// media item's files) keeps the confirm button disabled until the right title is typed.
//
//   const confirm = useConfirm();
//   if (!(await confirm.ask({ title, message, confirmLabel, danger: true }))) return;
//   …
//   return <>{confirm.element}…</>;

import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Modal, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { confirmationMatches } from '@/lib/jellycrowd/admin/media';
import { colors, font, radius, space } from '../theme';
import { SmallButton, TextField } from './controls';

export interface ConfirmOptions {
  title: string;
  message: string;
  /** Lines under the message (counts, warnings). */
  details?: string[];
  confirmLabel: string;
  /** The way out ("Non"); "Annuler" by default. */
  cancelLabel?: string;
  danger?: boolean;
  /** The text to type before the confirm button works. */
  typed?: { expected: string; prompt: string; inputLabel: string };
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose(ok: boolean): void }) {
  const [typed, setTyped] = useState('');
  // Android draws the dialog under the system's bars (edge to edge): it keeps clear of them.
  const insets = useSafeAreaInsets();
  const ready = !options.typed || confirmationMatches(options.typed.expected, typed);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => onClose(false)} aria-label={options.title}>
      <Pressable accessible={false} onPress={() => onClose(false)}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', cursor: 'default',
          paddingTop: space.lg + insets.top, paddingBottom: space.lg + insets.bottom, paddingLeft: space.lg + insets.left, paddingRight: space.lg + insets.right } as object}>
        {/* Clicks inside the box stay inside. */}
        <Pressable accessible={false} onPress={() => {}}
          style={{ width: '100%', maxWidth: 480, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1,
            borderColor: options.danger ? `${colors.danger}88` : colors.border, padding: space.xl, gap: space.lg, cursor: 'default' } as object}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '800' }}>{options.title}</Text>
          <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{options.message}</Text>
          {options.details?.map((line) => (
            <Text key={line} style={{ color: options.danger ? colors.gold : colors.textDim, fontSize: font.body, lineHeight: 22 }}>{line}</Text>
          ))}
          {options.typed && (
            <View style={{ gap: space.sm }}>
              <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{options.typed.prompt}</Text>
              <TextField label={options.typed.inputLabel} hideLabel value={typed} onChangeText={setTyped} autoFocus
                onSubmit={() => { if (ready) onClose(true); }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm }}>
            <SmallButton title={options.cancelLabel ?? t('admin.common.cancel')} onPress={() => onClose(false)} />
            <SmallButton title={options.confirmLabel} kind={options.danger ? 'danger' : 'primary'} disabled={!ready} onPress={() => onClose(true)} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function useConfirm(): { element: ReactElement | null; ask(options: ConfirmOptions): Promise<boolean> } {
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const ask = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setPending(options);
  }), []);
  const close = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setPending(null);
  }, []);
  return { element: pending ? <ConfirmDialog options={pending} onClose={close} /> : null, ask };
}
