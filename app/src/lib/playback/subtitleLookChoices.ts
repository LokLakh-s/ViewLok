// How subtitles look, as choices: one list for "Réglages → Lecture sur cet appareil" and for the players' own menu
// (asked 10/10/2026: the style in the player's menu, to see each change at once). Each choice is the change it makes
// to the look (lib/playback/devicePrefs.ts keeps it on this device). Since 11/10/2026 the menu is compact: sizes,
// shadows and fonts as samples ("Aa" in that style) rather than words, colours as dots, and the place as two sliders.

import { t, type Key } from '@/i18n';
import { DEFAULT_LOOK, USUAL_VERTICAL, type SubtitleLook } from './devicePrefs';

/** jellyfin-web's colours (components/subtitlesettings), in its order. */
export const LOOK_COLORS: [string, Key][] = [
  ['#ffffff', 'prefs.device.colors.white'], ['#d3d3d3', 'prefs.device.colors.lightGray'], ['#808080', 'prefs.device.colors.gray'],
  ['#ffff00', 'prefs.device.colors.yellow'], ['#008000', 'prefs.device.colors.green'], ['#00ffff', 'prefs.device.colors.cyan'],
  ['#0000ff', 'prefs.device.colors.blue'], ['#ff00ff', 'prefs.device.colors.magenta'], ['#ff0000', 'prefs.device.colors.red'], ['#000000', 'prefs.device.colors.black'],
];
export const LOOK_SIZES: SubtitleLook['size'][] = ['smaller', 'small', 'normal', 'large', 'larger', 'extralarge'];
export const LOOK_FONTS: SubtitleLook['font'][] = ['', 'typewriter', 'print', 'console', 'cursive', 'casual', 'smallcaps'];
export const LOOK_SHADOWS: SubtitleLook['shadow'][] = ['dropshadow', 'none', 'raised', 'depressed', 'uniform'];

/** The "box" background: ViewLok's translucent black, as a swatch. */
export const BOX_SWATCH = 'rgba(0, 0, 0, 0.6)';
/** The "transparent" background's swatch: none (the menus draw it crossed out). */
export const NO_SWATCH = 'transparent';

export const colorLabel = (hex: string) => {
  const known = LOOK_COLORS.find(([v]) => v === hex);
  return known ? t(known[1]) : hex;
};
export const backgroundLabel = (bg: string) => (bg === 'box' ? t('prefs.device.box') : bg === 'transparent' ? t('prefs.device.transparent') : colorLabel(bg));
export const sizeLabel = (size: SubtitleLook['size']) => t(`prefs.device.sizes.${size}`);
export const fontLabel = (font: SubtitleLook['font']) => t(`prefs.device.fonts.${font || 'default'}` as Key);
export const shadowLabel = (shadow: SubtitleLook['shadow']) => t(`prefs.device.shadows.${shadow}`);
const share = (value: number) => t('prefs.device.share', { value });
export const verticalLabel = (v: number) =>
  (v <= 0 ? t('prefs.device.verticals.bottom') : v >= 100 ? t('prefs.device.verticals.top') : v === USUAL_VERTICAL ? t('prefs.device.verticals.usual') : share(v));
export const horizontalLabel = (h: number) =>
  (h <= 0 ? t('prefs.device.horizontals.left') : h >= 100 ? t('prefs.device.horizontals.right') : h === 50 ? t('prefs.device.horizontals.centre') : share(h));

export interface LookChoice {
  key: string;
  label: string;
  /** A colour to show instead of the words (the label is then what a screen reader says). */
  swatch?: string;
  /**
   * A sample to show instead of the words: this text in the look the choice makes (glyphLook), white on the menu.
   * The label is then what a screen reader says, and the group's value says it too.
   */
  glyph?: string;
  selected: boolean;
  patch: Partial<SubtitleLook>;
}

export interface LookGroup {
  key: 'size' | 'color' | 'background' | 'shadow' | 'font';
  title: string;
  /** The current choice, in words (shown by the title: the samples and dots say no words). */
  value: string;
  choices: LookChoice[];
}

/** The look a sample tile shows: the choice over a plain white line, so that each tile shows its own difference. */
export const glyphLook = (patch: Partial<SubtitleLook>): SubtitleLook => ({ ...DEFAULT_LOOK, background: 'transparent', ...patch });

/** The choices of each part of the look, in the order the players' menu shows them (the most changed first). */
export function lookGroups(look: SubtitleLook): LookGroup[] {
  return [
    { key: 'size', title: t('prefs.device.size'), value: sizeLabel(look.size),
      choices: LOOK_SIZES.map((size) => ({ key: size, label: sizeLabel(size), glyph: 'A', selected: look.size === size, patch: { size } })) },
    { key: 'color', title: t('prefs.device.color'), value: colorLabel(look.color),
      choices: LOOK_COLORS.map(([color]) => ({ key: color, label: colorLabel(color), swatch: color, selected: look.color === color, patch: { color } })) },
    { key: 'background', title: t('prefs.device.background'), value: backgroundLabel(look.background), choices: [
      { key: 'box', label: t('prefs.device.box'), swatch: BOX_SWATCH, selected: look.background === 'box', patch: { background: 'box' } },
      { key: 'transparent', label: t('prefs.device.transparent'), swatch: NO_SWATCH, selected: look.background === 'transparent', patch: { background: 'transparent' } },
      ...LOOK_COLORS.map(([color]) => ({ key: color, label: colorLabel(color), swatch: color, selected: look.background === color, patch: { background: color } })),
    ] },
    { key: 'shadow', title: t('prefs.device.shadow'), value: shadowLabel(look.shadow),
      choices: LOOK_SHADOWS.map((shadow) => ({ key: shadow, label: shadowLabel(shadow), glyph: 'Aa', selected: look.shadow === shadow, patch: { shadow } })) },
    { key: 'font', title: t('prefs.device.font'), value: fontLabel(look.font),
      choices: LOOK_FONTS.map((font) => ({ key: font || 'default', label: fontLabel(font), glyph: 'Aa', selected: look.font === font, patch: { font } })) },
  ];
}

export interface LookSlider {
  key: 'vertical' | 'horizontal';
  label: string;
  value: number;
  valueText: string;
  /** Where the slider holds while dragged near it (ViewLok's usual place, the centre). */
  mark: number;
  patch(value: number): Partial<SubtitleLook>;
}

/** The place of the lines: two sliders from one edge of the picture to the other (asked 11/10/2026). */
export function lookSliders(look: SubtitleLook): LookSlider[] {
  return [
    { key: 'vertical', label: t('prefs.device.vertical'), value: look.vertical, valueText: verticalLabel(look.vertical), mark: USUAL_VERTICAL,
      patch: (vertical) => ({ vertical: Math.round(vertical) }) },
    { key: 'horizontal', label: t('prefs.device.horizontal'), value: look.horizontal, valueText: horizontalLabel(look.horizontal), mark: 50,
      patch: (horizontal) => ({ horizontal: Math.round(horizontal) }) },
  ];
}

/** In a few words, what the look is now ("Normale · Blanc · Cadre sombre (par défaut)"). */
export const lookSummary = (look: SubtitleLook) => [sizeLabel(look.size), colorLabel(look.color), backgroundLabel(look.background)].join(' · ');

export const isDefaultLook = (look: SubtitleLook) => (Object.keys(DEFAULT_LOOK) as (keyof SubtitleLook)[]).every((k) => look[k] === DEFAULT_LOOK[k]);
