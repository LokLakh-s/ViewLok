// Where a call goes (lib/serverRoute.ts): JellyCrowd's routes to ViewLok's server, the clients that follow it, and the
// settings read and saved through ViewLok's own route (Admin/Settings).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowdTarget } from '@/lib/serverRoute';
import { createJellyfinClient } from '@/lib/jellyfin/client';
import { createJellyCrowdClient } from '@/lib/jellycrowd/client';
import {
  createRawHttp, loadConfig, LOKVIEW_SETTINGS_PATH, saveConfig, SettingsConflictError, SettingsRejectedError, type SettingsTransport,
} from '@/lib/jellycrowd/admin/settings/api';
import type { ConfigSnapshot } from '@/lib/jellycrowd/admin/settings/config';
import { STORAGE_FIELDS, TAB_FIELDS } from '@/lib/jellycrowd/admin/settings/fields';
import { fieldsIn, type FieldGroup } from '@/lib/jellycrowd/admin/settings/form';

test('crowdTarget: JellyCrowd\'s paths go to ViewLok\'s server, prefix dropped; any other path stays', async () => {
  assert.deepEqual(await crowdTarget('https://tv.example', '/JellyCrowd/Requests/Mine'), { base: '/lokview-api', path: '/Requests/Mine' });
  assert.deepEqual(await crowdTarget('https://tv.example', '/JellyCrowd'), { base: '/lokview-api', path: '/' });
  assert.deepEqual(await crowdTarget('https://tv.example', '/Users/Me'), { base: 'https://tv.example', path: '/Users/Me' });
  assert.deepEqual(await crowdTarget('https://tv.example', '/JellyCrowdish'), { base: 'https://tv.example', path: '/JellyCrowdish' });
});

test('the clients follow the route: Jellyfin\'s for the admin screens, JellyCrowd\'s for the members', async () => {
  const urls: string[] = [];
  const fetchFn = async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return new Response('[]');
  };
  const route = crowdTarget;
  const jf = createJellyfinClient({ baseUrl: 'https://tv.example', authorization: () => 'x', fetchFn, route });
  await jf.request('GET', '/JellyCrowd/Requests');
  await jf.request('GET', '/Items', { query: { ids: 'a' } });
  const jc = createJellyCrowdClient({ baseUrl: 'https://tv.example', authorization: () => 'x', fetchFn, route });
  await jc.get('/Catalog/Trending', { language: 'fr-FR' });
  assert.deepEqual(urls, ['/lokview-api/Requests', 'https://tv.example/Items?ids=a', '/lokview-api/Catalog/Trending?language=fr-FR']);
});

function lokviewServer(answer: (method: string, path: string, body: unknown) => Response) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method: init?.method ?? 'GET', url: String(input), body });
    return answer(init?.method ?? 'GET', String(input), body);
  };
  const options = { baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Token="tok"', fetchFn, route: crowdTarget };
  const transport: SettingsTransport = { client: createJellyfinClient(options), raw: createRawHttp(options) };
  return { calls, transport };
}

const SNAPSHOT = { RequireApproval: true, TmdbApiKey: { redacted: true, set: true, fingerprint: 'hmac' } } as unknown as ConfigSnapshot;

test('settings: read from Admin/Settings as the server redacted them, saved as operations', async () => {
  const s = lokviewServer((method) => (method === 'GET' ? Response.json(SNAPSHOT) : Response.json({ ...SNAPSHOT, RequireApproval: false })));
  assert.equal(LOKVIEW_SETTINGS_PATH, '/JellyCrowd/Admin/Settings');
  assert.deepEqual(await loadConfig(s.transport), SNAPSHOT);
  const ops = [{ kind: 'set' as const, key: 'RequireApproval' as const, from: true, to: false }];
  const next = await saveConfig(s.transport, ops);
  assert.equal(next.RequireApproval, false);
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.url}`), ['GET /lokview-api/Admin/Settings', 'POST /lokview-api/Admin/Settings']);
  assert.deepEqual(s.calls[1]!.body, { Ops: ops }, 'only the operations travel: never the configuration, never a secret');
});

test('settings: a conflict (409) and a refused value (400) say so; nothing is sent again', async () => {
  const conflict = lokviewServer(() => Response.json({ Conflicts: [{ key: 'RequireApproval' }] }, { status: 409 }));
  await assert.rejects(saveConfig(conflict.transport, []), (e: unknown) => e instanceof SettingsConflictError && e.conflicts[0]!.key === 'RequireApproval');
  const rejected = lokviewServer(() => Response.json({ Problems: ['RateLimitPerMinute: must be 0 or more'] }, { status: 400 }));
  await assert.rejects(saveConfig(rejected.transport, []), (e: unknown) => e instanceof SettingsRejectedError && e.problems.length === 1);
  assert.equal(rejected.calls.length, 1);
});

test('fieldsIn: only the settings the server has; a block left empty goes', () => {
  const groups = [
    { heading: null, fields: [{ kind: 'check', key: 'RequireApproval' }, { kind: 'check', key: 'SkipIntroEnabled' }] },
    { heading: null, fields: [{ kind: 'check', key: 'BrandingPresetHideBackdrop' }] },
  ] as unknown as FieldGroup[];
  const kept = fieldsIn(groups, SNAPSHOT);
  assert.equal(kept.length, 1);
  assert.deepEqual(kept[0]!.fields.map((f) => f.key), ['RequireApproval']);
});

test('the Enfants folders: offered with ViewLok\'s server only (JellyCrowd has no such setting)', () => {
  const keysOf = (snapshot: ConfigSnapshot) => fieldsIn(TAB_FIELDS.download, snapshot).flatMap((g) => g.fields.map((f) => f.key));
  const jellycrowd = { RadarrRootFolderPath: '/movies', SonarrRootFolderPath: '/tv' } as unknown as ConfigSnapshot;
  assert.deepEqual(keysOf(jellycrowd).filter((k) => k.includes('Child')), []);
  const lokview = { ...jellycrowd, RadarrChildRootFolderPath: '', SonarrChildRootFolderPath: '/kids/tv' } as unknown as ConfigSnapshot;
  assert.deepEqual(keysOf(lokview).filter((k) => k.includes('Child')), ['RadarrChildRootFolderPath', 'SonarrChildRootFolderPath']);
});

test('the download backend: "webhook" and "script" offered with JellyCrowd only (ViewLok\'s server does not port them)', () => {
  const choicesOf = (snapshot: ConfigSnapshot) => fieldsIn(TAB_FIELDS.download, snapshot).flatMap((g) => g.fields)
    .flatMap((f) => (f.kind === 'select' && f.key === 'DownloadBackend' ? f.choices.map((c) => c.value) : []));
  const jellycrowd = { DownloadBackend: 'servarr', DownloadWebhookUrl: '', ScriptPath: '' } as unknown as ConfigSnapshot;
  assert.deepEqual(choicesOf(jellycrowd), ['none', 'webhook', 'servarr', 'script']);
  assert.deepEqual(choicesOf({ DownloadBackend: 'servarr' } as unknown as ConfigSnapshot), ['none', 'servarr']);
});

test('the notice before a lapse: offered with ViewLok\'s server only (Utilisateurs › Stockage since 09/12/2026)', () => {
  const keysOf = (snapshot: ConfigSnapshot) => fieldsIn(STORAGE_FIELDS, snapshot).flatMap((g) => g.fields.map((f) => f.key));
  assert.ok(!keysOf({ MediaExpiryDays: 90 } as unknown as ConfigSnapshot).includes('ExpiryWarningDays'));
  assert.ok(keysOf({ MediaExpiryDays: 90, ExpiryWarningDays: 7 } as unknown as ConfigSnapshot).includes('ExpiryWarningDays'));
});
