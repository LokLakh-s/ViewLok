// Jellyfin's access schedule rule: day kinds, fractional hours, both ends included, in
// the server's local time.
//
// Run with: npm test

process.env.TZ = 'Europe/Paris';

import { isAccessAllowed } from '../src/schedule.js';
import { assert, run, test } from './helpers/harness.js';

// Thursday 1 October 2026, 21:30 UTC = 23:30 in Paris (CEST).
const THURSDAY_2330 = new Date('2026-10-01T21:30:00Z');
// Saturday 3 October 2026, 08:15 in Paris.
const SATURDAY_0815 = new Date('2026-10-03T06:15:00Z');

const at = (DayOfWeek: string | number, StartHour: number, EndHour: number) => ({ DayOfWeek, StartHour, EndHour, Id: 1, UserId: 'u' });

test('no schedule means no restriction', () => {
  assert.ok(isAccessAllowed([], THURSDAY_2330));
  assert.ok(isAccessAllowed(undefined, THURSDAY_2330));
  assert.ok(isAccessAllowed(null, THURSDAY_2330));
});

test('the server local time decides, not UTC', () => {
  assert.ok(isAccessAllowed([at('Thursday', 23, 24)], THURSDAY_2330));
  assert.ok(!isAccessAllowed([at('Thursday', 21, 22)], THURSDAY_2330), '21:30 UTC is 23:30 here');
});

test('day kinds: a named day, Everyday, Weekday, Weekend, and their numeric values', () => {
  assert.ok(isAccessAllowed([at('Everyday', 0, 24)], THURSDAY_2330));
  assert.ok(isAccessAllowed([at('Weekday', 0, 24)], THURSDAY_2330));
  assert.ok(!isAccessAllowed([at('Weekend', 0, 24)], THURSDAY_2330));
  assert.ok(isAccessAllowed([at('Weekend', 0, 24)], SATURDAY_0815));
  assert.ok(!isAccessAllowed([at('Weekday', 0, 24)], SATURDAY_0815));
  assert.ok(!isAccessAllowed([at('Friday', 0, 24)], THURSDAY_2330));
  assert.ok(isAccessAllowed([at('thursday', 0, 24)], THURSDAY_2330), 'case does not matter');
  assert.ok(isAccessAllowed([at(4, 0, 24)], THURSDAY_2330), 'Thursday = 4');
  assert.ok(isAccessAllowed([at(7, 0, 24)], THURSDAY_2330), 'Everyday = 7');
  assert.ok(isAccessAllowed([at(8, 0, 24)], THURSDAY_2330), 'Weekday = 8');
  assert.ok(isAccessAllowed([at(9, 0, 24)], SATURDAY_0815), 'Weekend = 9');
});

test('hours are fractional and both ends are included', () => {
  assert.ok(isAccessAllowed([at('Saturday', 8.25, 9)], SATURDAY_0815), 'start included');
  assert.ok(isAccessAllowed([at('Saturday', 7, 8.25)], SATURDAY_0815), 'end included');
  assert.ok(!isAccessAllowed([at('Saturday', 8.5, 12)], SATURDAY_0815));
  assert.ok(!isAccessAllowed([at('Saturday', 6, 8.2)], SATURDAY_0815));
});

test('one matching schedule among several is enough', () => {
  assert.ok(isAccessAllowed([at('Monday', 0, 24), at('Saturday', 8, 9)], SATURDAY_0815));
  assert.ok(!isAccessAllowed([at('Monday', 0, 24), at('Saturday', 9, 10)], SATURDAY_0815));
});

test('a malformed schedule never allows', () => {
  assert.ok(!isAccessAllowed([at('Someday', 0, 24)], THURSDAY_2330));
  assert.ok(!isAccessAllowed([{ DayOfWeek: 'Everyday' }], THURSDAY_2330));
  assert.ok(!isAccessAllowed(['Everyday'], THURSDAY_2330));
});

await run();
