// Moving with the arrows in the TV mode (lib/tvNav.ts): Android's rule on a TV - that way, across from it first, then
// the nearest - on the shapes ViewLok's pages have: a column on the left, rows of posters, a short row below a long one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstIn, nextIn, type Box } from '@/lib/tvNav';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });

// The sidebar's entries (x 0-200), then two rows of posters (x from 240, 160 wide, 16 apart); the second row shorter.
const sidebar = [box(0, 100, 200, 40), box(0, 150, 200, 40), box(0, 200, 200, 40), box(0, 600, 200, 40)];
const row1 = [0, 1, 2, 3, 4].map((i) => box(240 + i * 176, 100, 160, 240));
const row2 = [0, 1].map((i) => box(240 + i * 176, 400, 160, 240));
const page = [...sidebar, ...row1, ...row2];
const at = (b: Box) => page.indexOf(b);

test('along a row: the next poster, either way; none past the end', () => {
  assert.equal(nextIn(row1[1]!, page, 'right'), at(row1[2]!));
  assert.equal(nextIn(row1[1]!, page, 'left'), at(row1[0]!));
  assert.equal(nextIn(row1[4]!, page, 'right'), -1);
});

test('from the first poster, left: the sidebar\'s entry across from its middle', () => {
  // The poster runs from 100 to 340: its middle (220) is the third entry's.
  assert.equal(nextIn(row1[0]!, page, 'left'), at(sidebar[2]!));
});

test('down: the poster below; below a longer row, the nearest one of the shorter row', () => {
  assert.equal(nextIn(row1[1]!, page, 'down'), at(row2[1]!));
  assert.equal(nextIn(row1[4]!, page, 'down'), at(row2[1]!));
});

test('up and down in the sidebar stay in it; right leaves it for the row across', () => {
  assert.equal(nextIn(sidebar[0]!, page, 'down'), at(sidebar[1]!));
  assert.equal(nextIn(sidebar[1]!, page, 'up'), at(sidebar[0]!));
  assert.equal(nextIn(sidebar[0]!, page, 'up'), -1);
  assert.equal(nextIn(sidebar[0]!, page, 'right'), at(row1[0]!));
});

test('across from it beats off to the side; off to the side wins when wholly nearer (Android\'s rule)', () => {
  const from = box(300, 100, 200, 40);
  const aside = box(600, 160, 40, 40);
  // A small one under it, before the far edge of the one aside: it wins.
  assert.equal(nextIn(from, [aside, box(350, 180, 40, 40)], 'down'), 1);
  // Far below, past the one aside: the one aside, wholly nearer, wins.
  assert.equal(nextIn(from, [aside, box(350, 300, 40, 40)], 'down'), 0);
});

test('a button inside a card is not reached with the arrows (the controller\'s X opens it)', () => {
  const card = box(240, 100, 160, 240);
  const more = box(360, 110, 32, 32);
  assert.equal(nextIn(card, [card, more], 'right'), -1);
  assert.equal(nextIn(more, [card, more], 'left'), -1);
});

test('where to start: the top left one, in reading order', () => {
  assert.equal(firstIn([box(500, 100, 10, 10), box(200, 103, 10, 10), box(900, 50, 10, 10)]), 2);
  assert.equal(firstIn([box(500, 100, 10, 10), box(200, 103, 10, 10)]), 1, 'the same row: the left one');
  assert.equal(firstIn([]), -1);
});
