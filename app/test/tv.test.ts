// A TV: its QR codes (lib/qr.ts) and the launcher (app/plugins/android-tv.js, app.json).

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import qrcode from 'qrcode-generator';
import { qrRows } from '@/lib/qr';

const URI = 'https://accounts.example/device?code=430673485';

test('the QR code\'s rows: runs of light then dark that redraw the encoder\'s modules', () => {
  const { size, rows } = qrRows(URI);
  const qr = qrcode(0, 'M');
  qr.addData(URI);
  qr.make();
  assert.equal(size, qr.getModuleCount());
  assert.equal(rows.length, size);
  rows.forEach((runs, r) => {
    assert.equal(runs.reduce((a, b) => a + b, 0), size);
    let c = 0;
    runs.forEach((length, i) => {
      for (let k = 0; k < length; k++, c++) assert.equal(qr.isDark(r, c), i % 2 === 1, `module ${r},${c}`);
    });
  });
  // A finder pattern opens the first row: 7 dark modules.
  assert.deepEqual(rows[0]!.slice(0, 2), [0, 7]);
});

test('the TV\'s launcher: the plugin in app.json, with its two banners', () => {
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as { expo: { plugins: unknown[] } };
  const entry = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === './plugins/android-tv') as [string, { banner: string }] | undefined;
  assert.ok(entry, 'android-tv plugin');
  for (const size of [320, 640]) assert.ok(statSync(new URL(`../${entry[1].banner.replace('./', '')}/tv-banner-${size}.png`, import.meta.url)).size > 1000);
  const plugin = readFileSync(new URL('../plugins/android-tv.js', import.meta.url), 'utf8');
  assert.match(plugin, /LEANBACK_LAUNCHER/);
  assert.match(plugin, /android:banner/);
});
