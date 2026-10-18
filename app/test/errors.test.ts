import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { APP_ERROR_CODES, GATEWAY_ERROR_CODES, signInErrorKey, signInErrorMessage } from '@/lib/auth/errors';
import { setLang } from '@/i18n';

test('every gateway code and app code has its own message', () => {
  const keys = new Set<string>();
  for (const code of [...GATEWAY_ERROR_CODES, ...APP_ERROR_CODES]) {
    const key = signInErrorKey(code);
    assert.notEqual(key, 'auth.errors.unknown', `${code} has a specific message`);
    keys.add(key);
  }
  assert.equal(keys.size, GATEWAY_ERROR_CODES.length + APP_ERROR_CODES.length, 'no two codes share a message');
});

test('the gateway contract codes are all covered (gateway/README.md)', () => {
  assert.deepEqual([...GATEWAY_ERROR_CODES].sort(), [
    'account_conflict', 'account_disabled', 'invalid_token', 'jellyfin_unavailable', 'no_account', 'not_allowed',
    'outside_access_schedule', 'provider_unavailable', 'rate_limited', 'remote_access_denied', 'session_shared', 'sign_in_refused', 'too_many_sessions',
    'unknown_session',
  ]);
});

test('messages exist in French and English, and are real sentences', () => {
  for (const lang of ['fr', 'en'] as const) {
    setLang(lang);
    for (const code of [...GATEWAY_ERROR_CODES, ...APP_ERROR_CODES]) {
      const text = signInErrorMessage(code);
      assert.ok(text.length > 20 && !text.startsWith('auth.'), `${lang}/${code}: ${text}`);
    }
  }
  setLang('fr');
});

test('French wording of a few codes', () => {
  setLang('fr');
  assert.match(signInErrorMessage('not_allowed'), new RegExp(`n’a pas accès à ${brand.name}`));
  assert.match(signInErrorMessage('rate_limited'), /Trop de tentatives/);
  assert.match(signInErrorMessage('outside_access_schedule'), /à cette heure-ci/);
  assert.match(signInErrorMessage('remote_access_denied'), /réseau de la maison/);
});

test('an unknown code (invalid_request, a future one, prototype names) gets the generic message with the code', () => {
  setLang('fr');
  for (const code of ['invalid_request', 'missing_client_info', 'something_new', 'toString', '__proto__']) {
    assert.equal(signInErrorKey(code), 'auth.errors.unknown');
    assert.ok(signInErrorMessage(code).includes(`(${code})`));
  }
});
