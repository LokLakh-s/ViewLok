// A brand's images (src/brand/types.ts): Metro reads them (require), not the unit tests - their tables as text.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { brand } from '@/brand';
import type { Brand } from '@/brand/types';
import { ACCENTS, PRESETS } from '@/ui/theme';

export const at = (path: string) => new URL(`../${path}`, import.meta.url);

/**
 * The brand of `folder` has the mark and the name in its two inks for every colour the app would offer under it, all on
 * disk, and the browser tab's icons under `site`.
 */
export function checkImages(folder: string, { theme }: Brand, site: string): void {
  // The colours offered, this app's own ones replaced by the brand's.
  const own = (hex: string) => (hex === brand.theme.accent ? theme.accent : hex === brand.theme.accentOnLight ? theme.accentOnLight : hex);
  const keys = [...new Set([...ACCENTS, ...PRESETS.map((p) => p.palette.accent)].map((a) => own(a).slice(1)))].sort();
  const table = readFileSync(at(`${folder}/images.ts`), 'utf8');
  assert.ok(table.includes(`own: '${theme.accent.slice(1)}'`), 'its own colour');
  const rows = [...table.matchAll(/'([0-9a-f]{6})': require\('\.\/(images\/[^']+)'\)/g)];
  for (const [, , path] of rows) assert.ok(existsSync(at(`${folder}/${path}`)), path);
  assert.deepEqual([...new Set(rows.map((m) => m[1]!))].sort(), keys);
  assert.equal(rows.length, 3 * keys.length, 'the mark, the name in its two inks');
  for (const key of keys) assert.ok(existsSync(at(`${site}/favicons/${key}.png`)), `the tab's icon ${key}`);
}
