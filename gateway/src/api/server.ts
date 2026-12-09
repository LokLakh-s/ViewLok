// The member and admin API of ViewLok's server (step 2 of docs/sortie-jellycrowd/README.md):
// JellyCrowd's routes and shapes, under /lokview-api/ (nginx strips the prefix), wired to the
// database, TMDB, the library index and Jellyfin. Built with the app (app.ts).

import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { HistoryRecorder, HistoryStore } from '../activity/history.js';
import { ViewLokTasks, taskRoutes, type TaskId } from '../admin/tasks.js';
import { Hooks } from '../hooks.js';
import { HiddenResumeStore } from '../activity/resume.js';
import { activityRoutes } from '../activity/routes.js';
import { StatsService, statsRoutes } from '../activity/stats.js';
import { adminRoutes } from '../admin/routes.js';
import { SettingsAdmin } from '../admin/settings.js';
import { ContentRestrictionService, isRestricted, restrictionFor } from '../catalog/restriction.js';
import { MovieShelves } from '../catalog/shelves.js';
import { MemberLibrary } from '../catalog/member-library.js';
import { catalogRoutes } from '../catalog/routes.js';
import { SagaRegistry } from '../catalog/saga-registry.js';
import { WikipediaBios } from '../catalog/people.js';
import { SubtitleService } from '../subtitles/service.js';
import { subtitleRoutes } from '../subtitles/routes.js';
import { SubtitleTranslator } from '../subtitles/translator.js';
import { ollamaChat, type ChatFn } from '../subtitles/ollama.js';
import { CatalogService, type SeriesStructure } from '../catalog/service.js';
import type { Db } from '../db.js';
import { downloadRoutes, Downloads } from '../downloads/routes.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { ActivityLog } from '../members/activity.js';
import { ServerSettings, UserDirectory } from '../members/directory.js';
import { MemberPolicy } from '../members/policy.js';
import { PrefsStore } from '../members/prefs.js';
import { settingsRoutes } from '../members/settings-routes.js';
import { Bell, type BellListener } from '../notify/bell.js';
import { notificationRoutes } from '../notify/routes.js';
import { NotificationService, type NotificationDeps } from '../notify/service.js';
import { QuotaUsage } from '../quota/usage.js';
import { SettingsStore } from '../settings.js';
import { FriendStore, friendRoutes } from '../social/friends.js';
import { PlaylistShares, PlaylistShareStore } from '../social/playlists.js';
import { autoCollections } from '../library/collections.js';
import { PollStore, pollRoutes } from '../social/polls.js';
import { remindReports, ReportStore, reportRoutes } from '../social/reports.js';
import { ReviewStore, reviewRoutes } from '../social/reviews.js';
import { LikedReleases } from '../social/liked-releases.js';
import { LikeService, LikeStore, likeRoutes } from '../social/likes.js';
import { WatchlistStore, watchlistRoutes } from '../social/watchlist.js';
import { join } from 'node:path';
import { brand } from '../brand/index.js';
import { SiteBrand, useSiteBrand } from '../brand/site.js';
import { siteBrandRoutes } from '../brand/site-routes.js';
import { introRoutes } from '../intros/routes.js';
import { IntroStore } from '../intros/store.js';
import { CachingTmdbClient, TmdbClient } from '../tmdb.js';
import { parseDetails } from '../catalog/parse.js';
import type { WatchEvent } from '../watch/watcher.js';
import type { SpaceReading } from '../quota/space.js';
import { createRequestsModule } from '../requests/module.js';
import { ServarrClient } from '../servarr/client.js';
import { SeriesMappingStore } from '../servarr/series-mapping.js';
import { servarrSeriesStructure } from '../servarr/structure.js';
import { CallerResolver } from './caller.js';
import { MemberRateLimiter } from './guard.js';
import { router } from './router.js';

export interface MemberApiOptions {
  db: Db;
  jellyfin: JellyfinClient;
  index: LibraryIndex;
  log: FastifyBaseLogger;
  now: () => Date;
  /** LOKVIEW_ACTIVE: ViewLok acts (Radarr/Sonarr, deletions, scheduled tasks). */
  active?: boolean;
  /** Whether the library index can be trusted (the Jellyfin watch's first full sweep succeeded). */
  libraryReady?: () => boolean;
  /** Where lokview.db lives (backups, diagnostics); null in memory. */
  dataDir?: string | null;
  /** For tests: TMDB's address, the SMTP sender, the text channels, the series structure. */
  tmdbBaseUrl?: string;
  sendEmail?: NotificationDeps['sendEmail'];
  textNotifiers?: NotificationDeps['textNotifiers'];
  /** The e-mail of a member's provider account (links.ts): their notifications' default address. */
  accountEmail?: NotificationDeps['accountEmail'];
  /** ViewLok's address (SITE_URL): the e-mails' buttons and banner (notify/email.ts). */
  siteUrl?: string;
  /** Told of every bell entry, and of those read or cleared: a brick's relay; absent: none. */
  bellListener?: BellListener;
  seriesStructure?: (tmdb: CachingTmdbClient) => SeriesStructure;
  /** For tests: what answers Wikidata and Wikipédia (a person's biography, catalog/people.ts). */
  fetchWikipedia?: typeof fetch;
  /** For tests: what answers in Ollama's place (subtitles translated live, subtitles/translator.ts), and its waits. */
  chat?: ChatFn;
  translatorSleep?: (ms: number) => Promise<void>;
  /** For tests: Sonarr's monitor-confirm wait, the follow-up's delay. */
  settle?: () => Promise<void>;
  followUpDelayMs?: number;
  /** The bricks' hooks into these services (hooks.ts); none: the core alone. */
  hooks?: Hooks;
  /** A folder on the disk the media are on, for the storage guard (config.ts storagePath, quota/space.ts). */
  storagePath?: string | null;
  /** For tests: what that disk says (quota/space.ts readSpace). */
  readSpace?: (path: string) => SpaceReading | null;
}

export function registerMemberApi(app: FastifyInstance, o: MemberApiOptions) {
  const now = o.now;
  const clock = () => now().getTime();
  const settings = new SettingsStore(o.db, now);
  const hooks = o.hooks ?? new Hooks();
  const policy = new MemberPolicy(o.db);
  const callers = new CallerResolver({ jellyfin: o.jellyfin, now: clock });
  const directory = new UserDirectory(o.jellyfin, clock);
  const server = new ServerSettings(o.jellyfin, clock);
  const prefs = new PrefsStore(o.db);
  const activity = new ActivityLog(o.db, now);
  const tmdb = new CachingTmdbClient(new TmdbClient({ apiKey: () => String(settings.get('TmdbApiKey') ?? ''), baseUrl: o.tmdbBaseUrl }), clock);
  const bell = new Bell(o.db, now, o.bellListener ?? null);
  const notifications = new NotificationService({
    settings, bell, prefs, directory, activity, tmdb, log: o.log, now, sendEmail: o.sendEmail, textNotifiers: o.textNotifiers, accountEmail: o.accountEmail,
    siteUrl: o.siteUrl,
  });
  const restrictions = new ContentRestrictionService(tmdb, () => server.metadataCountry());
  const servarr = new ServarrClient();
  // Sonarr's numbering when it is the backend (SeriesStructureProvider), TMDB's otherwise.
  const structure = (o.seriesStructure ?? ((t: CachingTmdbClient) => servarrSeriesStructure(t, servarr, () => settings.all(), o.log, new SeriesMappingStore(o.db))))(tmdb);
  // Documentaires and Humoristes (catalog/shelves.ts, 15/11/2026): what a film is filed as, told to the members.
  const filed = (shelf: Parameters<Hooks['routedShelf']>[0]) => hooks.routedShelf(shelf, settings.all());
  const shelves = new MovieShelves(tmdb, filed, o.log);
  const catalog = new CatalogService(tmdb, o.index, o.db, restrictions, structure, now, filed);
  const history = new HistoryStore(o.db);
  const recorder = new HistoryRecorder({ store: history, settings, jellyfin: o.jellyfin, log: o.log });
  const resume = new HiddenResumeStore(o.db, now);
  const reports = new ReportStore(o.db, now);
  const stats = new StatsService({ db: o.db, history, jellyfin: o.jellyfin, quota: new QuotaUsage(o.db, settings, policy, o.index, hooks), now });
  const admin = new SettingsAdmin(o.db, settings, policy);

  // Playlists shared with friends (social/playlists.ts): a member's shares to take back go after their next call.
  let playlistShares: PlaylistShares | null = null;
  const r = router(app, {
    callers, policy, settings, limiter: new MemberRateLimiter(clock), log: o.log,
    afterCaller: (caller, authorization) => playlistShares?.sweep(caller, authorization),
  });
  // The site's own brand (brand/site.ts): its files beside the database; in memory with it.
  const siteBrand = new SiteBrand({ dir: o.dataDir ? join(o.dataDir, 'brand') : null, editable: brand.siteBrand });
  useSiteBrand(siteBrand);
  siteBrandRoutes(r, siteBrand, o.log);
  // The intros before a film or a first episode (intros/store.ts): their videos beside the database too.
  introRoutes(app, r, { store: new IntroStore({ dir: o.dataDir ? join(o.dataDir, 'intros') : null, now }), settings, log: o.log });
  const watchlist = new WatchlistStore(o.db, now);
  const memberLibrary = new MemberLibrary(o.jellyfin, clock);
  // « J'aime » on any title (social/likes.ts): ViewLok's own, before the changeover too; they seed "Pour toi".
  const likes = new LikeService({
    store: new LikeStore(o.db, now), index: o.index, jellyfin: o.jellyfin, library: memberLibrary, log: o.log,
    policyOf: async (userId) => (await directory.find(userId))?.policy ?? null,
  });
  likeRoutes(r, likes, o.log);
  const sagas = new SagaRegistry({ catalog, index: o.index, jellyfin: o.jellyfin, settings, log: o.log, now: clock });
  catalogRoutes(r, catalog, policy, memberLibrary, (caller) => likes.seeds(caller), new WikipediaBios({ log: o.log, fetchFn: o.fetchWikipedia }), sagas);
  const subtitleService = new SubtitleService({ db: o.db, jellyfin: o.jellyfin, log: o.log, now });
  // Subtitles translated live by the local LLM (subtitles/translator.ts, 17/11/2026): what ViewLok read of the tracks
  // names their language when the file does not; a file deposited or removed shifts the tracks' numbers.
  const translator = new SubtitleTranslator({
    db: o.db, jellyfin: o.jellyfin, settings, log: o.log, chat: o.chat ?? ollamaChat(), now: clock, sleep: o.translatorSleep,
    readings: async (itemId, mediaSourceId, userId) => new Map((await subtitleService.insights(itemId, mediaSourceId, userId))
      .map((t) => [t.index, { language: t.language, hearingImpaired: t.hearingImpaired }])),
    changed: (itemId) => subtitleService.forget(itemId),
  });
  subtitleRoutes(r, { subtitles: subtitleService, translator, jellyfin: o.jellyfin, activity, log: o.log, now: clock });
  settingsRoutes(r, settings, policy, now, (caller) => hooks.visibilityOf(caller),
    // « Mauvais média » (requests/bad-media.ts, 12/11/2026): while ViewLok acts, Radarr or Sonarr set up, never for a child.
    (caller) => o.active === true && !isChild(caller.id) && requests.badMedia.enabled());
  // A child account (decided 03/10): its wish list within its age limit, no review, no report (its parents file them).
  const isChild = (userId: string) => policy.childOf(userId) !== null;
  watchlistRoutes(r, watchlist, async (userId, mediaType, tmdbId) => {
    const child = policy.childOf(userId);
    if (!child) return null;
    const user = await directory.find(userId).catch(() => null);
    const restriction = restrictionFor(user?.policy ?? null, child.maxAge);
    return !isRestricted(restriction) || restrictions.isAllowed(restriction, mediaType, tmdbId);
  });
  // Friends (social/friends.ts, 20/10/2026): their names on the reviews among what they open.
  const friends = new FriendStore(o.db, now);
  playlistShares = new PlaylistShares({
    store: new PlaylistShareStore(o.db, now), friends, jellyfin: o.jellyfin, directory, notifications, isChild, log: o.log, now: clock,
    enabled: () => settings.get('PlaylistsEnabled') === true,
  });
  playlistShares.routes(r);
  const shares = playlistShares;
  friendRoutes(r, { store: friends, directory, notifications, isChild, onUnfriended: (caller, header, other) => shares.unfriended(caller, header, other) });
  reviewRoutes(r, new ReviewStore(o.db, now), settings, isChild, (x, y) => friends.areFriends(x, y),
    async (mediaType, tmdbId) => parseDetails(await tmdb.details(mediaType, tmdbId, 'fr-FR'), mediaType)?.Title || null);
  reportRoutes(r, { store: reports, activity, notifications, log: o.log, isChild, take: (caller, report, ua) => hooks.takesReport(caller, report, ua) });
  pollRoutes(r, { store: new PollStore(o.db, now), policy, directory, notifications, activity, now });
  notificationRoutes(r, { bell, prefs, notifications, activity, accountEmail: o.accountEmail, secrets: () => settings.secretValues() });
  activityRoutes(r, { history, resume, prefs, settings, server, jellyfin: o.jellyfin, log: o.log });
  statsRoutes(r, stats);
  // « Collections » (library/collections.ts): Jellyfin's automatic collections follow the switch, at each save.
  const syncCollections = autoCollections({ jellyfin: o.jellyfin, settings, log: o.log });
  adminRoutes(r, { admin, settings, policy, jellyfin: o.jellyfin, directory, activity, log: o.log, onSaved: () => void syncCollections(),
    hiddenActivity: () => hooks.hiddenActivity });
  // Downloads (asked 20/10/2026): Jellyfin's "Télécharger" and ViewLok's, a number a day and a speed.
  const downloads = new Downloads({ db: o.db, jellyfin: o.jellyfin, callers, settings, log: o.log, now });
  downloadRoutes(app, r, downloads, callers);
  // « Sorties de ce que j'aime » (social/liked-releases.ts, 10/11/2026): a task of the requests' scheduler below.
  const likedReleases = new LikedReleases({ db: o.db, titlesOf: (userId) => likes.titlesOf(userId), directory, prefs, notifications, tmdb, index: o.index, log: o.log, now });

  // Step 3: requests, quotas, Radarr/Sonarr, deletions and their tasks.
  const active = o.active === true;
  const usage = new QuotaUsage(o.db, settings, policy, o.index, hooks);
  const requests = createRequestsModule({
    db: o.db, router: r, jellyfin: o.jellyfin, index: o.index, settings, members: policy, prefs, notifications, activity, directory, server, tmdb,
    restrictions, watchlist, usage, structure, log: o.log, now, active: () => active,
    libraryReady: o.libraryReady ?? (() => false), dataDir: o.dataDir ?? null, storagePath: o.storagePath ?? null, readSpace: o.readSpace, servarr,
    settle: o.settle, followUpDelayMs: o.followUpDelayMs, likedReleases, hooks, shelves,
  });
  // ViewLok's own tasks on the administrators' dashboard (admin/tasks.ts, 20/10/2026): the requests' here, the genres'
  // and the live TV's added by app.ts.
  const tasks = new ViewLokTasks();
  for (const id of ['dispatch', 'deletion'] as const satisfies readonly TaskId[]) {
    tasks.add({ id, state: () => requests.scheduler.stateOf(id)!, run: () => requests.scheduler.trigger(id) });
  }
  taskRoutes(r, tasks);

  // The report reminder, every hour (JC/Tasks/ReportReminderTask.cs:85-97), and the bell's prune (notify/bell.ts).
  let reminder: NodeJS.Timeout | null = null;
  const remind = async () => {
    try {
      bell.pruneExpired();
    } catch (err) {
      o.log.warn({ err: (err as Error).message }, 'bell prune failed');
    }
    return remindReports({ store: reports, settings, notifications, log: o.log, now })
      .catch((err: unknown) => o.log.warn({ err: (err as Error).message }, 'report reminder failed'));
  };
  // Auto subtitles replaced by French ones, or whose file went: looked for every six hours.
  let subtitleSweep: NodeJS.Timeout | null = null;
  app.addHook('onReady', async () => {
    reminder = setInterval(() => void remind(), 3600_000);
    reminder.unref();
    translator.resume();
    subtitleSweep = setInterval(() => void translator.sweep(), 6 * 3600_000);
    subtitleSweep.unref();
    requests.start();
    // A switch changed while the gateway was down.
    if (active) void syncCollections();
    o.log.info({ active }, active ? 'ViewLok acts (LOKVIEW_ACTIVE): requests, deletions and tasks on' : 'ViewLok does not act yet (LOKVIEW_ACTIVE off): nothing goes to Radarr/Sonarr, nothing is deleted');
  });
  app.addHook('onClose', async () => {
    if (reminder) clearInterval(reminder);
    if (subtitleSweep) clearInterval(subtitleSweep);
    translator.stop();
    requests.stop();
  });

  return {
    settings, notifications, catalog, history, recorder, resume, callers, directory, stats, admin, remind, requests, policy, prefs, restrictions, downloads,
    tasks, likedReleases,
    /** Subtitles translated live by the local LLM (subtitles/translator.ts). */
    translator,
    /** The site's own brand (brand/site.ts): the site's page bears its name (site.ts). */
    siteBrand,
    // For the bricks (bricks.ts): the member API's router, its clients, who is a child, the hooks, the activity log,
    // ViewLok's folder, the members' quota and the library index.
    router: r, servarr, tmdb, isChild, hooks, activity, dataDir: o.dataDir ?? null, usage, index: o.index,
    /** What the Jellyfin watch tells the member features: playbacks for the history and "Continue watching". */
    onWatchEvent(e: WatchEvent): void {
      requests.onWatchEvent(e);
      // A liked title arrived: liked there (social/likes.ts), whether ViewLok acts or not.
      if (e.kind === 'title-added') void likes.onTitleAdded(e.title);
      if (e.kind !== 'playback-started' && e.kind !== 'playback-progress' && e.kind !== 'playback-stopped') return;
      try {
        resume.onPlayback(e);
      } catch (err) {
        o.log.debug({ err: (err as Error).message }, 'continue watching: a playback could not be handled');
      }
      void recorder.handle(e);
    },
  };
}

export type MemberApi = ReturnType<typeof registerMemberApi>;
