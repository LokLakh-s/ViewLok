// Step 3 of docs/sortie-jellycrowd/README.md, wired: requests, quotas, Radarr/Sonarr, availability,
// deletions, the next season, subtitles and version notices, and their scheduled tasks - built by
// the member API (api/server.ts) on its services.
//
// Everything that acts outside ViewLok's database - Radarr/Sonarr, deleting media, the scheduled
// tasks, the reactions to the Jellyfin watch - waits for LOKVIEW_ACTIVE and for the library index
// (the watch's first full sweep). The API answers either way.

import type { FastifyBaseLogger } from 'fastify';
import type { Router } from '../api/router.js';
import { FrenchUpgrade } from './french-upgrade.js';
import { HistoryStore } from '../activity/history.js';
import { backupDatabase } from '../backup.js';
import type { MovieShelves } from '../catalog/shelves.js';
import { restrictionFor, type ContentRestrictionService } from '../catalog/restriction.js';
import type { Db } from '../db.js';
import type { JellyfinClient } from '../jellyfin.js';
import { Duplicates } from '../library/duplicates.js';
import { IdentityCheck } from '../library/identity.js';
import { MappedCards } from '../library/mapped-cards.js';
import type { LibraryIndex } from '../library/index.js';
import { LibrarySync } from '../library/sync.js';
import { LibraryMembership } from '../library/membership.js';
import type { ActivityLog } from '../members/activity.js';
import type { ServerSettings, UserDirectory } from '../members/directory.js';
import type { MemberPolicy } from '../members/policy.js';
import type { PrefsStore } from '../members/prefs.js';
import type { NotificationService } from '../notify/service.js';
import { QuotaService } from '../quota/service.js';
import { SpaceGuard, type SpaceReading } from '../quota/space.js';
import type { QuotaUsage } from '../quota/usage.js';
import { ServarrClient } from '../servarr/client.js';
import { ServarrDownloadClient } from '../servarr/download-client.js';
import { profileResolver } from '../servarr/profile.js';
import { SeriesMappingStore } from '../servarr/series-mapping.js';
import { ImportBlockedRecovery } from '../servarr/import-blocked.js';
import { DownloadsService } from '../servarr/downloads.js';
import { PackFallback } from '../servarr/pack-fallback.js';
import { StalledRecovery } from '../servarr/stalled.js';
import { ServarrStatusService } from '../servarr/status.js';
import type { SettingsStore } from '../settings.js';
import type { WatchlistStore } from '../social/watchlist.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { SeriesStructure } from '../catalog/service.js';
import type { WatchEvent } from '../watch/watcher.js';
import { adminDownloadRoutes } from './admin-routes.js';
import { EpisodeAirDateRefresher } from './air-dates.js';
import { MovieReleaseRefresher } from './movie-release.js';
import { RequestCreationService } from './creation.js';
import { DeletionTask } from './deletion.js';
import { DownloadDispatcher } from './dispatcher.js';
import { ExpiryWarnings } from './expiry-warnings.js';
import { AvailabilityFollowUp } from './followup.js';
import { KeepPolicy } from './keep.js';
import { linkRequest } from './link.js';
import { KeyedLock } from './locks.js';
import { storageRoutes } from './storage-routes.js';
import { AutoRequestLedger, NextSeasonRequester } from './next-season.js';
import { RequestPolicy } from './policy.js';
import { QuotaHoldPromoter } from './promoter.js';
import { RequestReconciler } from './reconciler.js';
import { OwnershipService } from './ownership.js';
import { MediaRemoval } from './removal.js';
import { requestRoutes } from './routes.js';
import { RequestStore } from './store.js';
import { BadMediaService, badMediaRoutes } from './bad-media.js';
import { LeadingEdgeDebounce, TaskScheduler } from './tasks.js';
import { UnownedClock, UnownedSweep } from './unowned.js';
import { Hooks } from '../hooks.js';
import { join } from 'node:path';

export interface RequestsModuleOptions {
  db: Db;
  router: Router;
  jellyfin: JellyfinClient;
  index: LibraryIndex;
  settings: SettingsStore;
  members: MemberPolicy;
  prefs: PrefsStore;
  notifications: NotificationService;
  activity: ActivityLog;
  directory: UserDirectory;
  server: ServerSettings;
  tmdb: CachingTmdbClient;
  restrictions: ContentRestrictionService;
  watchlist: WatchlistStore;
  usage: QuotaUsage;
  structure: SeriesStructure;
  log: FastifyBaseLogger;
  now: () => Date;
  /** LOKVIEW_ACTIVE. */
  active: () => boolean;
  /** The library index can be trusted (the watch's first full sweep succeeded). */
  libraryReady: () => boolean;
  /** Where lokview.db lives; null in memory (tests). */
  dataDir: string | null;
  /** A folder on the disk the media are on, for the storage guard (config.ts storagePath); none: the guard holds nothing. */
  storagePath?: string | null;
  /** For tests: what that disk says (quota/space.ts readSpace). */
  readSpace?: (path: string) => SpaceReading | null;
  servarr?: ServarrClient;
  /** Waited between Sonarr's monitor-confirm attempts (tests: none). */
  settle?: () => Promise<void>;
  /** Delay of the subtitles and version follow-up (default 3 min). */
  followUpDelayMs?: number;
  /** « Sorties de ce que j'aime » (social/liked-releases.ts), built with the likes in api/server.ts. */
  likedReleases?: { run(): Promise<number> };
  /** The bricks' hooks (hooks.ts): their shares of the quota, their tasks, the items they own, the playbacks they follow. */
  hooks?: Hooks;
  /** What a film is filed as (catalog/shelves.ts): the requests say it. */
  shelves?: MovieShelves;
}

const MIN = 60_000;

/** The bell event of the storage guard's notices to the administrators. */
export const SPACE_EVENT = 'StorageGuard';

export function createRequestsModule(o: RequestsModuleOptions) {
  const { now, log } = o;
  const servarr = o.servarr ?? new ServarrClient();
  const store = new RequestStore(o.db, now);
  const policy = new RequestPolicy(o.members);
  // How long each member keeps their media (keep.ts, 20/10/2026).
  const keep = new KeepPolicy(o.settings, o.prefs, policy);
  const hooks = o.hooks ?? new Hooks();
  const quota = new QuotaService(o.db, store, o.index, o.settings, o.usage, now, hooks);
  // The storage guard (quota/space.ts, 09/12/2026): administrators told on their bell when it starts or stops holding.
  const space = new SpaceGuard({
    settings: o.settings, path: o.storagePath ?? null, reserved: () => quota.reservedTotalBytes(), read: o.readSpace, log, now: () => now().getTime(),
    tell: async (holding, st) => {
      const gb = (b: number) => String(Math.max(0, Math.round(b / 1e9)));
      for (const id of await o.directory.administrators().catch(() => [] as string[])) {
        o.notifications.bell(id, SPACE_EVENT, (t) => ({
          title: t('notif_space_title'),
          message: t(holding ? 'notif_space_holding' : 'notif_space_free').replaceAll('{free}', gb(st.FreeBytes - st.ReservedBytes)).replaceAll('{kept}', gb(st.ThresholdBytes)),
        }));
      }
    },
  });
  const titles = new KeyedLock();
  const users = new KeyedLock();
  const settingsNow = () => o.settings.all();
  const mappings = new SeriesMappingStore(o.db);
  const client = new ServarrDownloadClient({
    servarr, tmdb: o.tmdb, settings: settingsNow, profiles: profileResolver(store, o.prefs, settingsNow), settle: o.settle,
    mappings, log: (message) => log.info(message), now, movieFolder: (lookup, s) => hooks.movieFolderOf(lookup, s),
  });
  const dispatcher = new DownloadDispatcher({
    store, quota, client, settings: o.settings, notifications: o.notifications, activity: o.activity, directory: o.directory, titles, log, active: o.active, now,
    isChild: (userId) => policy.isChild(userId), space,
  });

  // ContentRestrictionService.For (:61-77): Jellyfin's policy of the member (null when it cannot be read) and the child's age.
  const restrictionOf = async (userId: string) => {
    const user = await o.directory.find(userId).catch(() => null);
    return restrictionFor(user?.policy ?? null, o.members.childOf(userId)?.maxAge ?? null);
  };
  const creator = new RequestCreationService({
    store, quota, policy, settings: o.settings, notifications: o.notifications, dispatcher, index: o.index, tmdb: o.tmdb, restrictions: o.restrictions,
    restrictionOf, users, log, now, space,
  });
  const promoter = new QuotaHoldPromoter(store, quota, dispatcher, o.notifications, log, space);
  const followUp = new AvailabilityFollowUp({
    settings: o.settings, prefs: o.prefs, index: o.index, jellyfin: o.jellyfin, server: o.server, tmdb: o.tmdb, notifications: o.notifications, log,
    delayMs: o.followUpDelayMs,
  });
  const reconciler = new RequestReconciler({
    store, index: o.index, notifications: o.notifications, dispatcher, tmdb: o.tmdb, settings: o.settings, log, now, followUp: (a) => followUp.schedule(a),
  });
  const removal = new MediaRemoval({ store, index: o.index, jellyfin: o.jellyfin, dispatcher, titles, activity: o.activity, log, onItemDeleted: (itemId) => hooks.itemDeleted(itemId) });
  // « Mauvais média » (bad-media.ts, 12/11/2026): a member's report blocklists the torrent, deletes the file, searches again.
  const badMedia = new BadMediaService({
    db: o.db, store, servarr, settings: settingsNow, jellyfin: o.jellyfin, index: o.index, titles, notifications: o.notifications,
    directory: o.directory, activity: o.activity, log, now,
    posterOf: async (mediaType, tmdbId) => {
      const d = (await o.tmdb.details(mediaType, tmdbId, 'fr-FR')) as { poster_path?: unknown } | null;
      return typeof d?.poster_path === 'string' ? d.poster_path : null;
    },
  });
  // ViewLok's (10/12/2026): Jellyfin's identification checked against Sonarr's and Radarr's (library/identity.ts).
  const identity = new IdentityCheck({
    servarr, jellyfin: o.jellyfin, tmdb: o.tmdb, settings: settingsNow, activity: o.activity, log, now,
    admins: () => o.directory.administrators(), bellOnce: (...a) => o.notifications.bellOnce(...a), owns: (ids) => hooks.owns(ids),
  });
  // ViewLok's (20/12/2026): a show filed as a season of another series, shown under its own name (library/mapped-cards.ts).
  const mappedCards = new MappedCards({
    db: o.db, index: o.index, mappings, jellyfin: o.jellyfin, tmdb: o.tmdb, suspect: (id) => identity.suspect(id),
    admins: () => o.directory.administrators(), log, now,
  });
  const unowned = new UnownedSweep({ jellyfin: o.jellyfin, clock: new UnownedClock(o.db), store, index: o.index, settings: o.settings, removal, activity: o.activity, log, now, mappings,
    identity, owns: (ids) => hooks.owns(ids) });
  const deletion = new DeletionTask({
    store, index: o.index, jellyfin: o.jellyfin, dispatcher, notifications: o.notifications, promoter, policy, settings: o.settings, log, now,
    warnings: new ExpiryWarnings(o.db, now), unowned, mappings, keep,
  });
  const airDates = new EpisodeAirDateRefresher(store, o.tmdb, log, now);
  const movieReleases = new MovieReleaseRefresher(store, o.tmdb, log, now);
  const stalled = new StalledRecovery({ servarr, client, store, settings: settingsNow, titles, log, now });
  const importBlocked = new ImportBlockedRecovery({
    servarr, mappings, settings: settingsNow, log, now,
    admins: () => o.directory.administrators(), bellOnce: (...a) => o.notifications.bellOnce(...a),
  });
  const status = new ServarrStatusService(servarr, client, settingsNow, log, now);
  const french = new FrenchUpgrade({ store, client, titles, log, now });
  const packs = new PackFallback({ servarr, scopes: client, store, settings: settingsNow, titles, log, now, mappings });
  const ledger = new AutoRequestLedger(o.db, now);
  const nextSeason = new NextSeasonRequester({
    settings: o.settings, prefs: o.prefs, structure: o.structure, index: o.index, tmdb: o.tmdb, creator, ledger, notifications: o.notifications,
    activity: o.activity, directory: o.directory, jellyfin: o.jellyfin, log, now,
  });

  const scheduler = new TaskScheduler([
    // ReconcileTask (JC/Tasks/ReconcileTask.cs:43-65): every 5 min, then the quota holds.
    { name: 'reconcile', intervalMs: () => 5 * MIN, firstDelayMs: MIN, acts: true, run: async () => {
      await reconciler.reconcile();
      await promoter.promote();
    } },
    // DownloadDispatchTask (JC/Tasks/DownloadDispatchTask.cs:47-75): air dates, due requests, stuck ones, stalled downloads;
    // ViewLok's own: downloads held back at import for their numbering or their name (import-blocked.ts).
    { name: 'dispatch', intervalMs: () => 5 * MIN, firstDelayMs: MIN, acts: true, run: async () => {
      await airDates.refresh();
      await movieReleases.refresh();
      await dispatcher.dispatchDue();
      await dispatcher.retryStuck();
      await stalled.recover();
      await importBlocked.recover();
    } },
    // DeletionTask (JC/Tasks/DeletionTask.cs:254-264): hourly in JellyCrowd, a setting here (15 min in production).
    { name: 'deletion', intervalMs: () => (o.settings.get('DeletionTaskIntervalMinutes') as number) * MIN, firstDelayMs: 2 * MIN, acts: true, run: () => deletion.run() },
    // ViewLok's (09/12/2026): the storage guard's notice to the administrators (quota/space.ts), hourly, then the requests it
    // held that may go on.
    { name: 'storage', intervalMs: () => 60 * MIN, firstDelayMs: 3 * MIN, acts: true, run: async () => {
      await space.watch();
      await promoter.promote();
    } },
    // ViewLok's (10/12/2026): Jellyfin's titles checked against Sonarr's and Radarr's folders, episodes without a number
    // numbered (library/identity.ts); hourly, the first a minute after the start (the unowned cleanup waits for it).
    { name: 'identity', intervalMs: () => 60 * MIN, firstDelayMs: MIN, acts: true, run: () => identity.run() },
    // ViewLok's (20/12/2026): the cards of the shows filed as a season of another series (library/mapped-cards.ts); every
    // 10 min, after the first identity check: one of them just arrived is soon under its own name.
    { name: 'mapped-cards', intervalMs: () => 10 * MIN, firstDelayMs: 2 * MIN, acts: true, run: () => mappedCards.run() },
    // ViewLok's (26/10/2026): the French, or the original language, a file was kept without, looked for
    // again each day (french-upgrade.ts).
    { name: 'french-upgrade', intervalMs: () => 24 * 60 * MIN, firstDelayMs: 20 * MIN, acts: true, run: () => french.run() },
    // ViewLok's (28/10/2026): a season taken out of an integral or a multi-season pack Sonarr will not take (pack-fallback.ts).
    // Every 5 min (30 until 09/11/2026): a pass with nothing to look for only reads Sonarr's queue.
    { name: 'packs', intervalMs: () => 5 * MIN, firstDelayMs: 10 * MIN, acts: true, run: () => packs.fallback() },
    // ViewLok's (10/11/2026): the members told of the releases of what they like (social/liked-releases.ts), every 6 h:
    // a season's first day or a sequel's is told the same morning.
    ...(o.likedReleases ? [{ name: 'liked-releases', intervalMs: () => 6 * 60 * MIN, firstDelayMs: 15 * MIN, acts: true, run: () => o.likedReleases!.run() }] : []),
    // The bricks' (hooks.ts).
    ...hooks.jobs,
    // ViewLok's (12/11/2026): the bad media reported followed (bad-media.ts): a failed deletion tried again, a replacement seen.
    { name: 'bad-media', intervalMs: () => 5 * MIN, firstDelayMs: 4 * MIN, acts: true, run: () => badMedia.run() },
    // ViewLok's: a copy of the database each day (backup.ts); acts on nothing but ViewLok's own folder.
    { name: 'backup', intervalMs: () => 24 * 60 * MIN, firstDelayMs: 10 * MIN, acts: false, run: async () => {
      if (o.dataDir) await backupDatabase(o.db, join(o.dataDir, 'backups'), now());
    } },
  ], { active: o.active, libraryReady: o.libraryReady, log });

  // The index read again after « Relier à un film » (link.ts), at once rather than at the watch's next message.
  const linkSync = new LibrarySync({ jellyfin: o.jellyfin, index: o.index, log, now });
  const history = new HistoryStore(o.db);
  const membership = new LibraryMembership(o.jellyfin, () => now().getTime(), log);
  const ownership = new OwnershipService({
    store, index: o.index, notifications: o.notifications, activity: o.activity, directory: o.directory, dispatcher, tmdb: o.tmdb, users, log, now,
    lastPlayed: () => history.lastPlayedByItem(), libraries: () => membership.map(),
  });
  requestRoutes(o.router, {
    store, creator, dispatcher, quota, status, index: o.index, settings: o.settings, policy, members: o.members, notifications: o.notifications,
    activity: o.activity, directory: o.directory, watchlist: o.watchlist, users, ownership, keep, packs, now, shelves: o.shelves,
    moreMedia: hooks.moreMedia.length ? (userId) => hooks.moreMediaOf(userId) : undefined,
    link: (requestId, itemId, caller) => linkRequest({
      store, jellyfin: o.jellyfin, reconcile: () => reconciler.reconcile(),
      refresh: async (id, whole) => { await (whole ? linkSync.fullSweep() : linkSync.applyLibraryChanged({ ItemsUpdated: [id] })); },
    }, requestId, itemId, caller),
    downloads: new DownloadsService({ servarr, settings: settingsNow, store, directory: o.directory, log, fields: hooks.torrentFields[0], now: () => now().getTime() }),
  });
  storageRoutes(o.router, { space, quota, members: o.members, directory: o.directory, extensions: hooks.storageViews });
  const duplicates = new Duplicates({ jellyfin: o.jellyfin, servarr, settings: settingsNow, index: o.index, activity: o.activity, log });
  adminDownloadRoutes(o.router, {
    db: o.db, store, index: o.index, jellyfin: o.jellyfin, dispatcher, servarr, settings: o.settings, tmdb: o.tmdb, log, active: o.active, dataDir: o.dataDir, now,
    removal, unowned, directory: o.directory, duplicates,
  });

  badMediaRoutes(o.router, { service: badMedia, directory: o.directory, isChild: (userId) => policy.isChild(userId), active: o.active, log });

  const debounce = new LeadingEdgeDebounce(5000, () => now().getTime());

  return {
    store, policy, quota, creator, dispatcher, reconciler, deletion, removal, unowned, identity, promoter, followUp, airDates, stalled, status, nextSeason, scheduler, space, users, client, badMedia,
    /**
     * What the Jellyfin watch tells the requests, while ViewLok acts: a library change reconciles
     * at once (LibraryEventEntryPoint, debounced on the leading edge); a playback start may ask for
     * the next season; the bricks are told of playing time (hooks.ts, onPlayback).
     */
    onWatchEvent(e: WatchEvent): void {
      if (!scheduler.canAct()) return;
      if (e.kind === 'title-added' || e.kind === 'title-removed') {
        if (debounce.hit()) void reconciler.reconcile().catch((err: unknown) => log.warn({ err: (err as Error).message }, 'real-time reconciliation failed'));
      } else if (e.kind === 'playback-started') {
        void nextSeason.onPlaybackStarted(e);
      } else if (e.kind === 'playback-progress' || e.kind === 'playback-stopped') {
        hooks.playback(e, (err) => log.warn({ err: err.message }, 'a brick could not handle a playback'));
      }
    },
    start(): void {
      scheduler.start();
    },
    stop(): void {
      scheduler.stop();
      followUp.stop();
    },
  };
}

export type RequestsModule = ReturnType<typeof createRequestsModule>;
