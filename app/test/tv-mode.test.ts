// The TV mode (lib/tvMode.ts): in the desktop app only; by itself in Steam's Game Mode, or as the member chose; the
// choice kept on this computer. Its size (lib/uiScaleRules.ts): as the Android app on a TV, 960 × 540 points.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from '@/lib/storageCore';
import { readTvModeChoice, webTvMode, writeTvModeChoice } from '@/lib/tvMode';
import { autoScale, effectiveScale } from '@/lib/uiScaleRules';

test('the desktop app only; Game Mode by itself, unless the member chose', () => {
  assert.equal(webTvMode('auto', null), false, 'a browser, or the native app (Android TV has its own)');
  assert.equal(webTvMode('on', null), false, 'a browser, even if a choice was left');
  assert.equal(webTvMode('auto', { gameMode: true }), true);
  assert.equal(webTvMode('auto', { gameMode: false }), false);
  assert.equal(webTvMode('on', { gameMode: false }), true);
  assert.equal(webTvMode('off', { gameMode: true }), false);
});

test('the choice kept on this computer; Automatique by default', () => {
  const store = memoryStore();
  assert.equal(readTvModeChoice(store), 'auto');
  writeTvModeChoice('on', store);
  assert.equal(readTvModeChoice(store), 'on');
  writeTvModeChoice('off', store);
  assert.equal(readTvModeChoice(store), 'off');
  writeTvModeChoice('auto', store);
  assert.equal(store.get('lokview.tvMode'), null);
  store.set('lokview.tvMode', 'maybe');
  assert.equal(readTvModeChoice(store), 'auto');
});

test('the TV mode\'s size: 1080p ×2, a Steam Deck\'s screen ×1.33, 4K ×4; the desktop\'s unchanged', () => {
  assert.equal(autoScale(1920, 1080, true), 2);
  assert.equal(autoScale(1280, 800, true), 1.33);
  assert.equal(autoScale(3840, 2160, true), 4);
  assert.equal(autoScale(1920, 1080), 1);
  assert.equal(effectiveScale('auto', 1920, 1080, true), 2);
  assert.equal(effectiveScale(1.5, 1920, 1080, true), 1.5, 'a size chosen stays');
});
