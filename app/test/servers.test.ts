// Finding the servers (lib/servers.ts): the app's server asked first, Jellyfin's address from it, guessed or given, what is
// kept on the device, and the refusals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressesOf, createServers, usualJellyfin, versionAtLeast } from '@/lib/servers';
import { memoryStore, type KeyValueStore } from '@/lib/storage';

const ID = '5e7e000000000000000000000000aaaa';
const SERVER = { Name: 'ViewLok', Version: '1.0.0', JellyfinUrl: null as string | null, JellyfinId: ID as string | null, JellyfinVersion: '12.1.0' as string | null };
const JELLYFIN = { Id: ID, Version: '12.1.0', ServerName: 'Home' };

function setUp(answers: Record<string, unknown>, o: { native?: boolean; given?: boolean; origin?: string; store?: KeyValueStore; leave?: () => void } = {}) {
  const asked: string[] = [];
  const found: { jellyfin: string; site: string }[] = [];
  const servers = createServers({
    given: o.given ?? false, native: o.native ?? false, store: o.store ?? memoryStore(), origin: () => o.origin ?? 'http://media.home:8097',
    leave: o.leave,
    onFound: ({ jellyfin, site }) => found.push({ jellyfin, site }),
    fetchFn: (async (input: string) => {
      asked.push(input);
      if (!(input in answers)) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(answers[input]), { status: 200 });
    }) as typeof fetch,
  });
  return { servers, asked, found, answers };
}
const settled = () => new Promise((done) => setTimeout(done, 5));

test('addresses given at build time: nothing is asked', async () => {
  const s = setUp({}, { given: true });
  await s.servers.start();
  assert.deepEqual([s.servers.get().step, s.asked.length, s.servers.canChange(), s.servers.jellyfinVersion()], ['ready', 0, false, null]);
});

test('web: the page\'s server says where Jellyfin is; kept, the next start does not wait', async () => {
  const store = memoryStore();
  const first = setUp({ '/lokview-api/server': { ...SERVER, JellyfinUrl: 'https://tv.example/' } }, { store });
  await first.servers.start();
  assert.equal(first.servers.get().step, 'ready');
  assert.deepEqual(first.found.at(-1), { jellyfin: 'https://tv.example', site: '' });
  assert.equal(first.servers.jellyfinVersion(), '12.1.0');
  // Nothing chosen by the member: nothing to change.
  assert.equal(first.servers.canChange(), false);

  // The server moved Jellyfin: the kept address at once, the new one behind.
  const next = setUp({ '/lokview-api/server': { ...SERVER, JellyfinUrl: 'https://new.example' } }, { store });
  await next.servers.start();
  assert.equal(next.found[0]!.jellyfin, 'https://tv.example');
  await settled();
  assert.equal(next.found.at(-1)!.jellyfin, 'https://new.example');

  // Out of reach: the app still opens on what it knows.
  const away = setUp({}, { store });
  await away.servers.start();
  await settled();
  assert.deepEqual([away.servers.get().step, away.found.at(-1)!.jellyfin], ['ready', 'https://new.example']);
});

test('no address known: the usual port when the same Jellyfin answers there, else the member gives one', async () => {
  const usual = setUp({ '/lokview-api/server': SERVER, 'http://media.home:8096/System/Info/Public': JELLYFIN });
  await usual.servers.start();
  assert.deepEqual([usual.servers.get().step, usual.found.at(-1)!.jellyfin], ['ready', 'http://media.home:8096']);

  const asked = setUp({
    '/lokview-api/server': SERVER,
    'http://media.home:8096/System/Info/Public': { ...JELLYFIN, Id: 'another' },
    'https://tv.example/System/Info/Public': JELLYFIN,
  });
  await asked.servers.start();
  assert.deepEqual(asked.servers.get(), { step: 'jellyfin', site: '', guess: 'http://media.home:8096', jellyfinId: ID });
  assert.equal(await asked.servers.giveJellyfin('media.home:8096'), 'other_server');
  assert.equal(await asked.servers.giveJellyfin('nowhere.example'), 'no_answer');
  assert.equal(await asked.servers.giveJellyfin('tv.example/web/index.html#/home'), null);
  assert.deepEqual([asked.servers.get().step, asked.found.at(-1)!.jellyfin, asked.servers.canChange()], ['ready', 'https://tv.example', true]);

  // From a page in https, a browser never reaches an address in http.
  const secure = setUp({ '/lokview-api/server': SERVER }, { origin: 'https://view.example' });
  await secure.servers.start();
  assert.equal(await secure.servers.giveJellyfin('http://tv.example'), 'needs_https');
});

test('a Jellyfin older than 10.11 is refused, its version said', async () => {
  const s = setUp({ '/lokview-api/server': { ...SERVER, JellyfinVersion: '10.10.7', JellyfinUrl: 'https://tv.example' } });
  await s.servers.start();
  assert.deepEqual(s.servers.get(), { step: 'tooOld', version: '10.10.7' });
  s.answers['/lokview-api/server'] = { ...SERVER, JellyfinVersion: '10.11.0', JellyfinUrl: 'https://tv.example' };
  await s.servers.retry();
  assert.equal(s.servers.get().step, 'ready');
});

test('a server that does not answer, or that is something else: said, then tried again', async () => {
  const s = setUp({});
  await s.servers.start();
  assert.deepEqual(s.servers.get(), { step: 'unreachable', site: '' });
  s.answers['/lokview-api/server'] = { hello: 'world' };
  await s.servers.retry();
  assert.equal(s.servers.get().step, 'unreachable');
  s.answers['/lokview-api/server'] = { ...SERVER, JellyfinUrl: 'https://tv.example' };
  await s.servers.retry();
  assert.equal(s.servers.get().step, 'ready');
});

test('native app: the member gives their server\'s address, and may change it', async () => {
  const store = memoryStore();
  const s = setUp({ 'http://192.168.1.10:8097/lokview-api/server': { ...SERVER, JellyfinUrl: 'http://192.168.1.10:8096' } }, { native: true, origin: '', store });
  await s.servers.start();
  assert.deepEqual([s.servers.get().step, s.asked.length], ['site', 0]);
  assert.equal(await s.servers.giveSite('192.168.1.11'), 'no_answer');
  assert.equal(await s.servers.giveSite(' 192.168.1.10:8097/ '), null);
  assert.deepEqual(s.found.at(-1), { jellyfin: 'http://192.168.1.10:8096', site: 'http://192.168.1.10:8097' });
  assert.equal(s.servers.canChange(), true);
  await s.servers.change();
  assert.deepEqual([s.servers.get().step, s.found.at(-1)!.jellyfin], ['site', '']);
  const again = setUp({}, { native: true, origin: '', store });
  await again.servers.start();
  assert.equal(again.servers.get().step, 'site');
});

test('desktop app that asks for its server: changing it goes back to its question, the page as it was until then', async () => {
  const store = memoryStore();
  let left = 0;
  const s = setUp({ '/lokview-api/server': { ...SERVER, JellyfinUrl: 'https://tv.example' } }, { store, leave: () => { left++; } });
  assert.equal(s.servers.picksSite(), true);
  await s.servers.start();
  assert.equal(s.servers.canChange(), true);
  await s.servers.change();
  assert.deepEqual([left, s.servers.get().step, store.get('lokview.servers')], [1, 'ready', null]);
  // A browser, and an app built for one server: nothing to go back to.
  assert.equal(setUp({}).servers.picksSite(), false);
  assert.equal(setUp({}, { given: true, leave: () => {} }).servers.picksSite(), false);
});

test('addressesOf: both schemes, the likelier first; a page of jellyfin-web is its server', () => {
  assert.deepEqual(addressesOf('tv.example'), ['https://tv.example', 'http://tv.example']);
  assert.deepEqual(addressesOf('192.168.1.10:8096'), ['http://192.168.1.10:8096', 'https://192.168.1.10:8096']);
  assert.deepEqual(addressesOf('nas/jellyfin/'), ['http://nas/jellyfin', 'https://nas/jellyfin']);
  assert.deepEqual(addressesOf('https://tv.example/web/#/home'), ['https://tv.example']);
  for (const bad of ['', '   ', 'two words', 'ftp://tv.example', 'javascript://x']) assert.deepEqual(addressesOf(bad), []);
});

test('versionAtLeast and usualJellyfin', () => {
  assert.equal(versionAtLeast('10.11.0', '10.11'), true);
  assert.equal(versionAtLeast('12.0', '10.11'), true);
  assert.equal(versionAtLeast('10.9.11', '10.11'), false);
  assert.equal(versionAtLeast(null, '10.11'), true);
  assert.equal(versionAtLeast('dev', '10.11'), true);
  assert.equal(usualJellyfin('https://view.example/x'), 'https://view.example:8096');
  assert.equal(usualJellyfin(''), '');
});
