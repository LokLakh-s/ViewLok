// Réglages › Manette (lib/padSettings.ts, 08/12/2026): which input does what, an input given to another action swapped
// rather than lost, the stored bindings checked, the buttons' style by the controller's maker.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionOf, assignInput, DEFAULT_BINDINGS, parseBindings, styleOfPad, type PadBindings } from '@/lib/padSettings';

const defaults = (): PadBindings => parseBindings(null);

test('by default: the cross and the left stick move, A B X Y, the right stick the volume, its click the sound', () => {
  const b = defaults();
  assert.equal(actionOf('dpadUp', b), 'up');
  assert.equal(actionOf('lsLeft', b), 'left');
  assert.equal(actionOf('a', b), 'ok');
  assert.equal(actionOf('b', b), 'back');
  assert.equal(actionOf('rsUp', b), 'volumeUp');
  assert.equal(actionOf('rsDown', b), 'volumeDown');
  assert.equal(actionOf('r3', b), 'mute');
  assert.equal(actionOf('view', b), null);
});

test('a free input: the action\'s first one replaced', () => {
  const b = assignInput(defaults(), 'mute', 'view');
  assert.deepEqual(b.mute, ['view']);
  assert.equal(actionOf('r3', b), null);
});

test('an input another action had: the two swap, never an action left without one', () => {
  const b = assignInput(defaults(), 'ok', 'b');
  assert.deepEqual(b.ok, ['b']);
  assert.deepEqual(b.back, ['a']);
  const moves = assignInput(defaults(), 'up', 'lsDown');
  assert.deepEqual(moves.up, ['lsDown', 'lsUp']);
  assert.deepEqual(moves.down, ['dpadDown'], 'down keeps its cross: not empty, nothing given');
});

test('an input already the action\'s: first, nothing else changes', () => {
  const b = assignInput(defaults(), 'up', 'lsUp');
  assert.deepEqual(b.up, ['lsUp', 'dpadUp']);
  assert.deepEqual(b.down, DEFAULT_BINDINGS.down);
});

test('stored bindings: kept, an unknown input dropped, an input twice kept once, an empty action as by default', () => {
  const stored = JSON.stringify({ ok: ['b'], back: ['a'], mute: ['nope'], more: ['b'] });
  const b = parseBindings(stored);
  assert.deepEqual(b.ok, ['b']);
  assert.deepEqual(b.back, ['a']);
  assert.deepEqual(b.mute, ['r3'], 'nothing known left: the default');
  assert.deepEqual(b.more, ['x'], 'B already taken: the default');
  assert.deepEqual(parseBindings('not json'), defaults());
});

test('the style: Sony\'s and Nintendo\'s by their maker, Xbox otherwise (a Steam Deck)', () => {
  assert.equal(styleOfPad({ id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', buttons: [], axes: [] }), 'playstation');
  assert.equal(styleOfPad({ id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', buttons: [], axes: [] }), 'nintendo');
  assert.equal(styleOfPad({ id: 'Steam Virtual Gamepad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)', buttons: [], axes: [] }), 'xbox');
  assert.equal(styleOfPad(null), 'xbox');
});
