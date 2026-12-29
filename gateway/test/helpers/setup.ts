// The gateway wired to a fake Jellyfin, with a clock under test control, an in-memory database and the log lines kept
// for inspection. The bricks' tests add their own (test/private/helpers.ts: a fake provider, signing in).

import { createServer } from 'node:net';
import { buildApp, type AppDeps } from '../../src/app.js';
import type { BrickLoader } from '../../src/bricks.js';
import { loadConfig, type Config } from '../../src/config.js';
import { openDb } from '../../src/db.js';
import { API_KEY, startFakeJellyfin, type FakeJellyfin } from './fake-jellyfin.js';

/** The header a ViewLok TV app sends. */
export const DEVICE = 'MediaBrowser Client="ViewLok", Device="Living room TV", DeviceId="tv-0001", Version="1.2.0"';

/** The header of a ViewLok app on another device. */
export const deviceHeader = (deviceId: string) => `MediaBrowser Client="ViewLok", Device="Device ${deviceId}", DeviceId="${deviceId}", Version="1.2.0"`;

export interface World {
  clock: { now: Date };
  jellyfin: FakeJellyfin;
  close(): Promise<void>;
}

export async function startWorld(start = '2026-10-01T10:00:00.000Z'): Promise<World> {
  const clock = { now: new Date(start) };
  const jellyfin = await startFakeJellyfin();
  return { clock, jellyfin, close: () => jellyfin.close() };
}

/** A local port nothing listens on. */
export async function deadPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

/** The app's dependencies, and for the bricks' tests (test/private/) what reads the bricks from the same environment. */
export type TestDeps = AppDeps & { loadBricks?: BrickLoader };

export function makeApp(world: World, env: Record<string, string> = {}, deps: TestDeps = {}) {
  const full: Record<string, string> = {
    JELLYFIN_URL: world.jellyfin.url,
    JELLYFIN_API_KEY: API_KEY,
    DATA_DIR: '/nonexistent',
    LOG_LEVEL: 'debug',
    // A test that wants them says so.
    WATCH_JELLYFIN: 'false',
    VIEWLOK_ACTIVE: 'false',
    ...env,
  };
  const config: Config = loadConfig(full);
  const logs: string[] = [];
  const db = openDb(':memory:');
  const { loadBricks, ...appDeps } = deps;
  const app = buildApp(config, {
    db,
    now: () => world.clock.now,
    logStream: { write: (line) => void logs.push(line) },
    rateLimit: { max: 1000, windowMs: 60_000 },
    ...appDeps,
    ...(loadBricks ? { bricks: loadBricks(full) } : {}),
  });

  return {
    app,
    db,
    config,
    logs,
    /** The environment the app was configured with (the bricks read theirs from it). */
    env: full,

    async close() {
      await app.close();
      db.close();
    },
  };
}

export type TestApp = ReturnType<typeof makeApp>;
