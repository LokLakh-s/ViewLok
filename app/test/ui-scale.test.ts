// The interface's size (lib/uiScaleRules.ts, asked 02/10/2026): as designed up to 1440p, then in proportion to the
// smaller side (4K ×1.5, 8K ×3); a size chosen for the device; never less room than a small phone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoScale, effectiveScale, readUiScaleChoice, writeUiScaleChoice } from '@/lib/uiScaleRules';
import { memoryStore } from '@/lib/storage';

test('Automatique: the designed size up to 1440p, ultra-wide and portrait screens included; then ×1.5 in 4K, ×3 in 8K', () => {
  assert.equal(autoScale(390, 844), 1, 'a phone');
  assert.equal(autoScale(1920, 1080), 1);
  assert.equal(autoScale(2560, 1440), 1);
  assert.equal(autoScale(3440, 1440), 1, 'an ultra-wide: more columns, not larger');
  assert.equal(autoScale(2160, 3840), 1, 'a 4K screen in portrait: as wide as 1440p is');
  assert.equal(autoScale(3840, 2160), 1.5);
  assert.equal(autoScale(5120, 2880), 2);
  assert.equal(autoScale(7680, 4320), 3);
  assert.equal(autoScale(7680, 2160), 1.5, 'a very wide window: by its height');
});

test('a size chosen for the device replaces Automatique, but never leaves less room than a small phone', () => {
  assert.equal(effectiveScale('auto', 3840, 2160), 1.5);
  assert.equal(effectiveScale(0.75, 3840, 2160), 0.75);
  assert.equal(effectiveScale(2, 1920, 1080), 2);
  assert.equal(effectiveScale(2, 390, 844), 1.22, 'a phone at 200 %: 320 px of room at least');
  assert.equal(effectiveScale(1.5, 300, 500), 1, 'a window narrower than a phone: as designed');
});

test('the choice: kept on the device, Automatique when nothing (or something unknown) is kept', () => {
  const store = memoryStore();
  assert.equal(readUiScaleChoice(store), 'auto');
  writeUiScaleChoice(1.3, store);
  assert.equal(readUiScaleChoice(store), 1.3);
  writeUiScaleChoice('auto', store);
  assert.deepEqual(store.dump(), {});
  store.set('lokview.uiScale', '7');
  assert.equal(readUiScaleChoice(store), 'auto');
});
