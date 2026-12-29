// Child accounts where the members sign in with Jellyfin itself (no brick: accounts.ts, noProviderAccounts): a child
// added, a parent's device handed to them and back with the code. Their rules and the rest: kids/.
//
// Run with: npm test

import { assert, run, test } from './helpers/harness.js';
import { deviceHeader, makeApp, startWorld } from './helpers/setup.js';

const world = await startWorld();
const { jellyfin } = world;
const t = makeApp(world, { VIEWLOK_ACTIVE: 'true', WATCH_JELLYFIN: 'true' });
await t.app.ready();
t.app.watcher?.stop();

const admin = jellyfin.addUser('admin', { IsAdministrator: true });
const parent = jellyfin.addUser('parent');
const header = (userId: string, deviceId: string) => `${deviceHeader(deviceId)}, Token="${jellyfin.addDevice(deviceId, userId, 'ViewLok').accessToken}"`;
const adminHeader = header(admin.Id, 'admin-pc');
const plain = (id: string) => id.replace(/-/g, '').toLowerCase();

async function call(method: 'GET' | 'POST' | 'PUT', url: string, auth: string, body?: unknown) {
  const res = await t.app.inject({ method, url, headers: { authorization: auth, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.statusCode, json: JSON.parse(res.body || 'null'), raw: res.body };
}

test('Jellyfin\'s administrators run the child accounts, no one else', async () => {
  assert.equal((await call('GET', '/kids/admin', header(parent.Id, 'parent-phone'))).status, 403);
  assert.equal((await call('PUT', '/kids/admin/settings', adminHeader, { LibraryId: jellyfin.libraries[1]!.ItemId })).status, 200);
});

test('an account made a child keeps the password it signs in with; one without gets one', async () => {
  const lea = jellyfin.addUser('lea', {}, 'her-password');
  const kept = await call('POST', '/kids/admin/children', adminHeader, { ExistingUserId: lea.Id, ParentIds: [parent.Id], MaxAge: 10 });
  assert.equal(kept.status, 200, kept.raw);
  assert.equal(lea.password, 'her-password');
  assert.equal(lea.Policy.MaxParentalRating, 10);
  const tom = jellyfin.addUser('tom', {}, null);
  const given = await call('POST', '/kids/admin/children', adminHeader, { ExistingUserId: tom.Id, ParentIds: [parent.Id], MaxAge: 12 });
  assert.equal(given.status, 200, given.raw);
  assert.ok(tom.password, 'the empty password no longer lets in');
});

test('the parent\'s device handed to the child, then back with the code', async () => {
  const lea = jellyfin.byName('lea')!;
  const tablet = header(parent.Id, 'family-tablet');
  assert.equal((await call('PUT', '/kids/pin', tablet, { Pin: '1234' })).status, 204);
  const child = await call('POST', `/kids/${plain(lea.Id)}/session`, tablet);
  assert.equal(child.status, 200, child.raw);
  assert.equal(plain(child.json.Session.User.Id), plain(lea.Id));
  const childHeader = `${deviceHeader('family-tablet')}, Token="${child.json.Session.AccessToken}"`;
  assert.equal((await call('POST', '/kids/return', childHeader, { Pin: '0000' })).json.Error, 'wrong_pin');
  const back = await call('POST', '/kids/return', childHeader, { Pin: '1234' });
  assert.equal(back.status, 200, back.raw);
  assert.equal(back.json.Session.User.Id, parent.Id);
});

await run(async () => {
  await t.close();
  await world.close();
});
