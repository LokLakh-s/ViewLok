// The interface's font (the member's apps' theme, decided 15/10/2026): the
// system's, or one of four under the OFL (assets/fonts/README.md), the same in every one of the member's apps. React Native has no
// default font: every Text and TextInput is given the chosen one here (installFonts), unless its style names its own
// (icons, codes). Each font has a regular and a bold file: a bold weight takes the bold one, not a faked bold.

import { createElement, forwardRef } from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import * as Font from 'expo-font';

import type { FontId } from './fontIds';

export { FONTS, parseFont, type FontId } from './fontIds';

/** Each font's files: regular, bold. */
const FILES: Record<Exclude<FontId, 'system'>, [number, number]> = {
  atkinson: [require('../../assets/fonts/AtkinsonHyperlegible-Regular.ttf'), require('../../assets/fonts/AtkinsonHyperlegible-Bold.ttf')],
  nunito: [require('../../assets/fonts/Nunito-Regular.ttf'), require('../../assets/fonts/Nunito-Bold.ttf')],
  lexend: [require('../../assets/fonts/Lexend-Regular.ttf'), require('../../assets/fonts/Lexend-Bold.ttf')],
  literata: [require('../../assets/fonts/Literata-Regular.ttf'), require('../../assets/fonts/Literata-Bold.ttf')],
};

/** The family a font's weight is loaded as. */
export const familyOf = (id: Exclude<FontId, 'system'>, bold = false) => `Lok-${id}${bold ? '-bold' : ''}`;

let current: FontId = 'system';
export const currentFont = () => current;

/** Loads a font's two files (once) and draws in it from the next render; false when they could not be (the system's stays). */
export async function loadFont(id: FontId): Promise<boolean> {
  if (id === 'system') {
    current = 'system';
    return true;
  }
  try {
    await Font.loadAsync({ [familyOf(id)]: FILES[id][0], [familyOf(id, true)]: FILES[id][1] });
    current = id;
    return true;
  } catch {
    return false;
  }
}

/** Loads a font for its name to be drawn in itself (the font screen), without drawing the app in it. */
export async function preloadFont(id: FontId): Promise<void> {
  if (id === 'system') return;
  try {
    await Font.loadAsync({ [familyOf(id)]: FILES[id][0] });
  } catch {
    // Its name in the system's font.
  }
}

const isBold = (w: unknown) => w === 'bold' || ((typeof w === 'string' || typeof w === 'number') && Number(w) >= 600);

/** A Text's style with the font: none when the style names its own family. */
function withFont(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  if (current === 'system') return style;
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  if (flat?.fontFamily) return style;
  const bold = isBold(flat?.fontWeight);
  return [style, { fontFamily: familyOf(current, bold), ...(bold ? { fontWeight: 'normal' as const } : null) }];
}

let installed = false;

/** Every Text and TextInput drawn in the chosen font: once, before the first render. */
export function installFonts(): void {
  if (installed) return;
  installed = true;
  // The module itself, not a copy: what the app's imports read at render.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as Record<string, unknown>;
  for (const name of ['Text', 'TextInput']) {
    const C = RN[name] as { render?: (props: Record<string, unknown>, ref: unknown) => unknown } | undefined;
    if (!C) continue;
    try {
      if (typeof C.render === 'function') {
        // On the web (react-native-web): a forwardRef, its render wrapped.
        const render = C.render;
        C.render = (props, ref) => render({ ...props, style: withFont(props.style as StyleProp<TextStyle>) }, ref);
      } else {
        // React Native's own: a plain component, put in place of the module's export.
        const Wrapped = forwardRef<unknown, { style?: StyleProp<TextStyle> }>((props, ref) =>
          createElement(C as never, { ...props, ref, style: withFont(props.style) }));
        Object.assign(Wrapped, C);
        Object.defineProperty(RN, name, { configurable: true, enumerable: true, get: () => Wrapped });
      }
    } catch {
      // Left as it is: the system's font.
    }
  }
}
