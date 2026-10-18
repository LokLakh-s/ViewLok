// Child accounts, the app's side (docs/COMPTES-ENFANTS.md): the gateway's /kids client (routes, bodies,
// refusals with their code), "Mes enfants" (a wish already requested, a request's scope), and the
// addresses (a title's page set to request for a child, the page's header title).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKidsClient, isPin, KidsError } from '@/lib/kids';
import { CHILD_REQUESTS_SHOWN, requestScopeTitle, wishRequest } from '@/lib/jellycrowd/children';
import { myChildrenHref, titleForChildHref } from '@/lib/jellycrowd/routes';
import type { RequestRecord } from '@/lib/jellycrowd/types';
import { moreIsCurrent, routeTitle } from '@/lib/nav';

function fakeGateway(respond: (method: string, url: string) => Response) {
  const calls: { method: string; url: string; body: unknown; auth: string }[] = [];
  const fetchFn = async (input: string, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    calls.push({ method: init?.method ?? 'GET', url: input, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined, auth: headers.authorization! });
    return respond(init?.method ?? 'GET', input);
  };
  return { calls, client: createKidsClient({ authorization: () => 'MediaBrowser Token="tok"', fetchFn, base: '/lokview-api' }) };
}

test('the /kids client: each call its route and body, with the session\'s header', async () => {
  const g = fakeGateway((method) => (method === 'PUT' ? new Response(null, { status: 204 }) : Response.json({ ok: true })));
  await g.client.me();
  await g.client.setPin('1234');
  await g.client.setPin('5678', '1234');
  await g.client.switchTo('abc/def');
  await g.client.returnToParent('5678');
  await g.client.eligibility('tv', 95396);
  await g.client.admin.overview();
  await g.client.admin.setLibrary('lib');
  await g.client.admin.create({ Name: 'Lea', ParentIds: ['p'], MaxAge: 10, ProviderUsername: null });
  await g.client.admin.update('c', { MaxAge: 12 });
  await g.client.admin.remove('c');
  await g.client.admin.resetPin('p');
  assert.deepEqual(g.calls.map((c) => `${c.method} ${c.url}`), [
    'GET /lokview-api/kids/me',
    'PUT /lokview-api/kids/pin',
    'PUT /lokview-api/kids/pin',
    'POST /lokview-api/kids/abc%2Fdef/session',
    'POST /lokview-api/kids/return',
    'GET /lokview-api/kids/eligibility?mediaType=tv&tmdbId=95396',
    'GET /lokview-api/kids/admin',
    'PUT /lokview-api/kids/admin/settings',
    'POST /lokview-api/kids/admin/children',
    'PATCH /lokview-api/kids/admin/children/c',
    'DELETE /lokview-api/kids/admin/children/c',
    'DELETE /lokview-api/kids/admin/pins/p',
  ]);
  assert.deepEqual(g.calls[1]!.body, { Pin: '1234' }, 'a first code: no current one sent');
  assert.deepEqual(g.calls[2]!.body, { Pin: '5678', CurrentPin: '1234' });
  assert.deepEqual(g.calls[4]!.body, { Pin: '5678' });
  assert.ok(g.calls.every((c) => c.auth === 'MediaBrowser Token="tok"'));
});

test('the /kids client: a refusal carries the gateway\'s code; a network failure and an odd body are said too', async () => {
  const refused = fakeGateway(() => Response.json({ Error: 'wrong_pin', Message: 'This is not the parent code.' }, { status: 403 }));
  await assert.rejects(refused.client.returnToParent('0000'), (e: unknown) => e instanceof KidsError && e.status === 403 && e.code === 'wrong_pin');
  const odd = fakeGateway(() => new Response('<html>502</html>', { status: 502 }));
  await assert.rejects(odd.client.me(), (e: unknown) => e instanceof KidsError && e.status === 502 && e.code === 'jellyfin_unavailable');
  const offline = createKidsClient({ authorization: () => '', fetchFn: async () => { throw new TypeError('offline'); }, base: '' });
  await assert.rejects(offline.me(), (e: unknown) => e instanceof KidsError && e.status === 0 && e.code === 'network');
});

test('a parent code: four digits, nothing else', () => {
  assert.ok(isPin('0123'));
  for (const bad of ['123', '12345', '12a4', ' 1234', '']) assert.ok(!isPin(bad), bad);
});

const req = (o: Partial<RequestRecord>): RequestRecord => ({
  Id: 'r', UserId: 'c', TmdbId: 1, MediaType: 'movie', Title: 'Bluey', PresentEpisodes: 0, Status: 'Pending', HeldForQuota: false, RequestedAt: '2026-10-01T00:00:00Z', ...o,
});

test('"Mes enfants": a wish already requested shows its request (a denied one does not count); a request\'s scope', () => {
  const requests = [req({ Id: 'denied', TmdbId: 1, Status: 'Denied' }), req({ Id: 'tv', TmdbId: 2, MediaType: 'tv', Season: 2 })];
  assert.equal(wishRequest(requests, { TmdbId: 1, MediaType: 'movie' }), null, 'denied: offered again');
  assert.equal(wishRequest(requests, { TmdbId: 2, MediaType: 'tv' })?.Id, 'tv');
  assert.equal(wishRequest(requests, { TmdbId: 2, MediaType: 'movie' }), null, 'same id, other type');
  assert.equal(requestScopeTitle(req({})), 'Bluey');
  assert.equal(requestScopeTitle(req({ Season: 2 })), 'Bluey · S2');
  assert.equal(requestScopeTitle(req({ Season: 2, Episode: 4 })), 'Bluey · S2E4');
  assert.equal(CHILD_REQUESTS_SHOWN, 20);
});

test('the addresses: a title set to request for a child; "Mes enfants" has its header title and belongs to "Plus"', () => {
  assert.equal(String(titleForChildHref('tv', 95396, 'a b')), '/discover/tv/95396?for=a%20b');
  assert.deepEqual(routeTitle(String(myChildrenHref)), { kind: 'text', key: 'kids.page.title' });
  assert.ok(moreIsCurrent(String(myChildrenHref), { catalog: true, visible: true, admin: false, guide: false }, []));
});
