// Bricks: the parts of a ViewLok gateway kept out of its core (docs/VERSION-PUBLIQUE.md). A brick adds to the core
// through what it is handed here (routes, listeners of its own, tasks); the core never names one. The entry point
// (server.ts) says which bricks run: none in the public gateway.

import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { ProviderAccounts } from './accounts.js';
import type { MemberApi } from './api/server.js';
import type { BellListener } from './notify/bell.js';
import type { MovieShelf } from './catalog/shelves.js';
import { ConfigError, type Config, type Env } from './config.js';
import type { Db } from './db.js';
import type { JellyfinClient } from './jellyfin.js';
import type { QuotaShare, VisibilityFields } from './hooks.js';
import type { KidsContext } from './kids/service.js';
import type { ScheduledTask } from './requests/tasks.js';
import type { Json } from './servarr/client.js';
import type { TorrentFields } from './servarr/downloads.js';
import type { StorageExtension } from './requests/storage-routes.js';
import type { TakeReport } from './social/reports.js';
import type { Settings } from './settings.js';
import type { PlaybackEvent } from './watch/playback.js';

/** What the core hands a brick before its services exist (Brick.prepare). */
export interface Base {
  app: FastifyInstance;
  config: Config;
  db: Db;
  jellyfin: JellyfinClient;
  log: FastifyBaseLogger;
  now: () => Date;
  /** Sign-in attempts allowed per client address and window (AppDeps.rateLimit). */
  rateLimit: { max: number; windowMs: number };
}

/** What the core hands a brick once its services exist (Brick.register). */
export interface Core extends Base {
  memberApi: MemberApi;
  /** The child accounts' services (kids/). */
  kids: KidsContext;
  /** The identity provider's side of the accounts (accounts.ts): noProviderAccounts without one. */
  accounts: ProviderAccounts;
}

/** What a brick gives the core before its services are built (its hooks, hooks.ts, answer later, when asked). */
export interface Provided {
  /** The identity provider's side of the accounts (accounts.ts): one brick at most gives it. */
  accounts?: ProviderAccounts;
  /** What it holds of a member's quota. */
  quota?: QuotaShare;
  /** Its tasks, run with the requests' (requests/module.ts). */
  jobs?: ScheduledTask[];
  /** Its fields of a member's Settings/Visibility: its entries in the app's menu. */
  visibility?: VisibilityFields;
  /** A library item it owns, by its ProviderIds: never deleted as nobody's. */
  ownsItem?: (providerIds: unknown) => boolean;
  /** Told of each playback's progress and stop, while ViewLok acts. */
  onPlayback?: (e: PlaybackEvent) => void | Promise<void>;
  /** A member's quota in place of the default one (never over an administrator's choice, a group's or a child's); null: none. */
  memberQuota?: (userId: string) => number | null;
  /** What it adds to the administrators' storage screen. */
  storageView?: StorageExtension;
  /** A folder on the media's disk, for the storage guard, when STORAGE_PATH is not set. */
  storagePath?: string | null;
  /** Activity categories it shows elsewhere: left out of the administrators' page. */
  hidesActivity?: string[];
  /** The Radarr folder it puts a movie in, from Radarr's lookup; null: the usual one. */
  movieFolder?: (lookup: Json, settings: Settings) => string | null;
  /** The member's media of its own that are no requests, shown with them in Mes médias. */
  moreMedia?: (userId: string) => Promise<object[]>;
  /** A library item an administrator deleted: what of its own ends with it. */
  onItemDeleted?: (itemId: string) => Promise<void>;
  /** Told of every bell entry, and of those read or cleared (notify/bell.ts). */
  bell?: BellListener;
  /** Whether it files a film on that shelf (catalog/shelves.ts): the members are told so. */
  filesShelf?: (shelf: MovieShelf, settings: Settings) => boolean;
  /** A member's new report taken elsewhere (social/reports.ts): true, taken; false, the core keeps it. */
  takeReport?: TakeReport;
  /** Its torrent client, with fields of its own (servarr/downloads.ts): its steps, and whether it sees the site's alone. */
  torrentFields?: TorrentFields;
}

export interface Brick {
  /** Its name, in the logs. */
  readonly name: string;
  /** The ports of its own listeners (never published), checked against the gateway's and each other's. */
  readonly ports?: ReadonlyArray<{ variable: string; port: number }>;
  /** Gives the core what it needs to build its services (Provided): first, once. */
  prepare?(base: Base): Provided;
  /** Adds its routes, listeners, tasks and hooks: once the core's services exist, before the app is ready. */
  register(core: Core): void;
}

/** Reads the bricks' settings from the environment: every problem thrown at once (ConfigError), as loadConfig does. */
export type BrickLoader = (env: Env) => Brick[];

/** No brick: the public gateway. */
export const noBricks: BrickLoader = () => [];

/** No two listeners on one port: the gateway's (PORT) and the bricks'. */
export function checkPorts(config: Config, bricks: readonly Brick[]): void {
  const taken = new Map<number, string>([[config.port, 'PORT']]);
  const problems: string[] = [];
  for (const { variable, port } of bricks.flatMap((b) => b.ports ?? [])) {
    const other = taken.get(port);
    if (other) problems.push(`${variable} must differ from ${other} (both ${port})`);
    else taken.set(port, variable);
  }
  if (problems.length > 0) throw new ConfigError(problems);
}

/**
 * A brick's listener of its own beside the gateway (never published): open once the app is ready, closed with it.
 * Registered after the database's hook (buildApp registers bricks last): onClose hooks run last registered first, so
 * the listener closes before the database.
 */
export function listenBeside(core: Core, server: FastifyInstance, port: number, what: string,
  around: { opened?(): void; closing?(): void } = {}): void {
  core.app.addHook('onReady', async () => {
    await server.listen({ port, host: core.config.host });
    around.opened?.();
    core.log.info({ port }, `${what} listening`);
  });
  core.app.addHook('onClose', async () => {
    around.closing?.();
    await server.close();
  });
}
