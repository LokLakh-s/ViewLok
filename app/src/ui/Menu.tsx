// A menu of actions behind a "…" (a music app's Menu): on a wide screen a popover next to the
// button that opened it, growing out of it; on a phone a sheet rising from the bottom (or, for the phone's ≡, a panel
// sliding in from the left, as high as the screen). A
// click outside or Escape closes it; the arrows move between its entries; focus goes
// back to the button when it closes.

import { forwardRef, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Appear } from './Appear';
import type { IconName, PressState } from './kit';
import { useWide } from './layout';
import { colors, font, radius, space } from './theme';
import { toLayout, useViewport } from '@/lib/uiScale';

/** The button that opened the menu, in window coordinates. */
export interface MenuAnchor { x: number; y: number; width: number; height: number }

type Focusable = { focus?(): void };

/** The state of one menu and its button: open next to it, close and give the focus back. */
export function useMenu() {
  const trigger = useRef<View>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [open, setOpen] = useState(false);
  const show = useCallback(() => {
    const node = trigger.current;
    if (!node) {
      setAnchor(null);
      setOpen(true);
      return;
    }
    // On screen: in the page's units (the interface's size, lib/uiScale.ts).
    node.measureInWindow((x, y, width, height) => {
      setAnchor({ x: toLayout(x), y: toLayout(y), width: toLayout(width), height: toLayout(height) });
      setOpen(true);
    });
  }, []);
  const hide = useCallback(() => {
    setOpen(false);
    (trigger.current as unknown as Focusable | null)?.focus?.();
  }, []);
  return { trigger, anchor, open, show, hide };
}

/** Moves the focus among a menu's entries (web): arrows, Home, End; Tab leaves (and closes). */
function onMenuKey(e: { key: string; preventDefault(): void; currentTarget: unknown }, close: () => void) {
  if (Platform.OS !== 'web') return;
  const root = e.currentTarget as HTMLElement;
  const items = Array.from(root.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])'));
  const at = items.indexOf(document.activeElement as HTMLElement);
  const go = (i: number) => { e.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
  if (e.key === 'ArrowDown') go(at + 1);
  else if (e.key === 'ArrowUp') go(at < 0 ? items.length - 1 : at - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(items.length - 1);
  else if (e.key === 'Tab') close();
}

export function Menu({ open, anchor, label, title, placement = 'end', onClose, children }: {
  open: boolean;
  anchor: MenuAnchor | null;
  /** The menu's accessible name (the title it acts on). */
  label: string;
  /** Shown at the top of the phone's sheet. */
  title?: string;
  /**
   * Where the popover goes: its right edge on the button's ("…" at the end of a row), its left edge on the button's
   * ('start': a button at the start of a bar, a brick's format), or beside the button, to its right (the sidebar's
   * account row); 'drawer': a side panel from the left, on a phone too (the phone's ≡, asked 26/10/2026).
   */
  placement?: 'end' | 'start' | 'beside' | 'drawer';
  onClose(): void;
  children: ReactNode;
}) {
  const wide = useWide();
  const win = useViewport();
  const insets = useSafeAreaInsets();
  const drawer = placement === 'drawer';
  const pop = wide && anchor !== null && !drawer;
  const edge = space.md;
  // Its height, measured once per opening (hidden meanwhile) to place it.
  const [natural, setNatural] = useState<number | null>(null);
  const menu = useRef<View>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (open) return;
    setNatural(null);
    focused.current = false;
  }, [open]);
  // Once placed, the first live entry takes the focus, once (keyboard users land in the menu).
  useEffect(() => {
    if (!open || focused.current || (pop && natural === null) || Platform.OS !== 'web') return;
    const root = menu.current as unknown as HTMLElement | null;
    const first = root?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
    if (!first) return;
    first.focus({ preventScroll: true } as FocusOptions);
    focused.current = true;
  }, [open, pop, natural]);

  let card: object;
  let origin = '';
  if (pop) {
    const a = anchor!;
    // Under the button in the top half of the window, over it in the bottom half; never past the edges.
    const below = a.y + a.height / 2 < win.height / 2;
    const height = natural === null ? 0 : Math.min(natural, win.height - 2 * edge);
    const beside = placement === 'beside';
    // Beside: level with the button (its top, or its bottom in the lower half); otherwise under or over it.
    const near = beside ? (below ? a.y : win.height - (a.y + a.height)) : below ? a.y + a.height + 4 : win.height - a.y + 4;
    const from = Math.max(edge, Math.min(near, win.height - edge - height));
    origin = beside ? `${a.x + a.width}px ${below ? a.y : a.y + a.height}px` : `${a.x + a.width / 2}px ${a.y + a.height / 2}px`;
    card = {
      position: 'absolute', width: 288,
      ...(beside ? { left: Math.max(edge, Math.min(a.x + a.width + space.sm, win.width - 288 - edge)) }
        : placement === 'start' ? { left: Math.max(edge, Math.min(a.x, win.width - 288 - edge)) }
          : { right: Math.max(edge, win.width - (a.x + a.width)) }),
      ...(natural === null ? { top: 0, opacity: 0 } : { [below ? 'top' : 'bottom']: from, maxHeight: win.height - edge - from }),
      backgroundColor: colors.surface, borderRadius: radius.md, padding: space.xs, borderWidth: 1, borderColor: colors.border,
      boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
    };
  } else if (drawer) {
    card = {
      width: Math.min(320, Math.round(win.width * 0.86)), height: '100%', backgroundColor: colors.surface, borderRightWidth: 1, borderColor: colors.border,
      paddingHorizontal: space.sm, paddingTop: space.md + insets.top, paddingBottom: space.lg + insets.bottom, boxShadow: '12px 0 32px rgba(0,0,0,0.4)',
    };
  } else {
    card = {
      // Its colour under Android's navigation bar, its entries above it (edge to edge, as ui/jellycrowd/member/Modal.tsx).
      width: '100%', maxWidth: 560, maxHeight: Math.round(win.height * 0.8), backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
      paddingHorizontal: space.sm, paddingTop: space.sm, paddingBottom: space.lg + insets.bottom, borderWidth: 1, borderBottomWidth: 0, borderColor: colors.border,
    };
  }
  // No animation of the Modal itself: it then closes at once whatever the window does (its own
  // fade would wait for an end that a resize can cancel); the backdrop and the menu animate.
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} {...({ 'aria-label': label } as object)}>
      {!pop && <Appear kind="fade" passThrough style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' }}><View /></Appear>}
      <Pressable accessible={false} tabIndex={-1} onPress={onClose}
        style={{ flex: 1, justifyContent: drawer ? 'flex-start' : 'flex-end', alignItems: drawer ? 'flex-start' : 'center', paddingLeft: pop || drawer ? 0 : insets.left,
          paddingRight: pop ? 0 : insets.right, cursor: 'default' } as object}>
        <Appear kind={pop ? 'pop' : drawer ? 'drawer' : 'sheet'} passThrough
          style={pop ? ({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, transformOrigin: origin } as object)
            : drawer ? { height: '100%' } : { width: '100%', alignItems: 'center' }}>
          <Pressable accessible={false} tabIndex={-1} onPress={() => {}} style={[card, { cursor: 'default' } as object]}
            onLayout={(e) => { if (natural === null && open) setNatural(e.nativeEvent.layout.height); }}>
            {!pop && !drawer && (
              <View style={{ alignItems: 'center', paddingBottom: space.sm }}>
                <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border }} />
              </View>
            )}
            {!pop && title ? (
              <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600', paddingHorizontal: space.md, paddingBottom: space.sm }}>{title}</Text>
            ) : null}
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              <View ref={menu} role="menu" aria-label={label} style={{ gap: 2 }}
                {...({ onKeyDown: (e: { key: string; preventDefault(): void; currentTarget: unknown }) => onMenuKey(e, onClose) } as object)}>
                {children}
              </View>
            </ScrollView>
          </Pressable>
        </Appear>
      </Pressable>
    </Modal>
  );
}

export function MenuItem({ icon, label, hint, onPress, danger = false, disabled = false, selected }: {
  icon: IconName;
  label: string;
  /** Under the label, in small (why it is disabled, what an order does). */
  hint?: string | null;
  onPress(): void;
  danger?: boolean;
  disabled?: boolean;
  /** A choice (the sort menu): checked when it is the current one. */
  selected?: boolean;
}) {
  const hintId = useId();
  const color = danger ? colors.danger : selected ? colors.accent : colors.text;
  return (
    <Pressable role={(selected === undefined ? 'menuitem' : 'menuitemradio') as 'menuitem'} aria-checked={selected} aria-label={label}
      aria-describedby={hint ? hintId : undefined} disabled={disabled} onPress={onPress}
      style={({ pressed, hovered }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.sm,
        backgroundColor: (pressed || hovered) && !disabled ? colors.surfaceHigh : 'transparent',
      })}>
      {/* Disabled: the entry fades, not the reason under it. */}
      <View style={{ opacity: disabled ? 0.45 : 1 }}><Ionicons name={icon} size={20} color={color} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color, fontSize: font.body, fontWeight: selected ? '600' : '500', opacity: disabled ? 0.45 : 1 }}>{label}</Text>
        {hint ? <Text id={hintId} style={{ color: colors.textDim, fontSize: 12, lineHeight: 16 }}>{hint}</Text> : null}
      </View>
      {selected ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : null}
    </Pressable>
  );
}

export function MenuDivider() {
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: space.xs, marginHorizontal: space.sm }} />;
}

/** The "…" of a row: a 44-point target, lit under the mouse; a spinner while its action runs. */
export const MoreButton = forwardRef<View, { label: string; onPress(): void; busy?: boolean; busyLabel?: string; expanded?: boolean }>(
  function MoreButton({ label, onPress, busy = false, busyLabel, expanded = false }, ref) {
    if (busy) {
      return (
        <View ref={ref} role="progressbar" aria-label={busyLabel} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="small" color={colors.textDim} />
        </View>
      );
    }
    return (
      <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" aria-expanded={expanded} onPress={onPress}
        style={({ pressed, hovered }: PressState) => ({
          width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
          backgroundColor: pressed || hovered ? colors.surfaceHigh : 'transparent',
        })}>
        {(({ hovered }: PressState) => <Ionicons name="ellipsis-horizontal" size={22} color={hovered ? colors.text : colors.textDim} />) as never}
      </Pressable>
    );
  },
);
