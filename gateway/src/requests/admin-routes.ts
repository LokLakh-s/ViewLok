// The administrators' download and library tools, JellyCrowd's routes and shapes (no visibility nor
// rate-limit filter, as there):
//   - Maintenance/Media… (JC/Api/LibraryMaintenanceController.cs): the library's titles with their
//     owner counts, and the immediate deletion of one - everywhere since 02/10 (removal.ts: Radarr/Sonarr,
//     the Jellyfin item and its files, the requests within its scope), where JellyCrowd left the backend;
//   - Maintenance/Items/{id}/Removal and …/Remove (ViewLok's own): « Supprimer partout » on any item of the
//     library (a movie, a series, a season, an episode), what it would delete first;
//   - Maintenance/Unowned (ViewLok's own): what the unowned cleanup (unowned.ts) would delete now;
//   - Maintenance/Duplicates (ViewLok's own): the movies and episodes in more than one file, and an episode's copy
//     deleted (library/duplicates.ts);
//   - Download/Test, Download/Servarr/Resources (JC/Api/DownloadController.cs);
//   - Diagnostics (JC/Services/DiagnosticsService.cs) about ViewLok, Diagnostics/Export: ViewLok's
//     data as JSON (never the settings, so no secret), Diagnostics/Backup: a copy of the database
//     next to it (ViewLok's).

import { accessSync, constants, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { brand } from '../brand/index.js';
import { body, message, noContent, notFound, ok, problem, queryBool, routeGuid, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import { backupDatabase } from '../backup.js';
import { parseResults } from '../catalog/parse.js';
import type { Db } from '../db.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { Duplicates } from '../library/duplicates.js';
import type { LibraryIndex } from '../library/index.js';
import type { UserDirectory } from '../members/directory.js';
import { countEnabledIndexers, type ServarrClient } from '../servarr/client.js';
import { scrubSecrets, type SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { DownloadDispatcher } from './dispatcher.js';
import { requestDto, type RequestRecord } from './model.js';
import type { MediaRemoval, RemovalOutcome } from './removal.js';
import { overlaps } from './scope.js';
import type { RequestStore } from './store.js';
import type { UnownedSweep } from './unowned.js';

export interface AdminRoutesDeps {
  db: Db;
  store: RequestStore;
  index: LibraryIndex;
  jellyfin: JellyfinClient;
  dispatcher: DownloadDispatcher;
  servarr: ServarrClient;
  settings: SettingsStore;
  tmdb: CachingTmdbClient;
  log: FastifyBaseLogger;
  active: () => boolean;
  /** Where lokview.db lives (null: in memory, as in tests). */
  dataDir: string | null;
  now: () => Date;
  removal: MediaRemoval;
  unowned: UnownedSweep;
  directory: UserDirectory;
  duplicates: Duplicates;
}

/** The detail of an error and its causes, " → " between them (DownloadController.cs:57-61). */
function detailOf(err: unknown): string {
  let detail = (err as Error)?.message ?? String(err);
  for (let inner = (err as { cause?: unknown })?.cause; inner instanceof Error; inner = (inner as { cause?: unknown }).cause) detail += ` → ${inner.message}`;
  return detail;
}

export interface DiagnosticResult {
  Name: string;
  Status: string;
  Detail: string;
}

/** FormatBytes (DiagnosticsService.cs:308-320). */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

const INACTIVE = `${brand.name} does not act yet (LOKVIEW_ACTIVE is off): nothing is deleted.`;

/** A deletion that did not happen: 502, Radarr/Sonarr or Jellyfin having failed (409 if wanted again). */
function failed(reply: Parameters<typeof problem>[0], outcome: Exclude<RemovalOutcome, { done: true }>) {
  if (outcome.failed === 'purge') return problem(reply, 502, 'Radarr/Sonarr could not remove it: nothing was deleted.');
  if (outcome.failed === 'jellyfin') return problem(reply, 502, `Radarr/Sonarr done, but Jellyfin could not delete the item: ${outcome.detail}`);
  return problem(reply, 409, outcome.detail);
}

export function adminDownloadRoutes(r: Router, d: AdminRoutesDeps) {
  const adminOnly = { access: 'admin' as const };

  /**
   * GET Maintenance/Media?orphansOnly= (:154-185): owners counted on overlapping scopes (a title
   * flagged for deletion still counts); orphans first, then the largest.
   */
  r.get('/Maintenance/Media', adminOnly, (req, reply) => {
    const orphansOnly = queryBool(req, 'orphansOnly');
    const owners = d.store.all().filter((x) => x.status === 'Available');
    const list = d.index.listLibraryMedia().map((m) => ({
      JellyfinItemId: m.jellyfinItemId, TmdbId: m.tmdbId, MediaType: m.mediaType, Season: m.season, Title: m.title, SizeBytes: m.sizeBytes,
      OwnerCount: owners.filter((o) => o.tmdbId === m.tmdbId && o.mediaType === m.mediaType && overlaps(m.season, null, o.season, o.episode)).length,
    })).filter((m) => !orphansOnly || m.OwnerCount === 0);
    list.sort((a, b) => a.OwnerCount - b.OwnerCount || b.SizeBytes - a.SizeBytes);
    return ok(reply, list);
  });

  /**
   * POST Maintenance/Media/{itemId}/Delete (:195-210): the item and its files at once, then the
   * requests pointing at it (exact id). Refused while ViewLok does not act (LOKVIEW_ACTIVE).
   */
  r.post('/Maintenance/Media/:itemId/Delete', adminOnly, async (req, reply, caller) => {
    if (!d.active()) return problem(reply, 503, INACTIVE);
    const target = await d.removal.target((req.params as { itemId: string }).itemId);
    if (!target) return notFound(reply);
    const outcome = await d.removal.remove(target, { reason: 'Deleted everywhere by an administrator', by: caller.name });
    return outcome.done ? noContent(reply) : failed(reply, outcome);
  });

  /** GET Maintenance/Duplicates: every movie and episode in more than one file, each file and whether Sonarr or Radarr knows it. */
  r.get('/Maintenance/Duplicates', adminOnly, async (_req, reply, caller) => {
    let list;
    try {
      list = await d.duplicates.list(caller.id);
    } catch (err) {
      d.log.warn({ err: (err as Error).message }, 'duplicates: the library could not be read');
      return problem(reply, 503, 'The library cannot be reached right now.');
    }
    return ok(reply, list.map((x) => ({
      ItemId: x.itemId, Type: x.type, Name: x.name, SeriesName: x.seriesName, SeasonNumber: x.seasonNumber, EpisodeNumber: x.episodeNumber,
      Backend: x.backend,
      Files: x.files.map((f) => ({
        ItemId: f.itemId, Path: f.path, Size: f.sizeBytes, DateCreated: f.addedAt, KnownByBackend: f.knownByBackend, Deletable: f.deletable,
      })),
    })));
  });

  /** POST Maintenance/Duplicates/{fileItemId}/Delete: an episode's copy that Sonarr does not know. Refused while ViewLok does not act. */
  r.post('/Maintenance/Duplicates/:itemId/Delete', adminOnly, async (req, reply, caller) => {
    if (!d.active()) return problem(reply, 503, INACTIVE);
    const itemId = routeGuid((req.params as { itemId: string }).itemId);
    if (itemId === null) return notFound(reply);
    try {
      const outcome = await d.duplicates.deleteCopy(itemId, caller.id, caller.name);
      return outcome.done ? noContent(reply) : problem(reply, outcome.status, outcome.detail);
    } catch (err) {
      d.log.warn({ itemId, err: (err as Error).message }, 'duplicates: the copy could not be deleted');
      return problem(reply, 503, 'Jellyfin could not delete the file.');
    }
  });

  /** GET Maintenance/Items/{itemId}/Removal: what « Supprimer partout » would delete (works while inactive). */
  r.get('/Maintenance/Items/:itemId/Removal', adminOnly, async (req, reply) => {
    const target = await d.removal.target((req.params as { itemId: string }).itemId);
    if (!target) return notFound(reply);
    const plan = d.removal.plan(target);
    const people = async (list: RequestRecord[]) => Promise.all(list.map(async (x) => ({
      Id: x.id, UserId: x.userId, UserName: await d.directory.name(x.userId), Status: x.status, Season: x.season, Episode: x.episode,
    })));
    return ok(reply, {
      ItemId: target.itemId, Kind: target.kind, Name: target.name, SeriesName: target.seriesName,
      MediaType: target.scope?.mediaType ?? null, TmdbId: target.scope?.tmdbId ?? null, Season: target.scope?.season ?? null, Episode: target.scope?.episode ?? null,
      Backend: plan.backend, Active: d.active(), Removed: await people(plan.removed), Kept: await people(plan.kept),
    });
  });

  /** POST Maintenance/Items/{itemId}/Remove: « Supprimer partout ». Refused while ViewLok does not act. */
  r.post('/Maintenance/Items/:itemId/Remove', adminOnly, async (req, reply, caller) => {
    if (!d.active()) return problem(reply, 503, INACTIVE);
    const target = await d.removal.target((req.params as { itemId: string }).itemId);
    if (!target) return notFound(reply);
    const outcome = await d.removal.remove(target, { reason: 'Deleted everywhere by an administrator', by: caller.name });
    return outcome.done ? ok(reply, { RequestsRemoved: outcome.requestsRemoved }) : failed(reply, outcome);
  });

  /**
   * POST Maintenance/Unowned/Run {Force}: the unowned cleanup now; Force goes past the mass-deletion guard
   * (unowned.ts), after an administrator looked at the list. Refused while ViewLok does not act.
   */
  r.post('/Maintenance/Unowned/Run', adminOnly, async (req, reply) => {
    if (!d.active()) return problem(reply, 503, INACTIVE);
    const result = await d.unowned.run({ force: body(req)?.Force === true });
    return ok(reply, { Deleted: result.deleted, Failed: result.failed, Waiting: result.waiting, Refused: result.refused });
  });

  /** GET Maintenance/Unowned: what the unowned cleanup would delete now (works while inactive). */
  r.get('/Maintenance/Unowned', adminOnly, async (_req, reply) => {
    const plan = await d.unowned.plan();
    return ok(reply, {
      Libraries: plan.libraries.map((l) => ({ Id: l.id, Name: l.name })), Considered: plan.considered, Titles: plan.titles, Limit: plan.limit,
      Unexplained: plan.unexplained,
      Candidates: plan.candidates.map((c) => ({
        ItemId: c.target.itemId, Kind: c.target.kind, Name: c.target.name, SeriesName: c.target.seriesName,
        Season: c.target.scope?.season ?? null, Episode: c.target.scope?.episode ?? null, Library: c.libraryName, SizeBytes: c.sizeBytes, AddedAt: c.addedAt,
        DueAt: c.dueAt,
      })),
      Skipped: plan.skipped.map((x) => ({ ItemId: x.itemId, Name: x.name, Library: x.libraryName, Reason: x.reason })),
    });
  });

  /** POST Download/Test (:43-66): 204, or 400 with the reason. */
  r.post('/Download/Test', adminOnly, async (_req, reply) => {
    try {
      await d.dispatcher.testActive();
      return noContent(reply);
    } catch (err) {
      return problem(reply, 400, scrubSecrets(detailOf(err), d.settings.secretValues()));
    }
  });

  /**
   * POST Download/Servarr/Resources (:76-103): the folders and profiles of the address and key given. ViewLok's own
   * (09/12/2026): `Saved: true` instead of a key takes the one saved for that service, which never leaves the server.
   */
  r.post('/Download/Servarr/Resources', adminOnly, async (req, reply) => {
    const b = body(req);
    const url = stringField(b, 'Url') ?? '';
    const sonarr = (stringField(b, 'Service') ?? '').toLowerCase() === 'sonarr';
    const saved = d.settings.get(sonarr ? 'SonarrApiKey' : 'RadarrApiKey');
    const key = b !== null && b.Saved === true ? (typeof saved === 'string' ? saved : '') : stringField(b, 'ApiKey') ?? '';
    if (b === null || !url.trim() || !key.trim()) return message(reply, 400, 'The instance URL and API key are required.');
    try {
      return ok(reply, await d.servarr.resources(url, key, sonarr));
    } catch (err) {
      return problem(reply, 400, scrubSecrets(detailOf(err), [key.trim(), ...d.settings.secretValues()]));
    }
  });

  /** GET Diagnostics (DiagnosticsService.RunAsync, :49-74). */
  r.get('/Diagnostics', adminOnly, async (_req, reply) => {
    const secrets = d.settings.secretValues();
    return ok(reply, (await diagnostics(d)).map((x) => ({ ...x, Detail: scrubSecrets(x.Detail, secrets) })));
  });

  /**
   * GET Diagnostics/Export: ViewLok's member data as one JSON document (JellyCrowd's four stores
   * first, under their names, then ViewLok's other tables); never the settings.
   */
  r.get('/Diagnostics/Export', adminOnly, (_req, reply) => {
    const rows = (sql: string) => d.db.prepare(sql).all();
    const bundle = {
      requests: d.store.all().map(requestDto),
      watchlist: rows('SELECT * FROM watchlist ORDER BY rowid'),
      notifications: rows('SELECT * FROM notifications ORDER BY rowid'),
      prefs: rows('SELECT * FROM member_prefs ORDER BY rowid'),
      reviews: rows('SELECT * FROM reviews ORDER BY rowid'),
      reports: rows('SELECT * FROM reports ORDER BY rowid'),
      polls: rows('SELECT * FROM polls ORDER BY rowid'),
      pollOptions: rows('SELECT * FROM poll_options ORDER BY rowid'),
      pollVotes: rows('SELECT * FROM poll_votes ORDER BY rowid'),
      quotaOverrides: rows('SELECT * FROM quota_overrides ORDER BY rowid'),
      groups: rows('SELECT * FROM user_groups ORDER BY rowid'),
      groupMembers: rows('SELECT * FROM user_group_members ORDER BY rowid'),
      childAccounts: rows('SELECT * FROM child_accounts ORDER BY rowid'),
      childParents: rows('SELECT * FROM child_parents ORDER BY rowid'),
      autoRequests: rows('SELECT * FROM auto_requests ORDER BY rowid'),
      history: rows('SELECT * FROM playback_history ORDER BY rowid'),
      // « J'aime » on titles not on ViewLok (social/likes.ts); those on it are Jellyfin's favorites.
      likes: rows('SELECT * FROM likes ORDER BY rowid'),
    };
    return reply.code(200).header('content-disposition', 'attachment; filename="lokview-backup.json"')
      .type('application/json; charset=utf-8').send(JSON.stringify(bundle, null, 2));
  });

  /** POST Diagnostics/Backup (ViewLok): a consistent copy of the database into <DATA_DIR>/backups. */
  r.post('/Diagnostics/Backup', adminOnly, async (_req, reply) => {
    if (!d.dataDir) return problem(reply, 503, 'The database is not on disk.');
    const made = await backupDatabase(d.db, join(d.dataDir, 'backups'), d.now());
    return ok(reply, { File: made.file.split('/').pop(), SizeBytes: made.sizeBytes });
  });
}

/** RunAsync (:49-74), about ViewLok: TMDB, the backend, the indexers, the switch, the data folder, the footprint. */
export async function diagnostics(d: AdminRoutesDeps): Promise<DiagnosticResult[]> {
  const s = d.settings.all();
  const out: DiagnosticResult[] = [];
  const result = (Name: string, Status: string, Detail: string) => out.push({ Name, Status, Detail });

  // CheckTmdbAsync (:229-250).
  if (!str(s.TmdbApiKey).trim()) result('TMDB', 'error', 'No API key set - the catalog cannot load. Set it in Settings.');
  else {
    try {
      const trending = parseResults(await d.tmdb.trending('en-US'));
      if (trending.length > 0) result('TMDB', 'ok', 'Connected (fetched trending titles).');
      else result('TMDB', 'warning', 'Connected, but no results were returned.');
    } catch (err) {
      result('TMDB', 'error', `TMDB request failed: ${(err as Error).message}`);
    }
  }

  // CheckDownloadBackendAsync (:252-272).
  const backend = str(s.DownloadBackend);
  if (!backend.trim() || backend.toLowerCase() === 'none') result('Download backend', 'info', 'None configured - approved requests are not dispatched anywhere.');
  else {
    try {
      await d.dispatcher.testActive();
      result('Download backend', 'ok', `${backend}: reachable.`);
    } catch (err) {
      result('Download backend', 'error', `${backend}: ${(err as Error).message}`);
    }
  }

  // CheckIndexersAsync (:108-175).
  if (backend.toLowerCase() === 'servarr') {
    const instances: [string, string, string, boolean][] = [];
    if (str(s.ProwlarrUrl).trim() && str(s.ProwlarrApiKey).trim()) instances.push(['Prowlarr', str(s.ProwlarrUrl), str(s.ProwlarrApiKey), true]);
    if (str(s.RadarrUrl).trim() && str(s.RadarrApiKey).trim()) instances.push(['Radarr', str(s.RadarrUrl), str(s.RadarrApiKey), false]);
    if (str(s.SonarrUrl).trim() && str(s.SonarrApiKey).trim()) instances.push(['Sonarr', str(s.SonarrUrl), str(s.SonarrApiKey), false]);
    if (instances.length > 0) {
      const parts: string[] = [];
      let worst = 'ok';
      const rank = (x: string) => (x === 'error' ? 2 : x === 'warning' ? 1 : 0);
      for (const [label, url, key, prowlarr] of instances) {
        try {
          const enabled = countEnabledIndexers(prowlarr ? await d.servarr.prowlarrIndexers(url, key) : await d.servarr.indexers(url, key));
          parts.push(`${label}: ${enabled} enabled`);
          if (enabled === 0 && rank('warning') > rank(worst)) worst = 'warning';
        } catch (err) {
          parts.push(`${label}: error (${(err as Error).message})`);
          worst = 'error';
        }
      }
      let detail = parts.join(' · ');
      if (!str(s.ProwlarrUrl).trim()) detail += ' (indexers are managed in Prowlarr and synced here)';
      if (worst === 'warning') detail += ' - an instance has no enabled indexer; its searches find nothing.';
      result('Indexers', worst, detail);
    }
  }

  // ViewLok's switch.
  result(brand.name, d.active() ? 'ok' : 'info', d.active()
    ? 'Active: requests go to the download backend, deletions and scheduled tasks run.'
    : 'Not active (LOKVIEW_ACTIVE is off): nothing goes to Radarr/Sonarr, nothing is deleted, no scheduled task runs.');

  // CheckDataFolder (:274-291), Footprint (:293-306), GrowthEstimateAsync (:186-223).
  if (d.dataDir) {
    try {
      mkdirSync(d.dataDir, { recursive: true });
      accessSync(d.dataDir, constants.W_OK);
      result('Data folder', 'ok', `Writable: ${d.dataDir}`);
    } catch (err) {
      result('Data folder', 'error', `Not writable (${d.dataDir}): ${(err as Error).message}`);
    }
    let size = 0;
    try {
      size = statSync(join(d.dataDir, 'lokview.db')).size;
    } catch {
      size = 0;
    }
    const count = (t: string) => (d.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    result('Storage footprint', 'info', `lokview.db ${formatBytes(size)} · requests ${count('requests')} · watchlist ${count('watchlist')} · notifications ${count('notifications')} · history ${count('playback_history')}`);
    const all = d.store.all();
    const users = new Set(all.map((x) => x.userId)).size;
    const perRequest = all.length > 0 ? size / all.length : 0;
    const recent = all.filter((x) => Date.parse(x.requestedAt) >= d.now().getTime() - 30 * 86_400_000).length;
    result('Storage growth', 'info', `~${formatBytes(Math.trunc(size / Math.max(1, users)))}/user (${users} users) · ~${formatBytes(Math.trunc(recent * perRequest))}/month (based on ${recent} requests in the last 30 days). Stores are bounded by caps + retention.`);
  }
  return out;
}
