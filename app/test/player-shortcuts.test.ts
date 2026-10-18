import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  commandForKey, commandForWheel, DEFAULT_SKIP_LENGTHS, frameSeconds, keyLetter, nextChapterStart, PLAYBACK_RATES,
  previousChapterStart, skipLengthsFrom, steppedRate, type KeyInput,
} from '@/lib/playback/shortcuts';
import { steppedVolume, volumeLevel, volumeOfLevel } from '@/lib/playback/volume';

const key = (k: string, code: string, o: Partial<KeyInput> = {}): KeyInput => ({ key: k, code, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...o });
const kind = (e: KeyInput) => commandForKey(e)?.kind ?? null;

test('commandForKey: jellyfin-web 12.1\'s keys', () => {
  assert.equal(kind(key(' ', 'Space')), 'togglePlay');
  assert.equal(kind(key('k', 'KeyK')), 'togglePlay');
  assert.equal(kind(key('j', 'KeyJ')), 'rewind');
  assert.equal(kind(key('ArrowLeft', 'ArrowLeft')), 'rewind');
  assert.equal(kind(key('l', 'KeyL')), 'fastForward');
  assert.equal(kind(key('ArrowRight', 'ArrowRight')), 'fastForward');
  assert.deepEqual(commandForKey(key('ArrowUp', 'ArrowUp')), { kind: 'volume', steps: 1 });
  assert.deepEqual(commandForKey(key('ArrowDown', 'ArrowDown')), { kind: 'volume', steps: -1 });
  assert.equal(kind(key('f', 'KeyF')), 'fullscreen');
  assert.equal(kind(key('m', 'KeyM')), 'mute');
  assert.deepEqual(commandForKey(key('Home', 'Home')), { kind: 'seekPercent', percent: 0 });
  assert.deepEqual(commandForKey(key('End', 'End')), { kind: 'seekPercent', percent: 100 });
  assert.equal(kind(key('PageUp', 'PageUp')), 'nextChapter');
  assert.equal(kind(key('PageDown', 'PageDown')), 'previousChapter');
  assert.equal(kind(key('P', 'KeyP', { shiftKey: true })), 'previousEpisode');
  assert.equal(kind(key('N', 'KeyN', { shiftKey: true })), 'nextEpisode');
  // A remote's channel keys: the next or previous channel (live TV), episode otherwise.
  assert.equal(kind(key('ChannelUp', '')), 'nextEpisode');
  assert.equal(kind(key('ChannelDown', '')), 'previousEpisode');
  assert.deepEqual(commandForKey(key('g', 'KeyG')), { kind: 'subtitleOffset', seconds: -0.1 });
  assert.deepEqual(commandForKey(key('h', 'KeyH')), { kind: 'subtitleOffset', seconds: 0.1 });
  assert.equal(kind(key('Enter', 'Enter')), 'showControls');
  assert.equal(kind(key('Escape', 'Escape')), 'escape');
  // Upper case (Caps Lock) is the same letter.
  assert.equal(kind(key('K', 'KeyK')), 'togglePlay');
});

test('commandForKey: digits are tenths of the video, by their place (no Shift needed on a French keyboard)', () => {
  assert.deepEqual(commandForKey(key('3', 'Digit3')), { kind: 'seekPercent', percent: 30 });
  assert.deepEqual(commandForKey(key('"', 'Digit3')), { kind: 'seekPercent', percent: 30 });
  assert.deepEqual(commandForKey(key('0', 'Digit0', { shiftKey: true })), { kind: 'seekPercent', percent: 0 });
  assert.deepEqual(commandForKey(key('9', 'Numpad9')), { kind: 'seekPercent', percent: 90 });
});

test('commandForKey: "," and "." step a picture, with Shift the speed; by their place', () => {
  assert.deepEqual(commandForKey(key(',', 'Comma')), { kind: 'frame', frames: -1 });
  assert.deepEqual(commandForKey(key('.', 'Period')), { kind: 'frame', frames: 1 });
  assert.deepEqual(commandForKey(key('<', 'Comma', { shiftKey: true })), { kind: 'rate', steps: -1 });
  assert.deepEqual(commandForKey(key('>', 'Period', { shiftKey: true })), { kind: 'rate', steps: 1 });
  // A French keyboard: ";" and ":" sit there; its "," key (KeyM's place) does nothing.
  assert.deepEqual(commandForKey(key(';', 'Comma')), { kind: 'frame', frames: -1 });
  assert.deepEqual(commandForKey(key(':', 'Period')), { kind: 'frame', frames: 1 });
  assert.equal(kind(key(',', 'KeyM')), null);
});

test('commandForKey: the letter printed on the key; its place only for another alphabet', () => {
  // French keyboard: M is where QWERTY has ";".
  assert.equal(kind(key('m', 'Semicolon')), 'mute');
  // Russian layout: "ь" on the M key, "л" on the K key.
  assert.equal(kind(key('ь', 'KeyM')), 'mute');
  assert.equal(kind(key('л', 'KeyK')), 'togglePlay');
  assert.equal(keyLetter({ key: '!', code: 'Digit1' }), null);
  assert.equal(keyLetter({ key: 'é', code: 'Digit2' }), null);
});

test('commandForKey: Ctrl, Alt or Meta leave the key to the browser; Shift turns most keys off', () => {
  assert.equal(kind(key('f', 'KeyF', { ctrlKey: true })), null);
  assert.equal(kind(key('ArrowLeft', 'ArrowLeft', { altKey: true })), null);
  assert.equal(kind(key('k', 'KeyK', { metaKey: true })), null);
  assert.equal(kind(key('K', 'KeyK', { shiftKey: true })), null);
  assert.equal(kind(key('ArrowUp', 'ArrowUp', { shiftKey: true })), null);
  assert.equal(kind(key('PageUp', 'PageUp', { shiftKey: true })), null);
  assert.equal(kind(key('Tab', 'Tab')), null);
  assert.equal(kind(key('x', 'KeyX')), null);
  // Space and Escape whatever Shift does.
  assert.equal(kind(key(' ', 'Space', { shiftKey: true })), 'togglePlay');
});

test('commandForWheel: up raises the volume, down lowers it, sideways nothing', () => {
  assert.deepEqual(commandForWheel(-100), { kind: 'volume', steps: 1 });
  assert.deepEqual(commandForWheel(3), { kind: 'volume', steps: -1 });
  assert.equal(commandForWheel(0), null);
});

test('volume: a 0–100 level, the element\'s volume its cube; 2 points a step', () => {
  assert.equal(volumeLevel(1), 100);
  assert.equal(volumeLevel(0), 0);
  assert.equal(volumeLevel(0.125), 50);
  assert.equal(volumeOfLevel(50), 0.125);
  assert.equal(volumeOfLevel(120), 1);
  assert.equal(volumeLevel(steppedVolume(1, -1)), 98);
  assert.equal(volumeLevel(steppedVolume(0.125, 1)), 52);
  assert.equal(steppedVolume(1, 1), 1);
  assert.equal(steppedVolume(0, -1), 0);
  // Fifty steps from silence to full.
  let v = 0;
  for (let i = 0; i < 50; i++) v = steppedVolume(v, 1);
  assert.equal(v, 1);
});

test('steppedRate: jellyfin-web\'s speeds, 0.5 to 4, held at both ends', () => {
  assert.deepEqual([...PLAYBACK_RATES], [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4]);
  assert.equal(steppedRate(1, 1), 1.25);
  assert.equal(steppedRate(1, -1), 0.75);
  assert.equal(steppedRate(4, 1), 4);
  assert.equal(steppedRate(0.5, -1), 0.5);
  assert.equal(steppedRate(1.1, 1), 1.25);
});

test('skipLengthsFrom: the member\'s jellyfin-web lengths, 10 s back and 30 s on otherwise', () => {
  assert.deepEqual(skipLengthsFrom(null), DEFAULT_SKIP_LENGTHS);
  assert.deepEqual(skipLengthsFrom({ skipBackLength: '10000', skipForwardLength: '30000' }), { back: 10, forward: 30 });
  assert.deepEqual(skipLengthsFrom({ skipBackLength: '5000', skipForwardLength: '15000' }), { back: 5, forward: 15 });
  assert.deepEqual(skipLengthsFrom({ skipBackLength: '', skipForwardLength: 'x' }), { back: 10, forward: 30 });
  assert.deepEqual(skipLengthsFrom({ skipBackLength: '0' }), { back: 10, forward: 30 });
});

test('frameSeconds: the video\'s frame rate, 24 without one', () => {
  assert.equal(frameSeconds(25), 0.04);
  assert.equal(frameSeconds(null), 1 / 24);
  assert.equal(frameSeconds(0), 1 / 24);
});

test('chapters: the next start after here; the previous one at least 10 s back, never before the start', () => {
  const s = 10_000_000;
  const chapters = [{ StartPositionTicks: 0 }, { StartPositionTicks: 300 * s }, { StartPositionTicks: 900 * s }];
  assert.equal(nextChapterStart(chapters, 0), 300);
  assert.equal(nextChapterStart(chapters, 300), 900);
  assert.equal(nextChapterStart(chapters, 950), null);
  assert.equal(nextChapterStart(undefined, 10), null);
  // In the middle of a chapter: its start; in its first 10 s: the one before.
  assert.equal(previousChapterStart(chapters, 500), 300);
  assert.equal(previousChapterStart(chapters, 305), 0);
  assert.equal(previousChapterStart(chapters, 4), 0);
  assert.equal(previousChapterStart([], 500), null);
  // A first chapter after the start: nothing before it.
  assert.equal(previousChapterStart([{ StartPositionTicks: 60 * s }], 30), null);
});
