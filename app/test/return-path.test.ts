import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeReturnPath } from '@/lib/auth/returnPath';

test('safeReturnPath keeps paths inside the app', () => {
  assert.equal(safeReturnPath('/'), '/');
  assert.equal(safeReturnPath('/item/abc'), '/item/abc');
  assert.equal(safeReturnPath('/search?q=%C3%A9t%C3%A9#top'), '/search?q=%C3%A9t%C3%A9#top');
  assert.equal(safeReturnPath('/library/1?sort=year'), '/library/1?sort=year');
});

test('safeReturnPath refuses other sites and odd values', () => {
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'item/abc', '', '/a\nb', null, undefined, 42, { path: '/' }]) {
    assert.equal(safeReturnPath(bad), '/', `refused: ${JSON.stringify(bad)}`);
  }
});

test('safeReturnPath never returns to the sign-in pages', () => {
  assert.equal(safeReturnPath('/login'), '/');
  assert.equal(safeReturnPath('/login?x=1'), '/');
  assert.equal(safeReturnPath('/auth/callback?code=abc'), '/');
  assert.equal(safeReturnPath('/auth/callback/'), '/');
  assert.equal(safeReturnPath('/loginx'), '/loginx');
});
