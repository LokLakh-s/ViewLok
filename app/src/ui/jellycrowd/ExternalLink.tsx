// A link out of ViewLok (TMDB, IMDb, the instance's Discord…): a real <a href> on the web,
// opened in a new tab with rel="noopener noreferrer", so the other site gets neither this
// window nor the address it came from; on a phone, where `href` means nothing, the browser.

import type { ReactNode } from 'react';
import { Linking, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { PressState } from '../kit';

export const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** The same from a button that does something else too: a new tab on the web, the phone's browser in the app. */
export function openOutside(url: string): void {
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener,noreferrer');
  else void Linking.openURL(url).catch(() => {});
}

export function ExternalLink({ href, label, role = 'link', onPress, style, children }: {
  href: string;
  /** Accessible name (say that it opens a new tab). */
  label: string;
  /** "menuitem" in a menu. */
  role?: 'link' | 'menuitem';
  /** Besides following the link (closing the menu it is in). */
  onPress?(): void;
  style?: (state: PressState) => StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  // react-native-web renders a Pressable with `href` as <a>, and `hrefAttrs` as its target and rel.
  const anchor = { href, hrefAttrs: NEW_TAB } as object;
  const press = Platform.OS === 'web' ? onPress : () => { onPress?.(); void Linking.openURL(href).catch(() => {}); };
  return (
    <Pressable role={role} aria-label={label} onPress={press} {...anchor}
      style={style as (state: { pressed: boolean }) => StyleProp<ViewStyle>}>
      {children}
    </Pressable>
  );
}
