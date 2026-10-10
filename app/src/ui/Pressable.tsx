// What the app presses: React Native's Pressable, with the remote's selection drawn on a TV (asked 21/11/2026: « la
// sélection de la télécommande est entourée à la couleur du thème »). Android draws nothing on a React Native view
// that has the focus: on a TV the member could not see where they were (its 0.16.0). On a TV, a ring surrounds
// the one focused (inside it when it clips what it holds): the theme's text colour lined inside with its background,
// seen on any button and any page (22/11/2026: in the accent, it vanished on the accent's own buttons, a music app's pink
// ones on a member's TV). Everywhere else (phones, the web) it is React Native's own, untouched.
//
// `holdFocus`: on a TV, the remote's key that way stays on it, at the end of a column (asked 24/11/2026: Android sent the
// focus to the nearest poster out of the sidebar, ⬆ from the wordmark and ⬇ from the account; a TV bench, run
// 45312717801). Its next focus that way is itself. Ignored elsewhere.

import { forwardRef, useCallback, useRef, useState, type ForwardRefExoticComponent, type RefAttributes } from 'react';
import { findNodeHandle, Platform, Pressable as RNPressable, StyleSheet, View, type PressableProps, type PressableStateCallbackType } from 'react-native';
import { colors } from './theme';

const ON_TV = Platform.OS !== 'web' && Platform.isTV === true;
/** The ring's width (seen from a sofa), and its gap to the element. */
const RING = 4;
const GAP = 2;

/** The key of the remote that stays on the element (the end of a column). */
export type FocusHold = 'up' | 'down';
type Props = PressableProps & { holdFocus?: FocusHold };

const TvPressable = forwardRef<View, Props>(function TvPressable({ holdFocus, onFocus, onBlur, children, style, ...rest }, ref) {
  const [focused, setFocused] = useState(false);
  // Its own view's tag, given as its next focus the way it holds. The ref that reads it stays the same from one render
  // to the next (a new one would be called again, its state set again); the caller's ref is handed the view too.
  const [self, setSelf] = useState<number | undefined>(undefined);
  const outer = useRef(ref);
  outer.current = ref;
  const holdRef = useCallback((node: View | null) => {
    const r = outer.current;
    if (typeof r === 'function') r(node);
    else if (r) r.current = node;
    setSelf(node ? findNodeHandle(node) ?? undefined : undefined);
  }, []);
  const ring = (state: PressableStateCallbackType) => {
    const flat = StyleSheet.flatten(typeof style === 'function' ? style(state) : style) ?? {};
    const corner = typeof flat.borderRadius === 'number' ? flat.borderRadius : 0;
    const out = flat.overflow === 'hidden' ? 0 : RING + GAP;
    return (
      <View pointerEvents="none"
        style={{ position: 'absolute', top: -out, left: -out, right: -out, bottom: -out, borderWidth: RING, borderColor: colors.text, borderRadius: corner + out }}>
        <View style={[StyleSheet.absoluteFill, { borderWidth: 2, borderColor: colors.bg, borderRadius: Math.max(0, corner + out - RING) }]} />
      </View>
    );
  };
  return (
    <RNPressable ref={holdFocus ? holdRef : ref} {...rest} style={style}
      // View's Android properties, which Pressable hands on to its view (its types leave them out).
      {...(holdFocus === 'up' ? { nextFocusUp: self } : holdFocus === 'down' ? { nextFocusDown: self } : {}) as object}
      // Its own focus only: a focus event bubbles up on Android (BaseViewConfig), and a button lit the ring of every
      // press target around it too (seen in a music app's menus on a TV bench, 22/11/2026).
      onFocus={(e) => { if (e.target === e.currentTarget) setFocused(true); onFocus?.(e); }}
      onBlur={(e) => { if (e.target === e.currentTarget) setFocused(false); onBlur?.(e); }}>
      {(state) => (
        <>
          {typeof children === 'function' ? children(state) : children}
          {focused ? ring(state) : null}
        </>
      )}
    </RNPressable>
  );
});

// Off a TV, `holdFocus` reaches React Native's view, which has no such property and drops it.
export const Pressable = (ON_TV ? TvPressable : RNPressable) as unknown as ForwardRefExoticComponent<Props & RefAttributes<View>>;
