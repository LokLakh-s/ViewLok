// The gateway's HTTP surface. A factory, so that tests run it against fake servers.
//
//   GET  /health     liveness probe
//   GET  /server     what an app reads before anyone signs in: where Jellyfin is (serverinfo.ts)
//   GET  /apps       the apps to install, from the project's releases (releases.ts)
//   POST /ClientLog  what an app reports of its own failures, for the log (clientlog.ts)
//   the member and admin API (api/server.ts): JellyCrowd's routes and shapes (Catalog/…,
//                    Watchlist, Comments/…, Reports/…, Polls/…, Notifications/…, History/…,
//                    Stats/…, Settings/…, Admin/Settings, Groups, Logs), as app.memberApi
//
// With WEB_DIR, the web app too: those routes are then under /lokview-api/ (site.ts).
//
// And the bricks (bricks.ts) the entry point hands it: what they give first (the identity provider's side of the
// accounts, accounts.ts), then their routes, listeners and tasks.

import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { type Db } from './db.js';
import { openDbWithRecovery } from './backup.js';
import { sendError } from './errors.js';
import { SeriesGenres } from './genres/job.js';
import { OmdbClient } from './genres/omdb.js';
import { JellyfinClient, normalizeId } from './jellyfin.js';
import { normalizeIp } from './net.js';
import { RateLimiter } from './ratelimit.js';
import { LibraryIndex } from './library/index.js';
import { SeriesMappingStore } from './servarr/series-mapping.js';
import { registerKidsRoutes } from './kids/routes.js';
import type { KidsContext } from './kids/service.js';
import { PinStore } from './kids/pin.js';
import { ChildStore } from './kids/store.js';
import { JellyfinWatcher } from './watch/watcher.js';
import { playbackFacts } from './watch/playback.js';
import { brand } from './brand/index.js';
import { Releases } from './releases.js';
import { ServerInfo } from './serverinfo.js';
import { registerSite, siteRewrite, siteVersion } from './site.js';
import { LogFiles, tee } from './logfiles.js';
import { registerRequestLog, requestFacts } from './requestlog.js';
import { parseClientReport } from './clientlog.js';
import { registerMemberApi, type MemberApi, type MemberApiOptions } from './api/server.js';
import { banner, BANNER_PATH } from './notify/email.js';
import { problem } from './api/http.js';
import { noProviderAccounts, type ProviderAccounts } from './accounts.js';
import { Hooks } from './hooks.js';
import type { Base, Brick } from './bricks.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** What follows Jellyfin (library index, playback); null with WATCH_JELLYFIN=false. */
    watcher: JellyfinWatcher | null;
    /** The member and admin API's services (api/server.ts). */
    memberApi: MemberApi;
  }
}

export interface AppDeps {
  /** The link and session database; by default <DATA_DIR>/lokview.db, closed with the app. */
  db?: Db;
  /** The clock: token lifetimes, access schedules, link and session times. */
  now?: () => Date;
  /** Where the log lines go (default: stdout). */
  logStream?: { write(line: string): void };
  /** Sign-in attempts allowed per client address and window (default: 20 a minute): the bricks' and the profiles'. */
  rateLimit?: { max: number; windowMs: number };
  /** For tests: the member API's outbound ends (TMDB, SMTP, text channels, series structure) and timings. */
  memberApi?: Pick<MemberApiOptions, 'tmdbBaseUrl' | 'sendEmail' | 'textNotifiers' | 'seriesStructure' | 'settle' | 'followUpDelayMs' | 'libraryReady' | 'fetchWikipedia' | 'chat' | 'translatorSleep'>;
  /** For tests: GitHub (releases.ts). */
  fetchReleases?: typeof fetch;
  /** The parts kept out of the core (bricks.ts), registered once the core's services exist. None: the core alone. */
  bricks?: readonly Brick[];
}

const fail = sendError;

export function buildApp(config: Config, deps: AppDeps = {}): FastifyInstance {
  // stdout, and the daily files of <DATA_DIR>/logs that outlive the container (logfiles.ts).
  const logStream = deps.logStream
    ?? (config.logRetentionDays > 0 ? tee(process.stdout, new LogFiles({ dir: join(config.dataDir, 'logs'), retentionDays: config.logRetentionDays })) : undefined);
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // Fastify logs no header nor body by default; this keeps it so should a
      // serializer ever change. Tokens are never logged anywhere.
      redact: ['req.headers.authorization'],
      ...(logStream ? { stream: logStream } : {}),
    },
    // One line per request instead, with the app and the member (requestlog.ts).
    logController: new LogController({ disableRequestLogging: true }),
    // Only listed proxies may tell the client's address (X-Forwarded-For): trusting any
    // hop would let a client forge its address, dodging the rate limit and passing for
    // a local one.
    trustProxy: config.trustedProxies.length > 0 ? config.trustedProxies : false,
    // An ID token is a few kilobytes.
    bodyLimit: 64 * 1024,
    ...(config.webDir ? { rewriteUrl: (req: { url?: string }) => siteRewrite(req.url ?? '/') } : {}),
  });

  let db = deps.db;
  if (!db) {
    // The database holds secrets (settings, server keys) and personal data: its folder is the owner's only.
    mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
    try {
      chmodSync(config.dataDir, 0o700);
    } catch {
      // A folder this user does not own (a mount): its own permissions stand.
    }
    // A corrupt database is moved aside and the newest backup restored (backup.ts).
    const owned = openDbWithRecovery(join(config.dataDir, 'lokview.db'), join(config.dataDir, 'backups'), app.log);
    app.addHook('onClose', async () => {
      owned.close();
    });
    db = owned;
  }

  const now = deps.now ?? (() => new Date());
  const jellyfin = new JellyfinClient(config.jellyfin.url, config.jellyfin.apiKey);
  const rateLimit = { max: deps.rateLimit?.max ?? 20, windowMs: deps.rateLimit?.windowMs ?? 60_000 };
  const bricks = deps.bricks ?? [];
  const base: Base = { app, config, db, jellyfin, log: app.log, now, rateLimit };
  // What the bricks give first (bricks.ts): the identity provider's side of the accounts, one brick at most.
  // Their other hooks (hooks.ts): asked by the core's services when they need them.
  let accounts: ProviderAccounts = noProviderAccounts;
  let accountsFrom: string | null = null;
  // A folder on the media's disk a brick knows, when STORAGE_PATH is not set (quota/space.ts).
  let storagePath: string | null = null;
  const hooks = new Hooks();
  for (const brick of bricks) {
    const given = brick.prepare?.(base) ?? {};
    if (given.quota) hooks.quota.push(given.quota);
    if (given.jobs) hooks.jobs.push(...given.jobs);
    if (given.visibility) hooks.visibility.push(given.visibility);
    if (given.ownsItem) hooks.ownsItem.push(given.ownsItem);
    if (given.onPlayback) hooks.onPlayback.push(given.onPlayback);
    if (given.memberQuota) hooks.memberQuota.push(given.memberQuota);
    if (given.storageView) hooks.storageViews.push(given.storageView);
    storagePath ??= given.storagePath ?? null;
    if (given.hidesActivity) hooks.hiddenActivity.push(...given.hidesActivity);
    if (given.movieFolder) hooks.movieFolder.push(given.movieFolder);
    if (given.filesShelf) hooks.filesShelf.push(given.filesShelf);
    if (given.moreMedia) hooks.moreMedia.push(given.moreMedia);
    if (given.onItemDeleted) hooks.onItemDeleted.push(given.onItemDeleted);
    if (given.takeReport) hooks.takeReport.push(given.takeReport);
    if (given.torrentFields) hooks.torrentFields.push(given.torrentFields);
    if (!given.accounts) continue;
    if (accountsFrom) throw new Error(`two bricks give the accounts: ${accountsFrom} and ${brick.name}`);
    accounts = given.accounts;
    accountsFrom = brick.name;
  }
  const children = new ChildStore(db);
  // The apps' reports (POST /ClientLog): a crashing loop must not flood the log.
  const reports = new RateLimiter(30, 60_000);
  registerRequestLog(app);

  const index = new LibraryIndex(db, new SeriesMappingStore(db));
  let watcher: JellyfinWatcher | null = null;
  const memberApi = registerMemberApi(app, {
    db, jellyfin, index, log: app.log, now, active: config.active, tmdbBaseUrl: config.tmdbUrl ?? undefined,
    // The index is trusted once the watch's first full sweep of this run succeeded.
    libraryReady: () => watcher?.ready === true, dataDir: deps.db ? null : config.dataDir,
    // A member's notifications go to their provider account's e-mail when they gave none (accounts.ts).
    accountEmail: (userId) => accounts.emailOf(normalizeId(userId) ?? userId),
    hooks,
    storagePath: config.storagePath ?? storagePath,
    bellListener: hooks.bellListener() ?? undefined,
    siteUrl: config.siteUrl,
    ...deps.memberApi,
  });
  app.decorate('memberApi', memberApi);
  // Child accounts: profiles, their own provider accounts, the administration (kids/).
  const kids: KidsContext = {
    config, jellyfin, store: children, pins: new PinStore(db, now), accounts, settings: memberApi.settings,
    restrictions: memberApi.restrictions, now,
    // A deleted child's requests in flight: cancelled as the member's own would be (withdrawn when they may have
    // reached Radarr/Sonarr).
    withdrawRequests: (userId) => {
      const { store, dispatcher } = memberApi.requests;
      let n = 0;
      for (const r of store.byUser(userId)) {
        if (r.status !== 'Pending' && r.status !== 'Approved') continue;
        if (!store.cancel(r.id, userId)) continue;
        n++;
        if (r.status === 'Approved' || r.dispatchedAt !== null) void dispatcher.cancel(r);
      }
      return n;
    },
  };
  registerKidsRoutes(app, kids, rateLimit);

  // Titles are logged and reconciled (step 3); playbacks feed the history, "Continue watching" (step 2),
  // the next season and the adaptive quota (step 3).
  if (config.watch.enabled) {
    const w = new JellyfinWatcher({
      jellyfin: jellyfin,
      index,
      db,
      log: app.log,
      now,
      libraryUser: config.watch.libraryUser,
      sweepMinutes: config.watch.sweepMinutes,
      fullSweepMinutes: config.watch.fullSweepMinutes,
    });
    w.on((e) => {
      if (e.kind.startsWith('title-')) app.log.info({ event: e }, 'library change');
      else if (e.kind === 'connection') app.log.debug({ event: e }, 'Jellyfin socket');
      // Every playback of every app, short ones too (a failure at the start lasts seconds), and how it streams.
      else if (e.kind === 'playback-started') app.log.info({ playback: playbackFacts(e) }, 'playback started');
      else if (e.kind === 'playback-stopped') app.log.info({ playback: playbackFacts(e) }, 'playback stopped');
      else if (e.kind === 'playback-progress' && e.streamChanged) app.log.info({ playback: playbackFacts(e) }, 'playback stream changed');
      else app.log.debug({ event: e }, 'playback');
      memberApi.onWatchEvent(e);
    });
    app.addHook('onReady', async () => {
      void w.start();
      app.log.info({ libraryEvents: config.watch.libraryUser ? 'socket' : 'sweeps only' }, 'Jellyfin watch on');
    });
    // Registered after the database's: stopped before it closes.
    app.addHook('onClose', async () => {
      w.stop();
    });
    watcher = w;
  }
  app.decorate('watcher', watcher);

  // The series' genres cut and completed with IMDb's (genres/job.ts, asked 17/10/2026): ViewLok acting, with a key.
  if (config.active && config.omdb.apiKey) {
    const genres = new SeriesGenres({ db, jellyfin: jellyfin, omdb: new OmdbClient(config.omdb.apiKey, config.omdb.url), log: app.log, now });
    memberApi.tasks.add({ id: 'genres', state: () => genres.state(), run: () => {
      if (genres.state().running) return 'running';
      void genres.run();
      return 'started';
    } });
    app.addHook('onReady', async () => {
      genres.start();
      app.log.info('series genres on: a minute from now, then every hour');
    });
    // Registered after the database's: stopped before it closes.
    app.addHook('onClose', async () => {
      genres.stop();
    });
  } else {
    app.addHook('onReady', async () => {
      app.log.info(config.active ? 'series genres off (OMDB_API_KEY not set): TMDB\'s stay' : 'series genres off (VIEWLOK_ACTIVE off)');
    });
  }

  // The bricks (bricks.ts), last: their listeners close before the database (onClose hooks run last registered first).
  for (const brick of bricks) brick.register({ ...base, memberApi, kids, accounts });
  app.addHook('onReady', async () => {
    app.log.info({ bricks: bricks.map((b) => b.name) }, bricks.length ? `bricks: ${bricks.map((b) => b.name).join(', ')}` : 'no brick: the core alone');
  });

  app.setNotFoundHandler((_req, reply) => fail(reply, 'not_found'));
  app.setErrorHandler((err, req, reply) => {
    // Framework refusals: malformed JSON, wrong content type, body too large…
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) {
      if (req.url.startsWith('/auth/')) return fail(reply, 'invalid_request');
      // The member API answers as ASP.NET does: 415 for another content type, 400 otherwise.
      return problem(reply, status === 415 ? 415 : 400);
    }
    req.log.error({ err }, 'unexpected error');
    return fail(reply, 'internal_error');
  });

  // Probed every few seconds: kept out of the info-level request log.
  app.get('/health', { logLevel: 'warn' }, async () => ({ ok: true }));

  if (config.webDir) registerSite(app, { dir: config.webDir, jellyfinPublicUrl: config.jellyfin.publicUrl });

  const serverInfo = new ServerInfo({ jellyfin, publicUrl: config.jellyfin.publicUrl, now, log: app.log });
  app.get('/server', async () => serverInfo.get());

  const releases = new Releases({
    repository: brand.releases, userAgent: brand.userAgent, site: config.webDir ? siteVersion(config.webDir) : null, fetchFn: deps.fetchReleases, now, log: app.log,
  });
  app.get('/apps', async () => releases.get());

  // ViewLok's banner at the top of its e-mails (notify/email.ts, 17/11/2026): an image, which no mail client recolours.
  // Read once; missing (a broken image), a 404 rather than a gateway that does not start.
  let mailBanner: Buffer | null | undefined;
  app.get(BANNER_PATH, { logLevel: 'warn' }, async (_req, reply) => {
    if (mailBanner === undefined) {
      try {
        mailBanner = banner();
      } catch (err) {
        app.log.error({ err: (err as Error).message }, 'the e-mails\' banner is missing from the image');
        mailBanner = null;
      }
    }
    if (!mailBanner) return reply.code(404).send();
    return reply.header('cache-control', 'public, max-age=604800').type('image/jpeg').send(mailBanner);
  });

  // A failure an app reports of itself (clientlog.ts): logged with its app, member and browser.
  app.post('/ClientLog', async (req, reply) => {
    const wait = reports.hit(normalizeIp(req.ip));
    if (wait > 0) return reply.code(429).header('retry-after', String(wait)).send();
    const report = parseClientReport(req.body);
    if (!report) return problem(reply, 400);
    try {
      req.lvUser = (await memberApi.callers.resolve(req.headers.authorization))?.name ?? null;
    } catch {
      // Jellyfin cannot tell who: the report still counts.
    }
    const ua = req.headers['user-agent']?.slice(0, 200) ?? null;
    const line = { report, request: requestFacts(req), ua };
    if (report.kind === 'warning') req.log.info(line, 'app report');
    else req.log.warn(line, 'app report');
    return reply.code(204).send();
  });

  return app;
}
