// « Mauvais média » (asked 12/11/2026, the administrator's choices that day): a member says a file Radarr or Sonarr
// downloaded is the wrong one (not the right title, the wrong language, a poor copy, a broken file). At once, under the
// title's lock: its torrent is marked failed where it was grabbed (Radarr/Sonarr blocklist it, so it is never taken
// again), the file is deleted there and Jellyfin told, and another is searched for. The request stays: the reconciler
// sends it back to « Approuvée » when the file goes, and the usual notice tells its owners when the replacement comes.
//   - Any adult member may report a movie or an episode Radarr/Sonarr downloaded (found by its file, as Doublons does:
//     library/duplicates.ts sameFile); one placed by hand, or whose torrent the history no longer names, cannot be.
//   - An episode of a pack: its torrent's other episodes still there are offered, to go with it (off by default).
//   - The report is kept (bad_media): the reporter and the media's owners see it in Réglages › Médias signalés, the
//     administrators everyone's in Modération; each of them may undo it. Undone: the torrent leaves the blocklist and,
//     while the media is still missing, that very torrent is grabbed again (its link read back from the history, never
//     kept here: Prowlarr's links carry its key); a replacement already there stays.
//   - The administrators and the owners hear of it in the bell; the reporter too when another undoes it.
//   - Every few minutes (the requests' scheduler): a file whose deletion failed is deleted again, and a report whose
//     media came back is « remplacé ».

import type { Database } from 'better-sqlite3';
import type { FastifyBaseLogger } from 'fastify';
import { brand } from '../brand/index.js';
import { bare, field, message, notFound, ok, problem, toJson } from '../api/http.js';
import type { Caller } from '../api/caller.js';
import type { Router } from '../api/router.js';
import { normalizeId, type JellyfinClient, type JellyfinItem } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import { sameFile } from '../library/duplicates.js';
import { parseProviderId, parseTmdbId } from '../library/sync.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { NotificationService } from '../notify/service.js';
import { firstObject, type Json, type ServarrClient } from '../servarr/client.js';
import { idOf, intOf } from '../servarr/parse.js';
import type { Settings } from '../settings.js';
import { titleKey, type KeyedLock } from './locks.js';
import type { Scope } from './model.js';
import { contains } from './scope.js';
import type { RequestStore } from './store.js';

export const BAD_MEDIA_REASONS = ['wrong_title', 'language', 'quality', 'broken'] as const;
export type BadMediaReason = (typeof BAD_MEDIA_REASONS)[number];
export type BadMediaStatus = 'searching' | 'replaced' | 'cancelled';
/** The bell's events: an administrator's (opens Modération), a member's (opens Réglages › Médias signalés). */
export const BAD_MEDIA_ADMIN_EVENT = 'BadMedia';
export const BAD_MEDIA_MEMBER_EVENT = 'BadMediaMine';
const MAX_NOTE = 500;

/** A file taken out: Sonarr's or Radarr's id, its episodes (Sonarr's ids and numbers), where each server has it. */
export interface BadFile {
  fileId: number;
  episodeIds: number[];
  season: number | null;
  episode: number | null;
  path: string;
  jellyfinPath: string | null;
  deleted: boolean;
}

export interface BadMedia {
  id: number;
  reporterId: string;
  reason: BadMediaReason;
  note: string | null;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  season: number | null;
  episode: number | null;
  posterPath: string | null;
  itemId: string;
  seriesItemId: string | null;
  backend: 'radarr' | 'sonarr';
  backendId: number;
  files: BadFile[];
  sourceTitle: string;
  downloadId: string;
  grabId: number;
  ownerIds: string[];
  status: BadMediaStatus;
  error: string | null;
  createdAt: string;
  replacedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
}

interface Row {
  id: number; reporter_id: string; reason: string; note: string | null; media_type: string; tmdb_id: number; title: string; season: number | null;
  episode: number | null; poster_path: string | null; item_id: string; series_item_id: string | null; backend: string; backend_id: number; files: string;
  source_title: string; download_id: string; grab_id: number; owner_ids: string; status: string; error: string | null; created_at: string;
  replaced_at: string | null; cancelled_at: string | null; cancelled_by: string | null;
}

const toReport = (r: Row): BadMedia => ({
  id: r.id, reporterId: r.reporter_id, reason: r.reason as BadMediaReason, note: r.note, mediaType: r.media_type === 'tv' ? 'tv' : 'movie', tmdbId: r.tmdb_id,
  title: r.title, season: r.season, episode: r.episode, posterPath: r.poster_path, itemId: r.item_id, seriesItemId: r.series_item_id,
  backend: r.backend === 'sonarr' ? 'sonarr' : 'radarr', backendId: r.backend_id, files: JSON.parse(r.files) as BadFile[], sourceTitle: r.source_title,
  downloadId: r.download_id, grabId: r.grab_id, ownerIds: JSON.parse(r.owner_ids) as string[], status: r.status as BadMediaStatus, error: r.error,
  createdAt: r.created_at, replacedAt: r.replaced_at, cancelledAt: r.cancelled_at, cancelledBy: r.cancelled_by,
});

export class BadMediaStore {
  constructor(private readonly db: Database, private readonly now: () => Date) {}

  create(r: Omit<BadMedia, 'id' | 'status' | 'createdAt' | 'replacedAt' | 'cancelledAt' | 'cancelledBy'>): BadMedia {
    const info = this.db.prepare(`INSERT INTO bad_media (reporter_id, reason, note, media_type, tmdb_id, title, season, episode, poster_path, item_id,
      series_item_id, backend, backend_id, files, source_title, download_id, grab_id, owner_ids, status, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching', ?, ?)`).run(
      r.reporterId, r.reason, r.note, r.mediaType, r.tmdbId, r.title, r.season, r.episode, r.posterPath, r.itemId, r.seriesItemId, r.backend,
      r.backendId, JSON.stringify(r.files), r.sourceTitle, r.downloadId, r.grabId, JSON.stringify(r.ownerIds), r.error, this.now().toISOString());
    return this.get(Number(info.lastInsertRowid))!;
  }

  get(id: number): BadMedia | null {
    const row = this.db.prepare('SELECT * FROM bad_media WHERE id = ?').get(id) as Row | undefined;
    return row ? toReport(row) : null;
  }

  /** Every report, the newest first. */
  all(): BadMedia[] {
    return (this.db.prepare('SELECT * FROM bad_media ORDER BY id DESC').all() as Row[]).map(toReport);
  }

  open(): BadMedia[] {
    return (this.db.prepare("SELECT * FROM bad_media WHERE status = 'searching' ORDER BY id").all() as Row[]).map(toReport);
  }

  /** The open report of a torrent, if any (two members reporting it at once). */
  openOf(downloadId: string): BadMedia | null {
    const row = this.db.prepare("SELECT * FROM bad_media WHERE download_id = ? AND status = 'searching' ORDER BY id DESC LIMIT 1").get(downloadId) as Row | undefined;
    return row ? toReport(row) : null;
  }

  /** What a member sees: what they reported, and what they had asked for that another reported. */
  ofMember(userId: string): BadMedia[] {
    return this.all().filter((r) => r.reporterId === userId || r.ownerIds.includes(userId));
  }

  update(id: number, patch: Partial<Pick<BadMedia, 'files' | 'status' | 'error' | 'replacedAt' | 'cancelledAt' | 'cancelledBy'>>): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    const put = (column: string, value: unknown) => {
      sets.push(`${column} = ?`);
      values.push(value);
    };
    if (patch.files !== undefined) put('files', JSON.stringify(patch.files));
    if (patch.status !== undefined) put('status', patch.status);
    if (patch.error !== undefined) put('error', patch.error);
    if (patch.replacedAt !== undefined) put('replaced_at', patch.replacedAt);
    if (patch.cancelledAt !== undefined) put('cancelled_at', patch.cancelledAt);
    if (patch.cancelledBy !== undefined) put('cancelled_by', patch.cancelledBy);
    if (sets.length) this.db.prepare(`UPDATE bad_media SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
  }
}

/** Why a media cannot be reported: not one Radarr/Sonarr downloaded (or not set up), its torrent not in their history. */
export type NotReportable = 'not_downloaded' | 'no_torrent';

/** A media as Radarr or Sonarr has it: its file, the torrent it came from, the torrent's other files still there. */
interface Located {
  backend: 'radarr' | 'sonarr';
  backendId: number;
  file: BadFile;
  others: BadFile[];
  grab: { id: number; sourceTitle: string; downloadId: string };
  scope: Scope;
  title: string;
  seriesItemId: string | null;
  tvdbId: number | null;
}

export interface BadMediaDeps {
  db: Database;
  store: RequestStore;
  servarr: ServarrClient;
  settings: () => Settings;
  jellyfin: JellyfinClient;
  index: LibraryIndex;
  titles: KeyedLock;
  notifications: NotificationService;
  directory: UserDirectory;
  activity: ActivityLog;
  /** A title's poster on TMDB ("/abc.jpg"), when no request has it. */
  posterOf?: (mediaType: string, tmdbId: number) => Promise<string | null>;
  log: FastifyBaseLogger;
  now: () => Date;
}

const str = (o: Json | null | undefined, k: string) => (typeof o?.[k] === 'string' ? (o[k] as string) : '');
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v : []).filter((o): o is Json => typeof o === 'object' && o !== null && !Array.isArray(o));
/** The history's data fields are text ("fileId": "123"). */
const dataInt = (record: Json, k: string): number | null => {
  const v = (record.data as Json | undefined)?.[k];
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
};
const pathOf = (item: JellyfinItem): string | null => {
  if (typeof item.Path === 'string' && item.Path) return item.Path;
  const source = (item.MediaSources ?? [])[0] as { Path?: unknown } | undefined;
  return typeof source?.Path === 'string' ? source.Path : null;
};
const label = (r: { title: string; season: number | null; episode: number | null }) =>
  r.season !== null && r.episode !== null ? `${r.title} · S${r.season}E${r.episode}` : r.title;

export class BadMediaService {
  readonly reports: BadMediaStore;

  constructor(private readonly d: BadMediaDeps) {
    this.reports = new BadMediaStore(d.db, d.now);
  }

  private backend(kind: 'radarr' | 'sonarr'): { url: string; key: string } | null {
    const s = this.d.settings();
    const [url, key] = kind === 'radarr' ? [s.RadarrUrl, s.RadarrApiKey] : [s.SonarrUrl, s.SonarrApiKey];
    return typeof url === 'string' && url.trim() && typeof key === 'string' && key.trim() ? { url, key } : null;
  }

  /** Whether Radarr or Sonarr is set up: the button's flag (Settings/Visibility). */
  enabled(): boolean {
    return this.backend('radarr') !== null || this.backend('sonarr') !== null;
  }

  /** Where a media is in Radarr or Sonarr, and its torrent; why not. Throws when they cannot be reached. */
  async locate(itemId: string): Promise<Located | NotReportable | null> {
    const id = normalizeId(itemId);
    if (!id) return null;
    const item = await this.d.jellyfin.item(id, 'ProviderIds,Path,MediaSources');
    if (!item || normalizeId(item.Id) !== id) return null;
    const jellyfinPath = pathOf(item);
    if (item.Type === 'Movie') return this.locateMovie(item, jellyfinPath);
    if (item.Type === 'Episode') return this.locateEpisode(item, jellyfinPath);
    return 'not_downloaded';
  }

  private async locateMovie(item: JellyfinItem, jellyfinPath: string | null): Promise<Located | NotReportable> {
    const at = this.backend('radarr');
    const tmdbId = parseTmdbId(item.ProviderIds);
    if (!at || tmdbId === null || !jellyfinPath) return 'not_downloaded';
    const movie = await this.d.servarr.movieByTmdb(at.url, at.key, tmdbId);
    const movieId = idOf(movie);
    const movieFile = firstObject(movie?.movieFile ?? null);
    const fileId = intOf(movieFile?.id);
    if (movieId === null || fileId === null || !sameFile(jellyfinPath, str(movieFile, 'path'), str(movieFile, 'relativePath'))) return 'not_downloaded';
    const file: BadFile = { fileId, episodeIds: [], season: null, episode: null, path: str(movieFile, 'path'), jellyfinPath, deleted: false };
    const grab = await this.grabOf(at, true, movieId, fileId);
    if (!grab) return 'no_torrent';
    return {
      backend: 'radarr', backendId: movieId, file, others: [], grab: grab.grab, tvdbId: null, seriesItemId: null,
      scope: { mediaType: 'movie', tmdbId, season: null, episode: null }, title: typeof item.Name === 'string' ? item.Name : str(movie, 'title'),
    };
  }

  private async locateEpisode(item: JellyfinItem, jellyfinPath: string | null): Promise<Located | NotReportable> {
    const at = this.backend('sonarr');
    const seriesItemId = normalizeId(typeof item.SeriesId === 'string' ? item.SeriesId : '');
    const season = intOf(item.ParentIndexNumber);
    const episode = intOf(item.IndexNumber);
    if (!at || !seriesItemId || !jellyfinPath || season === null || episode === null) return 'not_downloaded';
    const indexed = this.d.index.get(seriesItemId);
    const series = indexed && indexed.tvdbId != null && indexed.tmdbId !== null ? null : await this.d.jellyfin.item(seriesItemId, 'ProviderIds');
    const tvdbId = indexed?.tvdbId ?? parseProviderId(series?.ProviderIds, 'tvdb');
    const tmdbId = indexed?.tmdbId ?? parseTmdbId(series?.ProviderIds);
    if (tvdbId === null || tmdbId === null) return 'not_downloaded';
    const seriesId = idOf(await this.d.servarr.seriesByTvdb(at.url, at.key, tvdbId));
    if (seriesId === null) return 'not_downloaded';
    const [filesJson, episodesJson] = await Promise.all([this.d.servarr.episodeFiles(at.url, at.key, seriesId), this.d.servarr.episodes(at.url, at.key, seriesId)]);
    const episodes = objects(episodesJson);
    const episodesOf = (fileId: number) => episodes.filter((e) => intOf(e.episodeFileId) === fileId);
    // Sonarr's files its episodes point at (a record no episode points at is not its: duplicates.ts).
    const files = objects(filesJson).filter((f) => intOf(f.id) !== null && episodesOf(intOf(f.id)!).length > 0);
    const own = files.find((f) => sameFile(jellyfinPath, str(f, 'path'), str(f, 'relativePath')));
    if (!own) return 'not_downloaded';
    // The series' folder on Jellyfin's side: the other files' paths there, for Jellyfin to drop them too.
    const tail = str(own, 'relativePath').split('/').filter(Boolean).length;
    const seriesFolder = jellyfinPath.split('/').slice(0, -tail).join('/');
    const badFile = (f: Json, jfPath: string | null): BadFile => {
      const eps = episodesOf(intOf(f.id)!);
      return {
        fileId: intOf(f.id)!, episodeIds: eps.map((e) => intOf(e.id)).filter((n): n is number => n !== null),
        season: intOf(eps[0]?.seasonNumber), episode: intOf(eps[0]?.episodeNumber), path: str(f, 'path'), jellyfinPath: jfPath, deleted: false,
      };
    };
    const file = { ...badFile(own, jellyfinPath), season, episode };
    const grab = await this.grabOf(at, false, seriesId, file.fileId);
    if (!grab) return 'no_torrent';
    // The torrent's other files still Sonarr's: a pack's other episodes.
    const fromIt = new Set(grab.imports.filter((x) => x.downloadId === grab.grab.downloadId).map((x) => x.fileId));
    const others = files.filter((f) => intOf(f.id) !== file.fileId && fromIt.has(intOf(f.id)!))
      .map((f) => badFile(f, seriesFolder ? `${seriesFolder}/${str(f, 'relativePath')}` : null))
      .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
    return {
      backend: 'sonarr', backendId: seriesId, file, others, grab: grab.grab, tvdbId, seriesItemId,
      scope: { mediaType: 'tv', tmdbId, season, episode }, title: indexed?.name ?? (typeof series?.Name === 'string' ? series.Name : ''),
    };
  }

  /** The grab that brought a file: its import (by the file's id), then the grab of that torrent. */
  private async grabOf(at: { url: string; key: string }, movie: boolean, titleId: number, fileId: number) {
    const imports = objects(await this.d.servarr.importsOf(at.url, at.key, !movie, titleId))
      .map((x) => ({ fileId: dataInt(x, 'fileId'), downloadId: str(x, 'downloadId'), date: str(x, 'date') }));
    const own = imports.filter((x) => x.fileId === fileId && x.downloadId).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!own) return null;
    const grabsJson = await this.d.servarr.grabsOf(at.url, at.key, own.downloadId);
    const grabs = objects((firstObject(grabsJson) ?? {}).records)
      .filter((g) => intOf(g[movie ? 'movieId' : 'seriesId']) === titleId && intOf(g.id) !== null)
      .sort((a, b) => str(b, 'date').localeCompare(str(a, 'date')));
    const grab = grabs[0];
    if (!grab) return null;
    return { grab: { id: intOf(grab.id)!, sourceTitle: str(grab, 'sourceTitle'), downloadId: own.downloadId }, imports };
  }

  /** GET BadMedia/Check: whether the item can be reported, and its torrent's other episodes. */
  async check(itemId: string): Promise<{ reportable: true; others: { season: number | null; episode: number | null }[] } | { reportable: false; why: NotReportable } | null> {
    const at = await this.locate(itemId);
    if (at === null) return null;
    if (typeof at === 'string') return { reportable: false, why: at };
    return { reportable: true, others: at.others.map((f) => ({ season: f.season, episode: f.episode })) };
  }

  /** Reports a media: its torrent blocklisted, its file (and those asked) deleted, another searched for. */
  async report(caller: Caller, itemId: string, reason: BadMediaReason, note: string | null, withOthers: boolean)
    : Promise<{ report: BadMedia } | { refused: NotReportable | 'not_found' | 'already' }> {
    const first = await this.locate(itemId);
    if (first === null) return { refused: 'not_found' };
    if (typeof first === 'string') return { refused: first };
    return this.d.titles.run(titleKey(first.scope.mediaType, first.scope.tmdbId), async () => {
      if (this.reports.openOf(first.grab.downloadId)) return { refused: 'already' as const };
      // Read again under the lock: another deletion may have gone first.
      const at = await this.locate(itemId);
      if (at === null) return { refused: 'not_found' as const };
      if (typeof at === 'string') return { refused: at };
      const where = this.backend(at.backend)!;
      // The torrent blocklisted first: should anything below fail, it is never taken again.
      await this.d.servarr.markFailed(where.url, where.key, at.grab.id);
      const files = [at.file, ...(withOthers ? at.others : [])];
      const error = await this.deleteFiles(at.backend, files);
      await this.tellJellyfin(files);
      await this.search(at.backend, at.backendId, files);
      const ownerIds = this.ownersOf(at, files).filter((u) => u !== caller.id);
      const report = this.reports.create({
        reporterId: caller.id, reason, note, mediaType: at.scope.mediaType === 'tv' ? 'tv' : 'movie', tmdbId: at.scope.tmdbId, title: at.title,
        season: at.scope.season, episode: at.scope.episode, posterPath: await this.posterOf(at.scope), itemId: normalizeId(itemId)!,
        seriesItemId: at.seriesItemId, backend: at.backend, backendId: at.backendId, files, sourceTitle: at.grab.sourceTitle,
        downloadId: at.grab.downloadId, grabId: at.grab.id, ownerIds, error,
      });
      const what = label(report) + (files.length > 1 ? ` (+${files.length - 1})` : '');
      this.d.activity.log('info', 'badmedia', `bad media reported (${reason}): ${what}, torrent "${report.sourceTitle}" blocklisted`, caller.name);
      this.d.log.info({ report: report.id, by: caller.name, reason, files: files.length, backend: at.backend }, 'bad media reported');
      await this.tellReported(report, caller.name);
      return { report };
    });
  }

  /** Deletes the files not deleted yet (marked as such); the last error, or null. */
  private async deleteFiles(backend: 'radarr' | 'sonarr', files: BadFile[]): Promise<string | null> {
    const at = this.backend(backend);
    if (!at) return 'not set up';
    let error: string | null = null;
    for (const f of files) {
      if (f.deleted) continue;
      try {
        if (backend === 'radarr') await this.d.servarr.deleteMovieFile(at.url, at.key, f.fileId);
        else await this.d.servarr.deleteEpisodeFile(at.url, at.key, f.fileId);
        f.deleted = true;
      } catch (err) {
        // Gone already (deleted by hand, or replaced meanwhile): nothing left to delete.
        if ((err as { status?: unknown }).status === 404) f.deleted = true;
        else error = (err as Error).message;
      }
    }
    return error;
  }

  /** Jellyfin told of the files gone (the NAS tells it nothing): their items leave in a minute or so. */
  private async tellJellyfin(files: BadFile[]): Promise<void> {
    const gone = files.filter((f) => f.deleted && f.jellyfinPath).map((f) => ({ path: f.jellyfinPath!, kind: 'Deleted' as const }));
    if (!gone.length) return;
    await this.d.jellyfin.mediaUpdated(gone).catch((err: unknown) => this.d.log.warn({ err: (err as Error).message }, 'bad media: Jellyfin not told'));
  }

  /** Another searched for now (the files are gone: Radarr's and Sonarr's own search at the blocklisting saw them still). */
  private async search(backend: 'radarr' | 'sonarr', backendId: number, files: BadFile[]): Promise<void> {
    const at = this.backend(backend);
    if (!at) return;
    const body = backend === 'radarr' ? { name: 'MoviesSearch', movieIds: [backendId] } : { name: 'EpisodeSearch', episodeIds: files.flatMap((f) => f.episodeIds) };
    await this.d.servarr.command(at.url, at.key, body).catch((err: unknown) => this.d.log.warn({ err: (err as Error).message, backend }, 'bad media: search not started'));
  }

  /** Who had asked for the media (its files' episodes, for a show): the active requests covering it. */
  private ownersOf(at: Located, files: BadFile[]): string[] {
    const scopes: Scope[] = at.scope.mediaType === 'movie' ? [at.scope]
      : files.map((f) => ({ ...at.scope, season: f === at.file ? at.scope.season : f.season, episode: f === at.file ? at.scope.episode : f.episode }));
    const owners = new Set<string>();
    for (const r of this.d.store.all()) {
      if (r.status === 'Denied' || r.deletionRequestedAt) continue;
      if (scopes.some((s) => contains(r, s))) owners.add(r.userId);
    }
    return [...owners];
  }

  private async posterOf(scope: Scope): Promise<string | null> {
    const asked = this.d.store.all().find((r) => r.mediaType === scope.mediaType && r.tmdbId === scope.tmdbId && r.posterPath);
    if (asked?.posterPath) return asked.posterPath;
    return (await this.d.posterOf?.(scope.mediaType, scope.tmdbId).catch(() => null)) ?? null;
  }

  private async tellReported(report: BadMedia, by: string): Promise<void> {
    const what = label(report);
    const reasonOf = (t: (k: string) => string) => t(`notif_badmedia_reason_${report.reason}`);
    for (const id of await this.d.directory.administrators().catch(() => [] as string[])) {
      if (id === report.reporterId) continue;
      this.d.notifications.bell(id, BAD_MEDIA_ADMIN_EVENT, (t) => ({
        title: what, message: t('notif_badmedia_admin_body').replaceAll('{name}', by).replaceAll('{reason}', reasonOf(t)),
      }), String(report.id));
    }
    for (const id of report.ownerIds) {
      this.d.notifications.bell(id, BAD_MEDIA_MEMBER_EVENT, (t) => ({
        title: what, message: t('notif_badmedia_owner_body').replaceAll('{name}', by).replaceAll('{reason}', reasonOf(t)),
      }), String(report.id));
    }
  }

  /** Whether a member may undo a report: its reporter, an owner, an administrator. */
  mayUndo(caller: Caller, report: BadMedia): boolean {
    return caller.isAdmin || report.reporterId === caller.id || report.ownerIds.includes(caller.id);
  }

  /**
   * Undoes a report: the torrent out of the blocklist; while the media is still missing, that torrent grabbed again
   * (or, refused, another searched for). Throws when Radarr/Sonarr cannot be reached (nothing marked).
   */
  async cancel(caller: Caller, id: number): Promise<BadMedia | 'not_found' | 'forbidden' | 'cancelled'> {
    const first = this.reports.get(id);
    if (!first) return 'not_found';
    if (!this.mayUndo(caller, first)) return 'forbidden';
    return this.d.titles.run(titleKey(first.mediaType, first.tmdbId), async () => {
      const report = this.reports.get(id)!;
      if (report.status === 'cancelled') return 'cancelled' as const;
      const at = this.backend(report.backend);
      if (!at) throw new Error('Radarr/Sonarr not set up');
      const listed = objects((firstObject(await this.d.servarr.blocklistOf(at.url, at.key, report.backend === 'sonarr', report.backendId)) ?? {}).records);
      for (const b of listed.filter((x) => str(x, 'sourceTitle') === report.sourceTitle)) await this.d.servarr.unblock(at.url, at.key, intOf(b.id)!);
      const how = (await this.missing(report)) ? await this.grabAgain(report) : 'kept';
      this.reports.update(id, { status: 'cancelled', cancelledAt: this.d.now().toISOString(), cancelledBy: caller.id, error: null });
      this.d.activity.log('info', 'badmedia', `bad media report undone (${how}): ${label(report)}, torrent "${report.sourceTitle}" allowed again`, caller.name);
      this.d.log.info({ report: id, by: caller.name, how }, 'bad media report undone');
      if (caller.id !== report.reporterId) {
        this.d.notifications.bell(report.reporterId, BAD_MEDIA_MEMBER_EVENT, (t) => ({
          title: label(report), message: t('notif_badmedia_undone_body').replaceAll('{name}', caller.name),
        }), String(id));
      }
      return this.reports.get(id)!;
    });
  }

  /** Whether the media still lacks its files (none came back, nor any replacement). */
  private async missing(report: BadMedia): Promise<boolean> {
    return !(await this.cameBack(report));
  }

  /** Whether a file is there again for the media (a replacement, or the same torrent grabbed again). */
  private async cameBack(report: BadMedia): Promise<boolean> {
    const at = this.backend(report.backend);
    if (!at) return false;
    const gone = new Set(report.files.map((f) => f.fileId));
    if (report.backend === 'radarr') {
      const movie = await this.d.servarr.movieByTmdb(at.url, at.key, report.tmdbId);
      const fileId = intOf(firstObject(movie?.movieFile ?? null)?.id);
      return fileId !== null && !gone.has(fileId);
    }
    const episodes = objects(await this.d.servarr.episodes(at.url, at.key, report.backendId));
    const wanted = new Set(report.files.filter((f) => f.deleted).flatMap((f) => f.episodeIds));
    const back = episodes.filter((e) => wanted.has(intOf(e.id) ?? -1));
    return back.length > 0 && back.every((e) => (intOf(e.episodeFileId) ?? 0) > 0 && !gone.has(intOf(e.episodeFileId)!));
  }

  /** The reported torrent grabbed again, from its grab's record; refused or gone: another searched for. */
  private async grabAgain(report: BadMedia): Promise<'grabbed' | 'searched'> {
    const at = this.backend(report.backend)!;
    try {
      const grab = objects((firstObject(await this.d.servarr.grabsOf(at.url, at.key, report.downloadId)) ?? {}).records).find((g) => intOf(g.id) === report.grabId);
      const data = (grab?.data ?? {}) as Json;
      const downloadUrl = str(data, 'downloadUrl');
      if (downloadUrl) {
        const size = Number(str(data, 'size'));
        const decision = firstObject(await this.d.servarr.pushRelease(at.url, at.key, {
          title: report.sourceTitle, downloadUrl, protocol: 'torrent', publishDate: str(data, 'publishedDate') || this.d.now().toISOString(),
          ...(str(data, 'indexer') ? { indexer: str(data, 'indexer') } : {}), ...(dataInt(grab!, 'indexerId') !== null ? { indexerId: dataInt(grab!, 'indexerId') } : {}),
          ...(Number.isFinite(size) && size > 0 ? { size } : {}),
          ...(report.backend === 'radarr' ? { tmdbId: report.tmdbId } : {}),
        }));
        if (decision?.approved === true) return 'grabbed';
      }
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message, report: report.id }, 'bad media: the torrent not grabbed again');
    }
    await this.search(report.backend, report.backendId, report.files);
    return 'searched';
  }

  /** The scheduler's pass: deletions that failed tried again; a media back « remplacé ». */
  async run(): Promise<number> {
    let changed = 0;
    for (const report of this.reports.open()) {
      try {
        if (report.files.some((f) => !f.deleted)) {
          const error = await this.deleteFiles(report.backend, report.files);
          await this.tellJellyfin(report.files);
          this.reports.update(report.id, { files: report.files, error });
          if (error === null) await this.search(report.backend, report.backendId, report.files);
          changed++;
          continue;
        }
        if (await this.cameBack(report)) {
          this.reports.update(report.id, { status: 'replaced', replacedAt: this.d.now().toISOString(), error: null });
          changed++;
        }
      } catch (err) {
        this.d.log.warn({ err: (err as Error).message, report: report.id }, 'bad media: not followed up');
      }
    }
    return changed;
  }
}

/** A report as the app reads it; the torrent's name and an error for the administrators only. */
export async function badMediaDto(r: BadMedia, caller: Caller, names: (id: string) => Promise<string>, service: BadMediaService): Promise<Record<string, unknown>> {
  const files = r.files;
  return {
    Id: r.id, Title: r.title, MediaType: r.mediaType, TmdbId: r.tmdbId, Season: r.season, Episode: r.episode, PosterPath: r.posterPath,
    SeriesItemId: r.seriesItemId, Others: files.slice(1).map((f) => ({ Season: f.season, Episode: f.episode })), Reason: r.reason, Note: r.note,
    ReportedAt: r.createdAt, ReportedBy: await names(r.reporterId), ByMe: r.reporterId === caller.id, Owner: r.ownerIds.includes(caller.id),
    Status: r.status, ReplacedAt: r.replacedAt, CancelledAt: r.cancelledAt, CancelledBy: r.cancelledBy ? await names(r.cancelledBy) : null,
    CanUndo: r.status !== 'cancelled' && service.mayUndo(caller, r),
    ...(caller.isAdmin ? { Torrent: r.sourceTitle, Error: r.error, Pending: files.some((f) => !f.deleted) } : {}),
  };
}

export interface BadMediaRouteDeps {
  service: BadMediaService;
  directory: UserDirectory;
  isChild: (userId: string) => boolean;
  active: () => boolean;
  log: FastifyBaseLogger;
}

/**
 * GET  BadMedia/Check?ItemId=          whether it can be reported {Reportable, Why?, Others: [{Season, Episode}]}
 * POST BadMedia {ItemId, Reason, Note?, WithOthers?}   201 {Report}; 409 already (another just did), 422 not_downloaded
 *                                       or no_torrent, 503 Radarr/Sonarr unreachable or ViewLok not acting
 * GET  BadMedia/Mine                    what the member reported, and theirs others reported
 * GET  BadMedia/Admin                   everyone's (administrators)
 * POST BadMedia/{id}/Undo               200 {Report}; 403 not theirs, 409 undone already
 * A child account has none of it (403).
 */
export function badMediaRoutes(r: Router, d: BadMediaRouteDeps): void {
  const member = { access: 'member' as const };
  const names = () => {
    const known = new Map<string, Promise<string>>();
    return (id: string) => {
      if (!known.has(id)) known.set(id, d.directory.name(id).catch(() => 'Unknown'));
      return known.get(id)!;
    };
  };
  const child = (caller: Caller) => d.isChild(caller.id);
  const unreachable = (reply: Parameters<typeof problem>[0], err: unknown) => {
    d.log.warn({ err: (err as Error).message }, 'bad media: Radarr/Sonarr unreachable');
    return problem(reply, 503, 'Radarr or Sonarr cannot be reached; try again in a minute.');
  };

  r.get('/BadMedia/Check', member, async (req, reply, caller) => {
    if (child(caller)) return bare(reply, 403);
    const itemId = String((req.query as Record<string, unknown>).ItemId ?? (req.query as Record<string, unknown>).itemId ?? '');
    try {
      const at = await d.service.check(itemId);
      if (!at) return notFound(reply);
      return ok(reply, at.reportable ? { Reportable: true, Others: at.others.map((o) => ({ Season: o.season, Episode: o.episode })) } : { Reportable: false, Why: at.why });
    } catch (err) {
      return unreachable(reply, err);
    }
  });

  r.post('/BadMedia', member, async (req, reply, caller) => {
    if (child(caller)) return bare(reply, 403);
    if (!d.active()) return problem(reply, 503, `${brand.name} is not acting yet.`);
    const reason = String(field(req.body, 'Reason') ?? '');
    const note = field(req.body, 'Note');
    if (!BAD_MEDIA_REASONS.includes(reason as BadMediaReason)) return message(reply, 400, `Reason must be one of ${BAD_MEDIA_REASONS.join(', ')}.`);
    if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > MAX_NOTE)) return message(reply, 400, `Note must be text of ${MAX_NOTE} characters at most.`);
    const text = typeof note === 'string' && note.trim() ? note.trim() : null;
    try {
      const done = await d.service.report(caller, String(field(req.body, 'ItemId') ?? ''), reason as BadMediaReason, text, field(req.body, 'WithOthers') === true);
      if ('refused' in done) {
        if (done.refused === 'not_found') return notFound(reply);
        return message(reply, done.refused === 'already' ? 409 : 422, done.refused);
      }
      return reply.code(201).type('application/json; charset=utf-8').send(toJson({ Report: await badMediaDto(done.report, caller, names(), d.service) }));
    } catch (err) {
      return unreachable(reply, err);
    }
  });

  r.get('/BadMedia/Mine', member, async (_req, reply, caller) => {
    if (child(caller)) return bare(reply, 403);
    const name = names();
    return ok(reply, { Reports: await Promise.all(d.service.reports.ofMember(caller.id).map((x) => badMediaDto(x, caller, name, d.service))) });
  });

  r.get('/BadMedia/Admin', { access: 'admin' }, async (_req, reply, caller) => {
    const name = names();
    return ok(reply, { Reports: await Promise.all(d.service.reports.all().map((x) => badMediaDto(x, caller, name, d.service))) });
  });

  r.post('/BadMedia/:id/Undo', member, async (req, reply, caller) => {
    if (child(caller)) return bare(reply, 403);
    if (!d.active()) return problem(reply, 503, `${brand.name} is not acting yet.`);
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id)) return notFound(reply);
    try {
      const done = await d.service.cancel(caller, id);
      if (done === 'not_found') return notFound(reply);
      if (done === 'forbidden') return bare(reply, 403);
      if (done === 'cancelled') return message(reply, 409, 'cancelled');
      return ok(reply, { Report: await badMediaDto(done, caller, names(), d.service) });
    } catch (err) {
      return unreachable(reply, err);
    }
  });
}
