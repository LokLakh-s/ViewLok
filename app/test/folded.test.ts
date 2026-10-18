import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFolded, toggleFolded } from '@/lib/folded';

test('folded sections (26/10/2026): read back whatever was kept, folded and opened again', () => {
  assert.deepEqual(parseFolded(null), []);
  assert.deepEqual(parseFolded('not json'), []);
  assert.deepEqual(parseFolded('{"a":1}'), []);
  assert.deepEqual(parseFolded('["myMedia:library",3]'), ['myMedia:library']);
  const folded = toggleFolded([], 'myMedia:library', true);
  assert.deepEqual(folded, ['myMedia:library']);
  assert.deepEqual(toggleFolded(folded, 'myMedia:library', true), ['myMedia:library'], 'never twice');
  assert.deepEqual(toggleFolded(folded, 'myMedia:library', false), []);
});
