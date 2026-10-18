// The controller in the TV mode (lib/gamepad.ts): the standard layout's buttons, the triggers pulled halfway, the sticks
// inside their cone and held until back near the middle (their spring's swing ignored); a press once, a held move,
// trigger or right stick again after 400 ms then every 120 ms; only the standard pads, and Steam Input's alone when it
// is there (a Steam Deck's first test, 06/12/2026), save beside it a pad Steam does not relay; the Wii U Pro Controller's
// own order (12/12/2026).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPadReader, heldButtons, padMaker, sortPads, stickLean, type PadState } from '@/lib/gamepad';

/** A pad with these buttons pressed (by index) and these axes. */
function pad(pressed: number[] = [], axes: number[] = [0, 0, 0, 0], values: Record<number, number> = {}, id?: string, mapping = 'standard'): PadState {
  return {
    id, mapping,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: values[i] ?? (pressed.includes(i) ? 1 : 0) })),
    axes,
  };
}

const STEAM = 'Steam Virtual Gamepad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)';
const DECK = 'Steam Deck (STANDARD GAMEPAD Vendor: 28de Product: 1205)';

test('the standard layout: A B X Y, bumpers, triggers, View, Menu, the sticks\' clicks, the cross', () => {
  assert.deepEqual([...heldButtons(pad([0, 1, 2, 3, 4, 5, 8, 9, 10, 11]))].sort(), ['a', 'b', 'l1', 'l3', 'menu', 'r1', 'r3', 'view', 'x', 'y']);
  assert.deepEqual([...heldButtons(pad([12, 13, 14, 15]))].sort(), ['dpadDown', 'dpadLeft', 'dpadRight', 'dpadUp']);
  assert.deepEqual([...heldButtons(pad([16]))], [], 'the guide button: Steam\'s');
});

test('the triggers count past halfway', () => {
  assert.deepEqual([...heldButtons(pad([], undefined, { 6: 0.3, 7: 0.8 }))], ['r2']);
});

test('a stick: past 55 %, inside its cone; held until back under 30 %, whatever its way meanwhile', () => {
  assert.equal(stickLean(0.9, 0.2, null), 'Right');
  assert.equal(stickLean(0.2, 0.8, null), 'Down');
  assert.equal(stickLean(0.3, -0.4, null), null, 'not far enough');
  assert.equal(stickLean(-0.6, 0.7, null), null, 'near a diagonal: nothing (a down taken as a side, 06/12/2026)');
  assert.equal(stickLean(0.5, 0.6, 'Down'), 'Down', 'drifting while held: still down');
  assert.equal(stickLean(0.2, 0.1, 'Down'), null, 'back near the middle: let go');
});

test('a press once; a held move again after 400 ms, then every 120 ms; A held, once', () => {
  let t = 0;
  const read = createPadReader(() => t);
  assert.deepEqual(read([pad([13, 0])]), ['a', 'dpadDown']);
  t = 300; assert.deepEqual(read([pad([13, 0])]), []);
  t = 400; assert.deepEqual(read([pad([13, 0])]), ['dpadDown']);
  t = 450; assert.deepEqual(read([pad([13, 0])]), []);
  t = 520; assert.deepEqual(read([pad([13, 0])]), ['dpadDown']);
  assert.deepEqual(read.held().sort(), ['a', 'dpadDown']);
  t = 600; assert.deepEqual(read([pad([])]), []);
  t = 610; assert.deepEqual(read([pad([13])]), ['dpadDown'], 'let go and pressed again: at once');
});

test('the sticks: the left one\'s ways, the right one\'s (held: again, the volume); the spring\'s swing back is no press', () => {
  let t = 0;
  const read = createPadReader(() => t);
  assert.deepEqual(read([pad([], [0, 0.9, 0, 0])]), ['lsDown']);
  t = 50; assert.deepEqual(read([pad([], [0, 0, 0, 0])]), []);
  t = 80; assert.deepEqual(read([pad([], [0, -0.6, 0, 0])]), [], 'the spring overshooting up');
  t = 400; assert.deepEqual(read([pad([], [0, 0, 0, 0])]), []);
  t = 500; assert.deepEqual(read([pad([], [0, -0.9, 0, 0])]), ['lsUp'], 'up on purpose, later');
  t = 600; assert.deepEqual(read([pad([], [0, 0, 0, -0.9])]), ['rsUp']);
  t = 1000; assert.deepEqual(read([pad([], [0, 0, 0, -0.9])]), ['rsUp']);
});

test('the pads read: the standard ones; Steam Input\'s alone when it is there', () => {
  const raw = pad([1], undefined, {}, 'Some pad (Vendor: 1234 Product: 5678)', '');
  assert.deepEqual(sortPads([pad([], undefined, {}, DECK), null, raw]).map((p) => p.use), ['used', 'notStandard']);
  assert.deepEqual(sortPads([pad([], undefined, {}, DECK), pad([], undefined, {}, STEAM)]).map((p) => p.use), ['steamInputInstead', 'used']);
  let t = 0;
  const read = createPadReader(() => t);
  assert.deepEqual(read([raw]), [], 'its buttons in an unknown order: not read');
  t = 16; assert.deepEqual(read([pad([14], undefined, {}, DECK), pad([15], undefined, {}, STEAM)]), ['dpadRight'], 'Steam Input\'s layout, not the raw Deck\'s');
});

const WIIU = 'Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)';

test('a Wii U Pro Controller (no layout in Chromium): its buttons in the standard places (12/12/2026)', () => {
  const press = (raw: number) => [...heldButtons(sortPads([pad([raw], undefined, {}, WIIU, '')])[0]!.pad)];
  // Linux's codes in order: south, east, north, west, L, R, ZL, ZR, minus, plus, home, the sticks' clicks, the cross.
  assert.deepEqual(Array.from({ length: 17 }, (_, i) => press(i)[0] ?? null),
    ['a', 'b', 'y', 'x', 'l1', 'r1', 'l2', 'r2', 'view', 'menu', null, 'l3', 'r3', 'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight']);
  let t = 0;
  const read = createPadReader(() => t);
  assert.deepEqual(read([pad([13], [0, 0, 0, 0.9], {}, WIIU, '')]), ['dpadUp', 'rsDown']);
  assert.equal(read.acting()?.pad.id, WIIU);
});

test('beside Steam Input\'s pad: one Steam does not relay is read too, from its first press, both at once; back after it left', () => {
  let t = 0;
  const read = createPadReader(() => t);
  const wii = (...b: number[]) => pad(b, undefined, {}, WIIU, '');
  const steam = (...b: number[]) => pad(b, undefined, {}, STEAM);
  assert.deepEqual(read([steam(), wii()]), []);
  assert.deepEqual(read.pads().map((p) => p.use), ['used', 'steamInputInstead']);
  t = 16; assert.deepEqual(read([steam(), wii(0)]), [], 'whether Steam gives it too is waited for');
  t = 150; assert.deepEqual(read([steam(), wii(0)]), ['a'], 'it does not: read');
  assert.equal(read.acting()?.pad.id, WIIU);
  t = 300; assert.deepEqual(read([steam(), wii()]), []);
  t = 320; assert.deepEqual(read([steam(1), wii(16)]).sort(), ['b', 'dpadRight'], 'the two at the same time');
  t = 400; assert.deepEqual(read([steam(), null]), [], 'its battery gone: Steam\'s goes on');
  t = 500; assert.deepEqual(read([steam(13)]), ['dpadDown']);
  t = 600; assert.deepEqual(read([steam(), wii(1)]), []);
  t = 720; assert.deepEqual(read([steam(), wii(1)]), ['b'], 'back, read again');
});

test('beside Steam Input\'s pad: one it relays stays aside, one press is one, whatever Steam makes of its buttons', () => {
  let t = 0;
  const read = createPadReader(() => t);
  const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
  const xbox = (...b: number[]) => pad(b, undefined, {}, XBOX);
  const steam = (...b: number[]) => pad(b, undefined, {}, STEAM);
  read([steam(), xbox()]);
  // Steam's layout swaps A and B: its word only.
  t = 100; assert.deepEqual(read([steam(), xbox(0)]), []);
  t = 116; assert.deepEqual(read([steam(1), xbox(0)]), ['b']);
  t = 400; assert.deepEqual(read([steam(1), xbox(0)]), [], 'held: nothing more');
  t = 500; read([steam(), xbox()]);
  // A button Steam gives to nothing, twice: still aside.
  for (const at of [1000, 2000]) {
    t = at; assert.deepEqual(read([steam(), xbox(4)]), []);
    t = at + 200; assert.deepEqual(read([steam(), xbox(4)]), []);
    t = at + 300; read([steam(), xbox()]);
  }
  t = 3000; assert.deepEqual(read([steam(2), xbox(2)]), ['x']);
  assert.deepEqual(read.pads().map((p) => p.use), ['used', 'steamInputInstead']);
  // Taken for one Steam does not relay (three such presses in a row): aside again once Steam is seen to give it.
  for (const at of [4000, 5000, 6000]) { t = at; read([steam(), xbox()]); t = at + 100; read([steam(), xbox(4)]); t = at + 300; read([steam(), xbox(4)]); }
  assert.deepEqual(read.pads().map((p) => p.use), ['used', 'used']);
  for (const at of [7000, 8000, 9000]) { t = at; read([steam(), xbox()]); t = at + 100; read([steam(0), xbox(0)]); }
  assert.deepEqual(read.pads().map((p) => p.use), ['used', 'steamInputInstead']);
});

test('the Deck\'s own controls, raw, are never read beside Steam\'s', () => {
  let t = 0;
  const read = createPadReader(() => t);
  for (t = 0; t < 5000; t += 200) assert.deepEqual(read([pad(t % 400 ? [0] : [], undefined, {}, DECK), pad([], undefined, {}, STEAM)]), []);
});

test('two pads: either one\'s press; no pad: nothing', () => {
  let t = 0;
  const read = createPadReader(() => t);
  assert.deepEqual(read([null, pad([1])]), ['b']);
  t = 16; assert.deepEqual(read([]), []);
});

test('a pad\'s id: its maker and its name', () => {
  assert.deepEqual(padMaker(STEAM), { vendor: '28de', product: '11ff', name: 'Steam Virtual Gamepad' });
  assert.deepEqual(padMaker('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), { vendor: null, product: null, name: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)' });
});
