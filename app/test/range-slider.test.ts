// The filters' two-thumb slider (ui/jellycrowd/filters/rangeSliderMath.ts): the arithmetic its web and Android versions share.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearerThumb, nudged, percentOf, placeThumb, snapValue, valueAtRatio } from '@/ui/jellycrowd/filters/rangeSliderMath';

const years = { min: 1900, max: 2026, step: 1 };
const rating = { min: 0, max: 10, step: 0.5 };

test('values: whole steps within the track, free of float dust; a point of the track and its share', () => {
  assert.equal(snapValue(7.3, rating), 7.5);
  assert.equal(snapValue(0.1 + 0.2, { min: 0, max: 1, step: 0.1 }), 0.3);
  assert.equal(snapValue(-3, rating), 0);
  assert.equal(snapValue(42, rating), 10);
  assert.equal(valueAtRatio(0.5, years), 1963);
  assert.equal(valueAtRatio(-0.2, years), 1900, 'left of the track (a thumb\'s outer half)');
  assert.equal(valueAtRatio(1.3, years), 2026);
  assert.equal(percentOf(5, rating), 50);
  assert.equal(percentOf(3, { min: 3, max: 3, step: 1 }), 0, 'an empty track: no division by zero');
});

test('a thumb never passes the other one; a press moves the nearer thumb, or on a tie the one that can go that way', () => {
  assert.deepEqual(placeThumb('low', 2010, { low: 1990, high: 2000 }), { low: 2000, high: 2000 });
  assert.deepEqual(placeThumb('high', 1980, { low: 1990, high: 2000 }), { low: 1990, high: 1990 });
  assert.equal(nearerThumb(1991, { low: 1990, high: 2010 }), 'low');
  assert.equal(nearerThumb(2009, { low: 1990, high: 2010 }), 'high');
  assert.equal(nearerThumb(1900, { low: 2026, high: 2026 }), 'low', 'both at the right end: the low one goes left');
  assert.equal(nearerThumb(2026, { low: 1900, high: 1900 }), 'high', 'both at the left end: the high one goes right');
});

test('a key or a screen reader\'s swipe: the range to commit, or nothing at an end or against the other thumb', () => {
  assert.deepEqual(nudged('low', 1990 + 10, { low: 1990, high: 2010 }, years), { low: 2000, high: 2010 });
  assert.deepEqual(nudged('high', 7 + 0.5, { low: 2, high: 7 }, rating), { low: 2, high: 7.5 });
  assert.equal(nudged('low', 1900 - 10, { low: 1900, high: 2000 }, years), null, 'already at the left end');
  assert.equal(nudged('low', 2000 + 1, { low: 2000, high: 2000 }, years), null, 'held by the other thumb');
});
