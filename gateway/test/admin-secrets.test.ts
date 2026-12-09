// The administration's tests and diagnostics never carry a secret back (09/12/2026: the app no longer reads
// JellyCrowd's configuration to mask them): the server masks its own (settings.ts, scrubSecrets), and takes the saved
// Radarr/Sonarr key itself (Download/Servarr/Resources, Saved).

import { scrubSecrets, SettingsStore } from '../src/settings.js';
import { openDb } from '../src/db.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const SAVED = 'saved-radarr-key-0001';

test('secretValues: the secrets set, longest first; scrubSecrets masks each', () => {
  const store = new SettingsStore(openDb(':memory:'));
  store.update({ RadarrApiKey: 'abc', SonarrApiKey: 'sonarr-key-0002', TmdbApiKey: 'tmdb-key-longer-0003', MaxRequestsPerPeriod: 4 });
  assert.deepEqual(store.secretValues(), ['tmdb-key-longer-0003', 'sonarr-key-0002'], 'too short to mask: left out');
  assert.equal(scrubSecrets('key sonarr-key-0002 in http://x/?k=tmdb-key-longer-0003', store.secretValues()), 'key ••• in http://x/?k=•••');
});

test('Servarr/Resources: Saved takes the saved key on the server; a failure never quotes it', async () => {
  m.set({ RadarrApiKey: SAVED });
  m.outbound.on('/radarr/api/v3/rootfolder', { json: [{ id: 1, path: '/data/films' }] });
  m.outbound.on('/radarr/api/v3/qualityprofile', { json: [{ id: 4, name: 'HD' }] });
  const ok = await m.post('/Download/Servarr/Resources', admin, { Service: 'radarr', Url: `${m.outbound.url}/radarr`, Saved: true });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.RootFolders, [{ Id: 1, Name: '/data/films' }]);
  assert.equal(m.outbound.calls('/radarr/api/v3/rootfolder').at(-1)!.headers['x-api-key'], SAVED);
  assert.equal(ok.raw.includes(SAVED), false);
  // An address naming the key: the network error quotes the host, masked.
  const failed = await m.post('/Download/Servarr/Resources', admin, { Service: 'radarr', Url: `http://${SAVED}.invalid`, Saved: true });
  assert.equal(failed.status, 400);
  assert.equal(failed.raw.includes(SAVED), false);
  assert.match(failed.json.detail, /•••/);
  // No key saved for Sonarr: the key is required.
  assert.equal((await m.post('/Download/Servarr/Resources', admin, { Service: 'sonarr', Url: `${m.outbound.url}/sonarr`, Saved: true })).status, 400);
  assert.equal((await m.post('/Download/Servarr/Resources', alice, { Service: 'radarr', Url: `${m.outbound.url}/radarr`, Saved: true })).status, 403);
  m.set({ RadarrApiKey: '' });
  m.outbound.reset();
});

test('Diagnostics: no secret in any detail', async () => {
  m.set({ DownloadBackend: 'servarr', RadarrUrl: `http://${SAVED}.invalid`, RadarrApiKey: SAVED });
  const res = await m.get('/Diagnostics', admin);
  assert.equal(res.status, 200);
  assert.equal(res.raw.includes(SAVED), false);
  assert.match(res.raw, /•••\.invalid/, 'the host was quoted, masked');
  m.set({ DownloadBackend: 'none', RadarrUrl: '', RadarrApiKey: '' });
});

await run(() => m.close());
