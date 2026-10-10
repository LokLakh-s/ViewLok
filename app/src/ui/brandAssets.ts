// The brand's images for the theme's colour (brand/images.ts): one per accent the app offers.

import { brandImages } from '@/brand/images';

const { marks, names, namesOnLight, own } = brandImages;

/** Hue (degrees) and saturation of a colour. */
function hueOf(hex: string): { h: number; s: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0 };
}

/** The images for an accent: its own, else the nearest in hue and saturation (a colour from elsewhere, an older list). */
export function accentKey(accent: string): string {
  const key = accent.replace('#', '').toLowerCase();
  if (marks[key]) return key;
  if (!/^[0-9a-f]{6}$/.test(key)) return own;
  const a = hueOf(`#${key}`);
  let best = own;
  let score = Infinity;
  for (const k of Object.keys(marks)) {
    const b = hueOf(`#${k}`);
    const turn = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h)) / 180;
    const d = turn * Math.min(a.s, b.s) + Math.abs(a.s - b.s);
    if (d < score) {
      score = d;
      best = k;
    }
  }
  return best;
}

export const markFor = (accent: string): number => marks[accentKey(accent)]!;
export const nameFor = (accent: string, light: boolean): number => (light ? namesOnLight : names)[accentKey(accent)]!;
/** The name's width over its height. */
export const NAME_RATIO = brandImages.nameRatio;
