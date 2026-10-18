import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { ownLookBody, ownLookFromPrefs, themeFromPrefs } from '@/lib/themePrefs';
import { initialOf } from '@/lib/initial';
import { applyTheme, colors, defaultTheme, isLight, onAccent, overlay, paletteOf, parseTheme, PRESETS, sameTheme, themed } from '@/ui/theme';

test('a theme as saved: a known one, or a valid colour on a dark or light background; anything else is none', () => {
  assert.deepEqual(parseTheme({ preset: 'ocean' }), { preset: 'ocean' });
  assert.deepEqual(parseTheme({ base: 'light', accent: '#FF7A59' }), { base: 'light', accent: '#ff7a59' });
  assert.equal(parseTheme({ preset: 'pink-unicorn' }), null);
  assert.equal(parseTheme({ base: 'grey', accent: '#ff7a59' }), null);
  assert.equal(parseTheme({ base: 'dark', accent: 'red' }), null);
  assert.equal(parseTheme(brand.theme.id), null);
  assert.equal(sameTheme(null, defaultTheme()), true, 'none is the default');
  assert.equal(sameTheme({ base: 'dark', accent: '#12C46A' }, { base: 'dark', accent: '#12c46a' }), true);
});

test('palettes: the brand\'s own by default, the text on the accent that reads best, a light background', () => {
  assert.deepEqual(paletteOf(null), paletteOf({ preset: brand.theme.id }));
  assert.equal(paletteOf(null).bg, brand.theme.bg);
  assert.equal(paletteOf(null).accent, brand.theme.accent);
  assert.equal(onAccent('#12c46a'), '#101014');
  assert.equal(onAccent('#7c6cff'), '#ffffff');
  const light = paletteOf({ base: 'light', accent: '#4d7cff' });
  assert.equal(light.bg, '#f5f5f8');
  assert.equal(light.accent, '#4d7cff');
  for (const p of PRESETS) assert.equal(Object.keys(paletteOf({ preset: p.id })).length, Object.keys(paletteOf(null)).length, p.id);
});

test('a theme applied: the colours change in place, and what is built from them follows', () => {
  const tones = themed(() => ({ ok: colors.accent }));
  applyTheme({ preset: 'light' });
  assert.equal(isLight(), true);
  assert.equal(tones.ok, PRESETS.find((p) => p.id === 'light')!.palette.accent);
  assert.equal(overlay(0.5), `${colors.text}80`);
  applyTheme(null);
  assert.equal(isLight(), false);
  assert.equal(tones.ok, brand.theme.accent);
  assert.deepEqual({ ...tones }, { ok: brand.theme.accent });
});

test('the account\'s choice, read from its display preferences', () => {
  assert.deepEqual(themeFromPrefs({ CustomPrefs: { theme: '{"preset":"rose"}' } }), { preset: 'rose' });
  assert.equal(themeFromPrefs({ CustomPrefs: { theme: 'not json' } }), null);
  assert.equal(themeFromPrefs({ CustomPrefs: {} }), null);
  assert.equal(themeFromPrefs(null), null);
});

test('ViewLok\'s own record (09/12/2026): the language and the sizes per kind of device kept with the theme, what is unset left out', () => {
  const body = ownLookBody({ theme: { preset: 'rose' }, shape: null, font: null, lang: 'en', sizes: { phone: 1.25, tv: 'auto' } });
  assert.deepEqual(body.CustomPrefs, { theme: '{"preset":"rose"}', lang: 'en', sizes: '{"phone":1.25,"tv":"auto"}' });
  assert.deepEqual(ownLookFromPrefs(body), { theme: { preset: 'rose' }, shape: null, font: null, lang: 'en', sizes: { phone: 1.25, tv: 'auto' } });
  // Nothing saved yet, or a record of before: nothing but the theme, no language, no sizes.
  assert.deepEqual(ownLookFromPrefs(null), { theme: null, shape: null, font: null, lang: null, sizes: {} });
  assert.deepEqual(ownLookBody({ theme: null, shape: null, font: null, lang: 'fr', sizes: {} }).CustomPrefs, { lang: 'fr' }, 'a language alone writes no theme');
  // Anything else is none.
  assert.deepEqual(ownLookFromPrefs({ CustomPrefs: { lang: 'de', sizes: '{"phone":-1,"computer":"big","tv":2,"car":1}' } }), { theme: null, shape: null, font: null, lang: null, sizes: { tv: 2 } });
  assert.deepEqual(ownLookFromPrefs({ CustomPrefs: { sizes: 'not json' } }).sizes, {});
});

test('without a photo, the name\'s initial (09/12/2026)', () => {
  assert.equal(initialOf('tom'), 'T');
  assert.equal(initialOf('  élodie'), 'É');
  assert.equal(initialOf(''), '?');
});
