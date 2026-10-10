// A link that is a box (a card, a menu entry): a real <a href> on the web, through
// expo-router's Link, with a look of its own under the mouse. Link (asChild) takes
// its child's style as one flat object: a Pressable's style function would never be
// called, a style array is refused - hence the hover kept in state, and the flatten.

import { useState, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable, type FocusHold } from '@/ui/Pressable';
import { Link, type Href } from 'expo-router';

export function LinkBox({ href, label, style, hoverStyle, current, dismissTo, role, onPress, holdFocus, children }: {
  href: Href;
  /** Accessible name, when the content alone does not say it well. */
  label?: string;
  style?: StyleProp<ViewStyle>;
  hoverStyle?: StyleProp<ViewStyle>;
  /** This link is the page being shown (aria-current). */
  current?: boolean;
  /** Back to that page if it is in the history (the screens opened from it close), rather than a new one. */
  dismissTo?: boolean;
  /** "menuitem" in a menu (still a link to its address). */
  role?: 'menuitem';
  /** Besides following the link (closing the menu it is in). */
  onPress?(): void;
  /** On a TV, the remote's key that stays on it (ui/Pressable.tsx). */
  holdFocus?: FocusHold;
  children: ReactNode | ((state: { hovered: boolean }) => ReactNode);
}) {
  const [hovered, setHovered] = useState(false);
  const roleProps = role ? { role } : { accessibilityRole: 'link' as const };
  // `onPress` goes on the child: Link (asChild) chains it before its own navigation. Given to
  // Link itself, it would replace that navigation, and the browser would load the page anew.
  return (
    <Link href={href} asChild dismissTo={dismissTo}>
      <Pressable {...roleProps} accessibilityLabel={label} aria-current={current ? 'page' : undefined} onPress={onPress} holdFocus={holdFocus}
        onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        style={StyleSheet.flatten([style, hovered ? hoverStyle : null])}>
        {typeof children === 'function' ? children({ hovered }) : children}
      </Pressable>
    </Link>
  );
}
