import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJellyfinClient } from '@/lib/jellyfin/client';
import { changeOwnPassword, hasOwnPassword, ownPasswordErrors } from '@/lib/jellyfin/ownPassword';
import { languageChoices, quickConnectCode } from '@/lib/jellyfin/userSettings';

test('the languages to prefer: any first, the original one for audio, then each language once, by name', () => {
  const cultures = [
    { DisplayName: 'French', ThreeLetterISOLanguageName: 'fra' },
    { DisplayName: 'English', ThreeLetterISOLanguageName: 'eng' },
    { DisplayName: 'French (Canada)', ThreeLetterISOLanguageName: 'fra' },
    { DisplayName: 'Nameless', ThreeLetterISOLanguageName: null },
  ];
  assert.deepEqual(languageChoices(cultures, true).map((c) => c.value), ['', 'OriginalLanguage', 'eng', 'fra']);
  assert.deepEqual(languageChoices(cultures, false).map((c) => c.value), ['', 'eng', 'fra']);
});

test('a Quick Connect code as typed: its digits only', () => {
  assert.equal(quickConnectCode(' 482 913 '), '482913');
  assert.equal(quickConnectCode('abc'), '');
});

test('one\'s own password: what is missing before it is sent', () => {
  assert.deepEqual(ownPasswordErrors({ current: '', next: '', confirm: '' }, true), ['current', 'next']);
  assert.deepEqual(ownPasswordErrors({ current: 'old', next: '   ', confirm: '   ' }, true), ['next']);
  assert.deepEqual(ownPasswordErrors({ current: 'old', next: 'new', confirm: 'New' }, true), ['confirm']);
  assert.deepEqual(ownPasswordErrors({ current: 'old', next: 'new', confirm: 'new' }, true), []);
  // An account without one yet: nothing to type first.
  assert.equal(hasOwnPassword({ HasConfiguredPassword: false }), false);
  assert.equal(hasOwnPassword(undefined), true);
  assert.deepEqual(ownPasswordErrors({ current: '', next: 'new', confirm: 'new' }, false), []);
});

test('one\'s own password: sent for one\'s own account, and why Jellyfin refused', async () => {
  const run = async (status: number, policy?: object) => {
    const calls: string[] = [];
    let ended = 0;
    const client = createJellyfinClient({
      baseUrl: 'https://tv.example', authorization: () => 'x', onUnauthorized: () => { ended++; },
      fetchFn: (async (url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url.replace('https://tv.example', '')} ${String(init.body ?? '')}`.trim());
        return init.method === 'POST' ? new Response(status === 204 ? null : 'no', { status }) : new Response(JSON.stringify({ Id: 'u1', Policy: policy }));
      }) as typeof fetch,
    });
    const answer = await changeOwnPassword(client, 'u1', { current: 'old', next: ' new ', confirm: ' new ' }).catch((e: Error) => e.message);
    return { answer, calls, ended };
  };
  const changed = await run(204);
  assert.equal(changed.answer, 'changed');
  assert.deepEqual(changed.calls, ['POST /Users/Password?userId=u1 {"CurrentPw":"old","NewPw":" new ","ResetPassword":false}']);
  // A wrong password does not end the session.
  const wrong = await run(403, { EnableUserPreferenceAccess: true });
  assert.deepEqual([wrong.answer, wrong.ended], ['wrong', 0]);
  assert.equal((await run(403, { EnableUserPreferenceAccess: false })).answer, 'locked');
  // An administrator is never held by that setting.
  assert.equal((await run(403, { EnableUserPreferenceAccess: false, IsAdministrator: true })).answer, 'wrong');
  assert.match(String((await run(500)).answer), /500/);
});
