// The gateway with its member API wired to fakes: Jellyfin (accounts, tokens, items, sessions,
// configurations), TMDB and the outbound services (fake-http), SMTP (fake-smtp). Members get a
// session token as an app would, and call the API with the app's header.

import { textNotifiers } from '../../src/notify/channels.js';
import type { SettingValue } from '../../src/settings.js';
import type { BrickLoader } from '../../src/bricks.js';
import type { Db } from '../../src/db.js';
import type { MemberApiOptions } from '../../src/api/server.js';
import { startFakeHttp, type FakeHttp } from './fake-http.js';
import type { FakeUser } from './fake-jellyfin.js';
import { startFakeSmtp, type FakeSmtp } from './fake-smtp.js';
import { settle } from './harness.js';
import { makeApp, startWorld, type World } from './setup.js';

export interface Member {
  user: FakeUser;
  id: string;
  /** The app's Authorization header with the member's token. */
  header: string;
}

export interface Reply {
  status: number;
  raw: string;
  json: any;
  headers: Record<string, unknown>;
}

export async function startMembers(env: Record<string, string> = {}, memberApi: {
  fetchWikipedia?: typeof fetch; chat?: MemberApiOptions['chat']; translatorSleep?: MemberApiOptions['translatorSleep']; loadBricks?: BrickLoader;
  storagePath?: string; readSpace?: MemberApiOptions['readSpace'];
  /** The data folder (the database stays in memory): what keeps files beside it (the intros). */
  dataDir?: string;
  /** Told of the default quota a test sets, at the start too: a brick's tests whose quota comes before it. */
  defaultQuotaSet?: (db: Db, bytes: number) => void;
} = {}) {
  const world: World = await startWorld('2026-10-02T10:00:00.000Z');
  const tmdb: FakeHttp = await startFakeHttp();
  const outbound: FakeHttp = await startFakeHttp();
  const smtp: FakeSmtp = await startFakeSmtp();
  const t = makeApp(world, { DATA_DIR: '/nonexistent', ...env }, {
    memberApi: {
      tmdbBaseUrl: tmdb.url,
      textNotifiers: textNotifiers({ telegram: `${outbound.url}/telegram`, pushover: `${outbound.url}/pushover` }),
      // Wikipédia (a person's biography): never the real one in the tests; none unless a test says.
      fetchWikipedia: memberApi.fetchWikipedia ?? (async () => new Response('{}', { status: 503 })),
      // Ollama (subtitles translated live): never the real one; a test that translates gives its own.
      chat: memberApi.chat ?? (async () => { throw new Error('no LLM in the tests'); }),
      ...(memberApi.translatorSleep ? { translatorSleep: memberApi.translatorSleep } : {}),
      ...(memberApi.storagePath ? { storagePath: memberApi.storagePath, readSpace: memberApi.readSpace } : {}),
      ...(memberApi.dataDir ? { dataDir: memberApi.dataDir } : {}),
    },
    // The bricks under test (test/private/), read from the same environment.
    loadBricks: memberApi.loadBricks,
  });
  await t.app.ready();
  let devices = 0;

  const member = (name: string, policy: Record<string, unknown> = {}): Member => {
    const user = world.jellyfin.addUser(name, policy);
    const device = world.jellyfin.addDevice(`device-${++devices}`, user.Id, 'ViewLok');
    return { user, id: user.Id.toLowerCase(), header: `MediaBrowser Client="ViewLok", Device="Phone", DeviceId="${device.deviceId}", Version="0.7.0", Token="${device.accessToken}"` };
  };

  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, who: Member | null, payload?: unknown): Promise<Reply> => {
    const headers: Record<string, string> = {};
    if (who) headers.authorization = who.header;
    if (payload !== undefined) headers['content-type'] = 'application/json';
    const res = await t.app.inject({ method, url, headers, payload: payload === undefined ? undefined : JSON.stringify(payload) });
    let json: unknown = null;
    try {
      json = res.body ? JSON.parse(res.body) : null;
    } catch {
      json = null;
    }
    return { status: res.statusCode, raw: res.body, json, headers: res.headers };
  };

  memberApi.defaultQuotaSet?.(t.db, t.app.memberApi.settings.get('DefaultUserQuotaBytes') as number);

  return {
    world,
    jellyfin: world.jellyfin,
    tmdb,
    outbound,
    smtp,
    app: t.app,
    db: t.db,
    /** The gateway's log lines. */
    logs: t.logs,
    api: t.app.memberApi,
    member,
    get: (url: string, who: Member | null) => call('GET', url, who),
    post: (url: string, who: Member | null, payload?: unknown) => call('POST', url, who, payload),
    put: (url: string, who: Member | null, payload?: unknown) => call('PUT', url, who, payload),
    /** Writes settings directly (secrets included). */
    set(patch: Record<string, SettingValue>) {
      t.app.memberApi.settings.update(patch, { internal: true });
      if (typeof patch.DefaultUserQuotaBytes === 'number') memberApi.defaultQuotaSet?.(t.db, patch.DefaultUserQuotaBytes);
    },
    /** Lets fire-and-forget work (notifications) finish. */
    settle,
    async close() {
      await t.close();
      await tmdb.close();
      await outbound.close();
      await smtp.close();
      await world.close();
    },
  };
}

export type Members = Awaited<ReturnType<typeof startMembers>>;

export const tmdbPage = (results: unknown[]) => ({ page: 1, results, total_pages: 1, total_results: results.length });
