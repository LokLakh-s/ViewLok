// The lists' columns (lib/columns.ts, asked 02/10/2026).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnCount, columnWidth } from '@/lib/columns';

test('as many columns as hold the narrowest width with their gaps, within bounds', () => {
  assert.equal(columnCount(0, 560, 16, 4), 1, 'not measured yet: one');
  assert.equal(columnCount(358, 560, 16, 4), 1, 'a phone');
  assert.equal(columnCount(1136, 560, 16, 4), 2, 'exactly two with their gap');
  assert.equal(columnCount(1135, 560, 16, 4), 1);
  assert.equal(columnCount(2232, 560, 16, 4), 3, '1440p');
  assert.equal(columnCount(9000, 560, 16, 4), 4, 'never more than allowed');
  assert.equal(columnWidth(1136, 2, 16), 560);
  assert.equal(columnWidth(1137, 2, 16), 560, 'floored');
});
