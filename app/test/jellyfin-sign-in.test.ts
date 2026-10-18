// Signing in with a Jellyfin account (lib/auth/jellyfin.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignInFailure } from '@/lib/auth/errors';
import { createJellyfinSignIn } from '@/lib/auth/jellyfin';

const SESSION = { AccessToken: 'tok', ServerId: 's', User: { Id: 'u1', Name: 'Ada' } };

function setUp(answer: (path: string) => Response) {
  const calls: { method: string; path: string; auth: string | undefined; body: unknown }[] = [];
  const account = createJellyfinSignIn({
    server: () => 'https://tv.example', authorization: () => 'MediaBrowser Client="x"',
    fetchFn: (async (url: string, init: RequestInit) => {
      const path = url.replace('https://tv.example', '');
      calls.push({ method: init.method!, path, auth: (init.headers as Record<string, string>).authorization, body: init.body ? JSON.parse(init.body as string) : undefined });
      return answer(path);
    }) as typeof fetch,
  });
  return { account, calls };
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const refusedWith = (code: string) => (e: unknown) => e instanceof SignInFailure && e.code === code;

test('name and password: the session, this device in the header; each refusal its own code', async () => {
  const ok = setUp(() => json(SESSION));
  assert.equal((await ok.account.withPassword('Ada', 'pw')).AccessToken, 'tok');
  assert.deepEqual(ok.calls, [{ method: 'POST', path: '/Users/AuthenticateByName', auth: 'MediaBrowser Client="x"', body: { Username: 'Ada', Pw: 'pw' } }]);
  for (const [status, code] of [[401, 'wrong_password'], [403, 'account_refused'], [500, 'jellyfin_unavailable']] as const) {
    await assert.rejects(setUp(() => new Response('Error processing request.', { status })).account.withPassword('Ada', 'x'), refusedWith(code));
  }
  await assert.rejects(setUp(() => { throw new TypeError('Failed to fetch'); }).account.withPassword('Ada', 'x'), refusedWith('network'));
  // A page that is not Jellyfin's, a session without its token.
  await assert.rejects(setUp(() => new Response('<html>')).account.withPassword('Ada', 'x'), refusedWith('jellyfin_unavailable'));
  await assert.rejects(setUp(() => json({ User: { Id: 'u1' } })).account.withPassword('Ada', 'x'), refusedWith('jellyfin_unavailable'));
});

test('the accounts shown: none when the server does not say', async () => {
  const s = setUp(() => json([{ Id: 'u1', Name: 'Ada', HasPassword: true, PrimaryImageTag: 't' }, { Id: 'u2', Name: 'Guest', HasPassword: false }, { Name: 'no id' }, null]));
  assert.deepEqual(await s.account.publicUsers(), [
    { id: 'u1', name: 'Ada', hasPassword: true, pictureTag: 't' }, { id: 'u2', name: 'Guest', hasPassword: false, pictureTag: null },
  ]);
  assert.deepEqual(await setUp(() => new Response('', { status: 503 })).account.publicUsers(), []);
});

test('Quick Connect: a code, waited for, then the session', async () => {
  let approved = false;
  const s = setUp((path) => path === '/QuickConnect/Enabled' ? json(true) : path === '/QuickConnect/Initiate' ? json({ Code: '482913', Secret: 'a b' })
    : path.startsWith('/QuickConnect/Connect') ? json({ Authenticated: approved }) : json(SESSION));
  assert.equal(await s.account.quickConnectEnabled(), true);
  const request = await s.account.startQuickConnect();
  assert.deepEqual(request, { code: '482913', secret: 'a b' });
  assert.equal(await s.account.quickConnectApproved(request.secret), false);
  approved = true;
  assert.equal(await s.account.quickConnectApproved(request.secret), true);
  assert.equal((await s.account.withQuickConnect(request.secret)).User?.Id, 'u1');
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.path}`), ['GET /QuickConnect/Enabled', 'POST /QuickConnect/Initiate',
    'GET /QuickConnect/Connect?secret=a%20b', 'GET /QuickConnect/Connect?secret=a%20b', 'POST /Users/AuthenticateWithQuickConnect']);
  const off = setUp(() => new Response('', { status: 401 }));
  assert.equal(await off.account.quickConnectEnabled(), false);
  await assert.rejects(off.account.startQuickConnect(), refusedWith('quick_connect_off'));
  await assert.rejects(setUp(() => new Response('', { status: 404 })).account.quickConnectApproved('x'), refusedWith('quick_connect_expired'));
});

test('a forgotten password: what the server does about it, and its code', async () => {
  for (const [action, meaning] of [['PinCode', 'pin'], ['InNetworkRequired', 'home'], ['ContactAdmin', 'administrator']] as const) {
    const s = setUp(() => json({ Action: action }));
    assert.equal(await s.account.forgotPassword('Ada'), meaning);
    assert.deepEqual(s.calls[0]!.body, { EnteredUsername: 'Ada' });
  }
  assert.equal(await setUp(() => json({ Success: true, UsersReset: ['Ada'] })).account.usePin('12-34'), true);
  assert.equal(await setUp(() => json({ Success: false, UsersReset: [] })).account.usePin('00-00'), false);
});
