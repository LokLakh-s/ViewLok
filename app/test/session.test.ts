import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearSession, readSession, sessionFromAuthResult, writeSession } from '@/lib/auth/session';
import { memoryStore } from '@/lib/storage';

const result = {
  AccessToken: 'tok',
  ServerId: 'srv',
  User: { Id: 'u1', Name: 'Alice', ServerId: 'srv', Policy: { IsAdministrator: true } },
};

test('sessionFromAuthResult keeps the token, the user (id, name, admin flag) and the server id', () => {
  assert.deepEqual(sessionFromAuthResult(result), { accessToken: 'tok', serverId: 'srv', user: { id: 'u1', name: 'Alice', isAdmin: true } });
  assert.equal(sessionFromAuthResult({ ...result, User: { ...result.User, Policy: {} } })?.user.isAdmin, false);
  assert.equal(sessionFromAuthResult({ ...result, AccessToken: '' }), null);
  assert.equal(sessionFromAuthResult({ AccessToken: 'tok' }), null);
});

test('write, read back, clear', () => {
  const store = memoryStore();
  assert.equal(readSession(store), null);
  const s = sessionFromAuthResult(result)!;
  writeSession(s, store);
  assert.deepEqual(readSession(store), s);
  clearSession(store);
  assert.equal(readSession(store), null);
});

test('an unreadable stored session counts as none', () => {
  assert.equal(readSession(memoryStore({ 'lokview.session': '{not json' })), null);
  assert.equal(readSession(memoryStore({ 'lokview.session': '{"accessToken":"t"}' })), null);
  assert.equal(readSession(memoryStore({ 'lokview.session': JSON.stringify({ accessToken: '', serverId: '', user: { id: 'u', name: '', isAdmin: false } }) })), null);
  assert.equal(readSession(memoryStore({ 'lokview.session': 'null' })), null);
});

test('the ID token of the sign-in is kept with the session (the hint of a sign-out everywhere)', () => {
  const store = memoryStore();
  const s = sessionFromAuthResult(result, 'id.tok.en')!;
  assert.equal(s.idToken, 'id.tok.en');
  assert.equal(sessionFromAuthResult(result)!.idToken, undefined);
  writeSession(s, store);
  assert.equal(readSession(store)?.idToken, 'id.tok.en');
  // A session stored before this field existed is still valid; a malformed one is not.
  const old = { accessToken: 't', serverId: 's', user: { id: 'u', name: 'A', isAdmin: false } };
  assert.deepEqual(readSession(memoryStore({ 'lokview.session': JSON.stringify(old) })), old);
  assert.equal(readSession(memoryStore({ 'lokview.session': JSON.stringify({ ...old, idToken: 42 }) })), null);
});
