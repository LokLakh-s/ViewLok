// A dialog over the page, in the look of the request dialog: centred on a wide screen, a
// sheet from the bottom on a phone; Escape, the close button or a click outside close it.
// Android draws it under the system's bars (edge to edge): it keeps clear of them, as the tab bar does.

import { useEffect, useId, type ReactNode } from 'react';
import { Modal as RNModal, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '../../kit';
import { useWide } from '../../layout';
import { colors, font, radius, space } from '../../theme';
import { useViewport } from '@/lib/uiScale';
import { holdUpdates } from '@/lib/webUpdate';

export function Modal({ title, onClose, children, width = 560, closeLabel }: {
  title: string;
  onClose(): void;
  children: ReactNode;
  width?: number;
  /** The close button's accessible name. */
  closeLabel: string;
}) {
  const wide = useWide();
  const { height } = useViewport();
  const insets = useSafeAreaInsets();
  const edge = wide ? space.xl : 0;
  // A dialog open: the site does not update itself under it (lib/webUpdate.ts).
  const hold = useId();
  useEffect(() => {
    holdUpdates(hold, true);
    return () => holdUpdates(hold, false);
  }, [hold]);
  return (
    <RNModal transparent visible animationType="fade" onRequestClose={onClose} {...({ 'aria-label': title } as object)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: wide ? 'center' : 'flex-end',
        paddingTop: edge + insets.top, paddingLeft: edge + insets.left, paddingRight: edge + insets.right, paddingBottom: wide ? edge + insets.bottom : 0 }}>
        <Pressable accessible={false} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, cursor: 'default' } as object} />
        {/* On a phone, the sheet's colour goes on under the navigation bar, its content above it. */}
        <View style={{ width: wide ? width : '100%', maxWidth: '100%', backgroundColor: colors.surface,
          maxHeight: wide ? height - 2 * edge - insets.top - insets.bottom : Math.min(height * 0.92, height - insets.top), paddingBottom: wide ? 0 : insets.bottom,
          borderRadius: radius.lg, borderBottomLeftRadius: wide ? radius.lg : 0, borderBottomRightRadius: wide ? radius.lg : 0,
          borderWidth: 1, borderColor: colors.border, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,0.6)' } as object}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text accessibilityRole="header" numberOfLines={2} style={{ flex: 1, color: colors.text, fontSize: font.title - 4, fontWeight: '800' }}>{title}</Text>
            <IconButton icon="close" label={closeLabel} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </RNModal>
  );
}
