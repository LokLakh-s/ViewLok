// The controllers' numbers and batteries (lib/padStatus.ts): the numbers kept and taken again, each battery given to its
// controller, Steam Input's pads traced to theirs, and when the desktop app is asked.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sortPads, type PadState } from '../src/lib/gamepad';
import { createPadNumbers, createPadStatus, padStatuses, shownPad, type ControllersInfo } from '../src/lib/padStatus';

const pad = (id: string, mapping = 'standard'): PadState => ({ id, mapping, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
const WIIU = 'Nintendo Wii Remote Pro Controller (Vendor: 057e Product: 0330)';
const DUALSENSE = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const steamPad = (slot: number) => `Microsoft X-Box 360 pad ${slot} (STANDARD GAMEPAD Vendor: 28de Product: 11ff)`;
const battery = (vendor: string, product: string, level: number, more = {}) => ({ vendor, product, level, exact: true, charging: false, ...more });

test('the numbers: the lowest free one, kept while there, taken again on coming back unless another has it', () => {
  const number = createPadNumbers();
  const of = (...ids: string[]) => Object.fromEntries(number(ids.map((id) => ({ key: id, id: id.split('|')[1]! }))).map((p) => [p.key, p.number]));
  assert.deepEqual(of('0|a', '1|b', '2|c'), { '0|a': 1, '1|b': 2, '2|c': 3 });
  assert.deepEqual(of('1|b', '2|c'), { '1|b': 2, '2|c': 3 }, 'the first gone: the others keep theirs');
  assert.deepEqual(of('1|b'), { '1|b': 2 });
  assert.deepEqual(of('0|c', '1|b'), { '0|c': 3, '1|b': 2 }, 'back in another place: its number again, the others\' order kept');
  assert.deepEqual(of('0|c', '1|b', '2|d'), { '0|c': 3, '1|b': 2, '2|d': 1 }, 'a new one: the lowest free');
  assert.deepEqual(of('0|c', '1|b', '2|d', '3|a'), { '0|c': 3, '1|b': 2, '2|d': 1, '3|a': 4 }, 'its number taken meanwhile');
});

/** The statuses of pads given in order, the desktop app saying `info`. */
const statuses = (ids: string[], info: ControllersInfo | null, inHand = -1) => {
  const pads = sortPads(ids.map((id) => pad(id)));
  return padStatuses(pads, pads.map((p, i) => ({ key: p.key, number: i + 1 })), info, inHand < 0 ? null : pads[inHand]!.key);
};
const levels = (ids: string[], info: ControllersInfo | null) => statuses(ids, info).map((s) => s.battery?.level ?? null);

test('the batteries: by maker and product; two of one model in the order they came; none rather than another\'s', () => {
  const info = { batteries: [battery('054c', '0ce6', 45, { charging: true }), battery('057e', '0330', 78), battery('046d', 'c52b', 10)], steam: [] };
  const both = statuses([WIIU, DUALSENSE], info, 1);
  assert.deepEqual(both.map((s) => [s.name, s.battery?.level, s.battery?.charging, s.inHand]), [
    ['Nintendo Wii Remote Pro Controller', 78, false, false], ['DualSense Wireless Controller', 45, true, true]]);
  assert.deepEqual(levels([WIIU, WIIU], { batteries: [battery('057e', '0330', 80), battery('057e', '0330', 20)], steam: [] }), [80, 20]);
  assert.deepEqual(levels([WIIU, WIIU], { batteries: [battery('057e', '0330', 80)], steam: [] }), [null, null], 'whose it is is not known');
  assert.deepEqual(levels([WIIU], null), [null]);
});

test('Steam Input\'s pads: the controllers they stand for, as Steam says; without its word, none', () => {
  const batteries = [battery('057e', '0330', 60)];
  const steam = [{ slot: 0, vendor: '28de', product: '1205', name: 'Steam Deck Controller' }, { slot: 1, vendor: '057e', product: '0330', name: 'Wii U Pro' }];
  const s = statuses([steamPad(0), steamPad(1)], { batteries, steam });
  assert.deepEqual(s.map((p) => [p.name, p.battery?.level ?? null]), [['Steam Deck Controller', null], ['Wii U Pro', 60]]);
  assert.deepEqual(levels([steamPad(0), steamPad(1)], { batteries, steam: [] }), [null, null]);
});

test('what is shown: the one in hand; nothing for one alone without a battery (the Deck\'s own controls)', () => {
  assert.equal(shownPad([]), null);
  assert.equal(shownPad(statuses([steamPad(0)], null, 0)), null);
  assert.equal(shownPad(statuses([steamPad(0), WIIU], null))?.number, 1);
  assert.equal(shownPad(statuses([DUALSENSE, WIIU], null, 1))?.number, 2);
  assert.equal(shownPad(statuses([WIIU], { batteries: [battery('057e', '0330', 9)], steam: [] }, 0))?.battery?.level, 9);
});

test('the desktop app asked: at once, every 2 s for a while after a controller comes, then each minute; never without one', async () => {
  let t = 0;
  let asked = 0;
  let told = 0;
  const s = createPadStatus(async () => { asked++; return { batteries: [battery('057e', '0330', 100 - asked)], steam: [] }; }, () => t);
  s.subscribe(() => { told++; });
  const wii = sortPads([pad(WIIU)]);
  const run = async (until: number, pads = wii) => { for (; t < until; t += 100) { s.note(pads, pads[0]?.key ?? null); await new Promise((r) => setImmediate(r)); } };
  await run(1000, []);
  assert.deepEqual([asked, told], [0, 0]);
  await run(1100);
  assert.equal(asked, 1);
  assert.equal(s.get()[0]?.battery?.level, 99);
  await run(11_000);
  assert.equal(asked, 5, 'at 0, 2, 4, 6, 8 s');
  await run(60_000);
  assert.equal(asked, 5);
  await run(72_000);
  assert.equal(asked, 6);
  assert.equal(s.get()[0]?.battery?.level, 94);
  const same = s.get();
  await run(73_000);
  assert.equal(s.get(), same, 'nothing new: nothing drawn again');
  s.note([], null);
  assert.deepEqual(s.get(), [], 'gone');
});

test('no answer from the desktop app (Windows, a Mac, a browser): nothing is numbered nor shown', () => {
  const s = createPadStatus(null, () => 0);
  s.note(sortPads([pad(WIIU), pad(DUALSENSE)]), null);
  assert.deepEqual(s.get(), []);
});
