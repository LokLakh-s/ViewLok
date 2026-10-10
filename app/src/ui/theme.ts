// Visual tokens. The palette is the member's choice (asked 10/10/2026: themes as a music app's, ui/theme.ts there):
// ready-made themes, or their own colour on a dark or light background. `colors` is filled in by applyTheme and read
// at render time, so a new choice shows as soon as the screens draw again (lib/theme.tsx). By default the brand's own
// (brand/): its colour on its near-black, gold for the mark's drawing.

import { brand } from '@/brand';
import { siteAccent } from '@/lib/siteBrand';

export interface Palette {
  bg: string;
  surface: string;
  surfaceHigh: string;
  border: string;
  text: string;
  textDim: string;
  accent: string;
  /** Text on the accent: black or white, whichever reads better (as a music app computes it). */
  accentText: string;
  /** The brand's second colour: the mark's gold, warnings, "partly there". */
  gold: string;
  danger: string;
  /** Information, "requested", polls: a blue apart from the accent. */
  info: string;
  /** Over pictures: the round buttons and badges (dark whatever the theme). */
  scrim: string;
}

type Base = Omit<Palette, 'accent' | 'accentText'>;

const DARK: Base = {
  bg: '#101014', surface: '#1a1a21', surfaceHigh: '#24242d', border: '#2e2e39',
  text: '#f2f2f5', textDim: '#a0a0ad', gold: '#f5b82e', danger: '#ff5c6c', info: '#7cc4ff', scrim: 'rgba(0, 0, 0, 0.62)',
};
const LIGHT: Base = {
  bg: '#f5f5f8', surface: '#ffffff', surfaceHigh: '#ebebf0', border: '#d9d9e1',
  text: '#16161c', textDim: '#5c5c6a', gold: '#9a6200', danger: '#d62f45', info: '#1f6fd1', scrim: 'rgba(0, 0, 0, 0.55)',
};

/** Background tints for dark themes: the same greys, leaning towards the accent. */
const tinted = (bg: string, surface: string, surfaceHigh: string, border: string): Base => ({ ...DARK, bg, surface, surfaceHigh, border });

export type ThemeBase = 'dark' | 'light';

// a music app's themes, the brand's own first. Names are read at render (prefs.theme.presets.<id>; the brand's: its name).
export const PRESETS: readonly { readonly id: string; readonly palette: Base & { accent: string } }[] = [
  { id: brand.theme.id, palette: { ...tinted(brand.theme.bg, brand.theme.surface, brand.theme.surfaceHigh, brand.theme.border), accent: brand.theme.accent } },
  { id: 'night', palette: { ...DARK, accent: '#7c6cff' } },
  { id: 'ocean', palette: { ...tinted('#0c1418', '#14212a', '#1c2c37', '#263a47'), accent: '#2bb8c6' } },
  { id: 'forest', palette: { ...tinted('#0e1410', '#17211a', '#1f2c23', '#2a3a2e'), accent: '#5ccf8a' } },
  { id: 'ember', palette: { ...tinted('#161011', '#221819', '#2d2022', '#3b2a2c'), accent: '#ff7a59' } },
  { id: 'rose', palette: { ...tinted('#151016', '#211824', '#2c2030', '#3a2b3f'), accent: '#ff5fa2' } },
  { id: 'gold', palette: { ...tinted('#12110c', '#1e1c14', '#29261b', '#383425'), accent: '#e2b84b' } },
  { id: 'light', palette: { ...LIGHT, accent: brand.theme.accentOnLight } },
  {
    id: 'contrast',
    palette: { ...DARK, bg: '#000000', surface: '#0c0c0c', surfaceHigh: '#1c1c1c', border: '#8a8a8a', text: '#ffffff', textDim: '#dcdcdc', accent: '#ffd400' },
  },
];

/** Colours offered for a custom theme: vivid enough on dark and on light (a music app's), the brand's among them. */
export const ACCENTS: readonly string[] = [
  '#7c6cff', '#4d7cff', '#2bb8c6', brand.theme.accent, '#7bc043', '#e2b84b',
  '#ff9f1c', '#ff7a59', '#ff4d6d', '#ff5fa2', '#c86bfa', '#8d99ae',
];

export type ThemeChoice = { preset: string } | { base: ThemeBase; accent: string };

/**
 * The theme until the member picks one: the brand's, or a dark one in the colour its administrator chose for the site
 * (lib/siteBrand.ts), when it is one of those offered.
 */
export function defaultTheme(): ThemeChoice {
  const accent = siteAccent();
  return accent && accent !== brand.theme.accent && ACCENTS.includes(accent) ? { base: 'dark', accent } : { preset: brand.theme.id };
}

const HEX = /^#[0-9a-f]{6}$/i;

export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/** Text on the accent: black or white, whichever reads better. */
export const onAccent = (accent: string) => (luminance(accent) > 0.4 ? '#101014' : '#ffffff');

/** A choice as saved (this device, the account): a known theme or a valid colour, else nothing. */
export function parseTheme(value: unknown): ThemeChoice | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.preset === 'string' && PRESETS.some((p) => p.id === v.preset)) return { preset: v.preset };
  if ((v.base === 'dark' || v.base === 'light') && typeof v.accent === 'string' && HEX.test(v.accent)) return { base: v.base, accent: v.accent.toLowerCase() };
  return null;
}

export function paletteOf(choice: ThemeChoice | null | undefined): Palette {
  if (choice && 'base' in choice && HEX.test(choice.accent)) {
    return { ...(choice.base === 'light' ? LIGHT : DARK), accent: choice.accent, accentText: onAccent(choice.accent) };
  }
  const preset = PRESETS.find((p) => choice && 'preset' in choice && p.id === choice.preset) ?? PRESETS[0]!;
  return { ...preset.palette, accentText: onAccent(preset.palette.accent) };
}

export const colors: Palette = paletteOf(defaultTheme());

/**
 * The player's colours: always on a dark background, over the video; a light theme lends it only its accent (a dark
 * theme gives it its own colours as they are).
 */
export const playerColors = themed((): Palette => (isLight() ? paletteOf({ base: 'dark', accent: colors.accent }) : { ...colors }));

/** Whether the background is light (the status bar, what sits over the page). */
export const isLight = () => luminance(colors.bg) > 0.5;

export const sameTheme = (a: ThemeChoice | null | undefined, b: ThemeChoice | null | undefined) =>
  JSON.stringify(parseTheme(a) ?? defaultTheme()) === JSON.stringify(parseTheme(b) ?? defaultTheme());

/** Puts a choice in `colors` (the web page's own styles follow: ui/webStyles.ts, called by lib/theme.tsx). */
export function applyTheme(choice: ThemeChoice | null | undefined): void {
  Object.assign(colors, paletteOf(choice));
}

/** A veil of the text's colour (white on a dark theme, near-black on a light one), `alpha` from 0 to 1. */
export const overlay = (alpha: number) => `${colors.text}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0')}`;

/**
 * An object built from the colours (a table of tones, a text style) declared once at the top of a module, yet read in
 * the theme of the moment: every read builds it again from `colors`.
 */
export function themed<T extends object>(make: () => T): T {
  return new Proxy({} as T, {
    get: (_, key) => (make() as Record<string | symbol, unknown>)[key],
    has: (_, key) => key in make(),
    ownKeys: () => Reflect.ownKeys(make()),
    getOwnPropertyDescriptor: (_, key) => ({ ...Reflect.getOwnPropertyDescriptor(make(), key), configurable: true }),
  });
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
const BASE_RADIUS = { sm: 8, md: 12, lg: 20 };
/** Corners: the member's shapes (applyShape), as drawn until then. */
export const radius = { ...BASE_RADIUS };
export const font = { small: 13, body: 15, title: 22, hero: 30 } as const;

/**
 * The member's shapes, the member's apps' like the theme (a music app's model, decided 15/10/2026): corners from square (0)
 * to round (20 px; 12 as drawn), buttons filled or outlined.
 */
export interface Shape {
  corners: number;
  buttons: 'filled' | 'outline';
}
export const DEFAULT_SHAPE: Shape = { corners: 12, buttons: 'filled' };
/** The corners offered, four steps (decided 15/10/2026); a finer value chosen in a music app shows at the nearest. */
export const CORNER_STEPS = [
  { value: 0, name: 'square' },
  { value: 6, name: 'slight' },
  { value: 12, name: 'normal' },
  { value: 20, name: 'round' },
] as const;
/** What the buttons read at render (ui/kit.tsx). */
export const shape: { buttons: Shape['buttons'] } = { buttons: 'filled' };

/** Shapes as stored or sent, reduced to their known fields; null if they are none. */
export function parseShape(v: unknown): Shape | null {
  if (!v || typeof v !== 'object') return null;
  const { corners, buttons } = v as Record<string, unknown>;
  if (typeof corners !== 'number' || !(corners >= 0 && corners <= 20) || (buttons !== 'filled' && buttons !== 'outline')) return null;
  return { corners: Math.round(corners), buttons };
}

export function sameShape(a: Shape | null | undefined, b: Shape | null | undefined): boolean {
  const x = parseShape(a) ?? DEFAULT_SHAPE;
  const y = parseShape(b) ?? DEFAULT_SHAPE;
  return x.corners === y.corners && x.buttons === y.buttons;
}

/** The step nearest some corners. */
export const nearestCorners = (c: number): number =>
  CORNER_STEPS.reduce<number>((best, s) => (Math.abs(s.value - c) < Math.abs(best - c) ? s.value : best), CORNER_STEPS[0].value);

/** Puts shapes in `radius` and `shape`: the three radii keep the drawn proportions (8, 12, 20). */
export function applyShape(s: Shape | null | undefined): void {
  const c = (parseShape(s) ?? DEFAULT_SHAPE).corners;
  radius.md = c;
  radius.sm = Math.round((c * BASE_RADIUS.sm) / BASE_RADIUS.md);
  radius.lg = Math.round((c * BASE_RADIUS.lg) / BASE_RADIUS.md);
  shape.buttons = s?.buttons === 'outline' ? 'outline' : 'filled';
}

/** A corner drawn at `n` px, scaled with the member's like the others. */
export const rounded = (n: number): number => Math.round((n * radius.md) / BASE_RADIUS.md);

/** A pill's corners for its height: round while the corners are as drawn or rounder, as square as the rest below. */
export const pill = (height: number): number => (radius.md >= BASE_RADIUS.md ? height / 2 : radius.md);

/** The widest a paragraph or a form runs, however wide the screen (about 90 characters). */
export const READABLE = 900;
