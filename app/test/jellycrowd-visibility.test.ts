// The one GET /JellyCrowd/Settings/Visibility per session that the catalogue's access
// (lib/jellycrowd/useAccess.ts) and the admin entry and area share
// (lib/jellycrowd/admin/visibility.ts), and how each still reads a failure its own way.
// fetch is replaced: nothing leaves this process.

import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { StoredSession } from '@/lib/auth/session';
import { sessionStore } from '@/lib/auth/store';
import { JellyfinError, NetworkError } from '@/lib/jellyfin/client';
import { resolveAccess } from '@/lib/jellycrowd/access';
import { showAdminEntry } from '@/lib/jellycrowd/admin/access';
import { adminFailure } from '@/lib/jellycrowd/admin/errors';
import { forgetVisibility, loadVisibility } from '@/lib/jellycrowd/admin/visibility';
import type { LanguageSettingDto } from '@/lib/jellycrowd/types';

/** Models/VisibilitySettingDto.cs */
const ANSWER = { Visible: true, IsAdmin: true, AnnouncementText: '', AnnouncementLevel: 'green', IsChild: false };
const LANGUAGE = { ok: true as const, value: {} as LanguageSettingDto };

const realFetch = globalThis.fetch;
let calls: { url: string; authorization: string | null }[] = [];
let respond: () => Response = () => Response.json(ANSWER);

const session = (accessToken: string): StoredSession => ({ accessToken, serverId: 's1', user: { id: 'u1', name: 'Alice', isAdmin: true } });

beforeEach(() => {
  calls = [];
  respond = () => Response.json(ANSWER);
  forgetVisibility();
  sessionStore.set(session('token-1'));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    // A server error's report to the gateway's log (lib/report): not counted either.
    if (String(input) === '/lokview-api/ClientLog') return new Response(null, { status: 204 });
    calls.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization') });
    return respond();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  sessionStore.set(null);
  forgetVisibility();
});

test('one call for every reader of a session, kept for the next ones', async () => {
  const [catalogue, adminEntry] = await Promise.all([loadVisibility(), loadVisibility()]);
  assert.deepEqual(catalogue, ANSWER);
  assert.equal(catalogue, adminEntry, 'the same answer object');
  await loadVisibility();
  assert.deepEqual(calls.map((c) => c.url), ['/lokview-api/Settings/Visibility']);
  assert.match(calls[0]!.authorization ?? '', /Token="token-1"/);
});

test('another session token asks again, and so does forgetVisibility (after saving the announcement)', async () => {
  await loadVisibility();
  sessionStore.set(session('token-2'));
  await loadVisibility();
  await loadVisibility();
  forgetVisibility();
  await loadVisibility();
  assert.equal(calls.length, 3);
  assert.match(calls[1]!.authorization ?? '', /Token="token-2"/);
});

test('a failure is shared by the readers waiting on it, then forgotten: "Réessayer" asks again', async () => {
  respond = () => new Response('', { status: 503 });
  const results = await Promise.allSettled([loadVisibility(), loadVisibility()]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  assert.equal(calls.length, 1);
  respond = () => Response.json(ANSWER);
  assert.deepEqual(await loadVisibility(), ANSWER);
  assert.equal(calls.length, 2);
});

test('each reader keeps its own reading of a failure of the shared call', async () => {
  const failure = async (answer: () => Response) => {
    forgetVisibility();
    respond = answer;
    return loadVisibility().then(() => assert.fail('should have failed'), (e: unknown) => e);
  };

  // 403: the catalogue is hidden from this member; the admin area shows its refusal page.
  const refused = await failure(() => new Response('', { status: 403 }));
  assert.ok(refused instanceof JellyfinError);
  assert.equal(resolveAccess(LANGUAGE, { ok: false, error: refused }).kind, 'hidden');
  assert.equal(adminFailure(refused), 'forbidden');

  // 404 / 503: JellyCrowd missing or not ready. The catalogue says "indisponible"; the
  // admin area says what is wrong; the entry stays (no answer is not a "no").
  const missing = await failure(() => new Response('', { status: 404 }));
  assert.equal(resolveAccess(LANGUAGE, { ok: false, error: missing }).kind, 'unavailable');
  assert.equal(adminFailure(missing), 'missing');
  const notReady = await failure(() => new Response('', { status: 503 }));
  assert.equal(resolveAccess(LANGUAGE, { ok: false, error: notReady }).kind, 'unavailable');
  assert.equal(adminFailure(notReady), 'unavailable');
  assert.equal(showAdminEntry(true, null), true);

  // No answer at all.
  const offline = await failure(() => { throw new TypeError('Failed to fetch'); });
  assert.ok(offline instanceof NetworkError);
  assert.equal(resolveAccess(LANGUAGE, { ok: false, error: offline }).kind, 'unavailable');
  assert.equal(adminFailure(offline), 'network');

  // Config mode hides the catalogue whatever the failure (fails closed).
  assert.equal(resolveAccess({ ok: true, value: { Hidden: true } as LanguageSettingDto }, { ok: false, error: offline }).kind, 'hidden');
});

test('a refused token (401) ends the session, as any Jellyfin call does', async () => {
  respond = () => new Response('', { status: 401 });
  let ended = 0;
  const off = sessionStore.onUnauthorized(() => { ended++; });
  await assert.rejects(loadVisibility(), (e: unknown) => e instanceof JellyfinError && e.status === 401);
  off();
  assert.equal(ended, 1);
});
