// What an app reads before anyone signs in (GET /server, serverinfo.ts).
//
// Run with: npm test

import { readFileSync } from 'node:fs';
import { brand } from '../src/brand/index.js';
import { assert, run, test } from './helpers/harness.js';
import { makeApp, startWorld } from './helpers/setup.js';

const world = await startWorld();
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const asked = () => world.jellyfin.requests.filter((r) => r.route === 'publicInfo').length;
const ask = async (t: ReturnType<typeof makeApp>) => JSON.parse((await t.app.inject({ method: 'GET', url: '/server' })).body) as Record<string, unknown>;

test('where Jellyfin is for the members, which one and its version: asked of Jellyfin once a minute', async () => {
  const t = makeApp(world, { JELLYFIN_PUBLIC_URL: 'https://jellyfin.example/' });
  const answer = { Name: brand.name, Version: version, JellyfinUrl: 'https://jellyfin.example', JellyfinId: '5e7e0000000000000000000000000001', JellyfinVersion: '12.1.0' };
  assert.deepEqual(await ask(t), answer);
  assert.deepEqual(await ask(t), answer);
  assert.equal(asked(), 1);
  world.clock.now = new Date(world.clock.now.getTime() + 61_000);
  world.jellyfin.faults.publicInfo = 503;
  assert.deepEqual(await ask(t), answer, 'Jellyfin out of order: what it said last');
  delete world.jellyfin.faults.publicInfo;
  await t.close();
});

test('no public address set: said so, never the one the gateway uses itself', async () => {
  const t = makeApp(world);
  const answer = await ask(t);
  assert.equal(answer.JellyfinUrl, null);
  assert.ok(!JSON.stringify(answer).includes(world.jellyfin.url));
  await t.close();
});

test('an address that is none stops the gateway', () => {
  assert.throws(() => makeApp(world, { JELLYFIN_PUBLIC_URL: 'jellyfin.example' }), /JELLYFIN_PUBLIC_URL must be an absolute http/);
});

await run(() => world.close());
