// The app's brand (src/brand/): ViewLok's images, the name filled in the texts and written in none of them. ViewLok's:
// test/private/brand.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { brand } from '@/brand';
import { viewLok } from '@/brand/viewlok';
import { setLang, t } from '@/i18n';
import { deviceIcon, deviceKind } from '@/lib/jellyfin/server/devices';
import { ACCENTS, onAccent, PRESETS } from '@/ui/theme';
import { at, checkImages } from './brandImages';

test('the brand\'s theme comes first, its colour is among those offered', () => {
  assert.equal(PRESETS[0]!.id, brand.theme.id);
  assert.equal(PRESETS[0]!.palette.accent, brand.theme.accent);
  assert.ok(ACCENTS.includes(brand.theme.accent));
  assert.equal(onAccent(viewLok.theme.accent), '#101014', 'dark text reads on ViewLok\'s teal');
});

test('ViewLok: an image for every colour the app offers, none missing on disk', () => {
  // Its files at fixed paths wait in scripts/public/files/ until the export puts them in place.
  const waiting = '../scripts/public/files/app/public';
  checkImages('src/brand/viewlok', viewLok, existsSync(at(waiting)) ? waiting : 'public');
});

test('the texts: the app\'s name filled, with parameters or without', () => {
  for (const lang of ['en', 'fr'] as const) {
    setLang(lang);
    assert.equal(t('search.modes.libraryShort'), brand.name);
    assert.equal(t('prefs.version', { version: '1.2.3' }), `${brand.name} 1.2.3`);
  }
});

test('no core text writes a brand\'s name out: {brand}', () => {
  for (const lang of ['fr', 'en']) {
    for (const file of readdirSync(at(`src/i18n/${lang}`))) {
      const code = readFileSync(at(`src/i18n/${lang}/${file}`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      assert.doesNotMatch(code, /(?<![A-Za-z])(ViewLok|ViewLok)(?![A-Za-z])/, `${lang}/${file}`);
    }
  }
});

test('Appareils: the brand\'s own apps and its server, by the name they give Jellyfin', () => {
  assert.equal(deviceKind({ AppName: brand.name }), 'lokview');
  assert.equal(deviceIcon({ AppName: `${brand.name} server`, Name: `${brand.name} server` }), 'server-outline');
  assert.equal(deviceIcon({ AppName: brand.name, Name: 'Firefox (Linux)' }), 'globe-outline');
});
