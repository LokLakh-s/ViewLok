// Duplicates (ViewLok's own, asked 19/10/2026 after The Leftovers S01E10): a movie or an episode in more than one file.
// Jellyfin 12.1 makes such files the versions of one item, lists the first only (MediaSourceCount says how many), and
// reads the others by id. The administrators see each file, and whether it is the one Sonarr or Radarr uses; a copy
// Sonarr does not use can be deleted, for an episode only: Jellyfin deletes an episode's file and its own .nfo, but a movie's
// whole folder, every version in it (Video.GetDeletePaths; both checked on 12.1, duplicates_e2e.py). Deletions run one
// at a time, each checking the episode again: two copies deleted at once would leave it with no file.

import type { FastifyBaseLogger } from 'fastify';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { ActivityLog } from '../members/activity.js';
import type { ServarrClient } from '../servarr/client.js';
import { firstObject, type Json } from '../servarr/client.js';
import { idOf } from '../servarr/parse.js';
import type { Settings } from '../settings.js';
import type { LibraryIndex } from './index.js';
import { parseProviderId, parseTmdbId, toEntry } from './sync.js';

export interface DuplicateFile {
  itemId: string;
  path: string;
  sizeBytes: number | null;
  addedAt: string | null;
  /** Whether Sonarr (an episode) or Radarr (a movie) uses this file; null when it could not be asked. */
  knownByBackend: boolean | null;
  deletable: boolean;
}

export interface Duplicate {
  /** The item Jellyfin lists. */
  itemId: string;
  type: 'Movie' | 'Episode';
  name: string;
  seriesName: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  backend: 'Sonarr' | 'Radarr';
  files: DuplicateFile[];
}

export type DeleteOutcome =
  | { done: true }
  | { done: false; status: 404 | 409 | 503; detail: string };

export interface DuplicatesDeps {
  jellyfin: JellyfinClient;
  servarr: ServarrClient;
  settings: () => Settings;
  index: LibraryIndex;
  activity: ActivityLog;
  log: FastifyBaseLogger;
}

interface Source {
  itemId: string;
  path: string;
  sizeBytes: number | null;
}

const str = (o: Record<string, unknown> | null | undefined, k: string) => (typeof o?.[k] === 'string' ? (o[k] as string) : '');
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** Whether two paths are the same file: the last segments Sonarr or Radarr gives relative to the title's folder, and that folder. */
export function sameFile(jellyfinPath: string, backendPath: string, relativePath: string): boolean {
  const n = relativePath.split('/').filter(Boolean).length + 1;
  const tail = (p: string) => p.split('/').filter(Boolean).slice(-n).join('/');
  return n > 1 && tail(jellyfinPath) !== '' && tail(jellyfinPath) === tail(backendPath);
}

export class Duplicates {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly d: DuplicatesDeps) {}

  /** Every movie and episode in more than one file, as the administrator `userId` reads them. */
  async list(userId: string): Promise<Duplicate[]> {
    const { items } = await this.d.jellyfin.items(new URLSearchParams({
      recursive: 'true', includeItemTypes: 'Movie,Episode', fields: 'MediaSourceCount', enableImages: 'false', enableUserData: 'false',
    }));
    const out: Duplicate[] = [];
    for (const listed of items.filter((i) => (int(i.MediaSourceCount) ?? 1) > 1)) {
      const duplicate = await this.read(listed.Id, userId);
      if (duplicate) out.push(duplicate);
    }
    return out;
  }

  /** Deletes one copy of an episode, after checking it again; one deletion at a time. */
  deleteCopy(fileItemId: string, userId: string, by: string): Promise<DeleteOutcome> {
    const run = this.queue.then(() => this.deleteNow(fileItemId, userId, by));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async deleteNow(fileItemId: string, userId: string, by: string): Promise<DeleteOutcome> {
    const duplicate = await this.read(fileItemId, userId);
    if (!duplicate) return { done: false, status: 404, detail: 'No such file, or it is the only one of its title.' };
    const file = duplicate.files.find((f) => f.itemId === fileItemId)!;
    if (duplicate.type !== 'Episode') return { done: false, status: 409, detail: "A movie's copy is deleted by hand: Jellyfin would delete its whole folder." };
    if (file.knownByBackend === null) return { done: false, status: 503, detail: 'Sonarr cannot be reached: which file it knows is unknown.' };
    if (file.knownByBackend) return { done: false, status: 409, detail: 'Sonarr knows this file: it is not a copy.' };
    if (await this.d.jellyfin.libraryScanRunning().catch(() => false)) {
      return { done: false, status: 409, detail: 'Jellyfin is scanning the library: try again once it is done.' };
    }
    await this.d.jellyfin.deleteItem(fileItemId);
    // The index holds the listed version: when that one went, the next takes its place at once, not at Jellyfin's
    // announcement, so that the episode is never missing meanwhile (a request would go back to « approved »).
    if (this.d.index.get(fileItemId)) {
      const others = duplicate.files.filter((f) => f.itemId !== fileItemId).map((f) => f.itemId);
      const { items } = await this.d.jellyfin.items(new URLSearchParams({ ids: others.join(','), recursive: 'true', fields: 'ProviderIds,MediaSources' }));
      this.d.index.remove([fileItemId]);
      this.d.index.upsert(items.flatMap((i) => toEntry(i) ?? []), new Date());
    }
    const label = `${duplicate.seriesName ?? ''} S${duplicate.seasonNumber ?? '?'}E${duplicate.episodeNumber ?? '?'}`.trim();
    const fileName = file.path.split('/').pop() ?? file.path;
    this.d.activity.log('info', 'deletion', `Duplicate file deleted: ${label} (${fileName})`, by);
    this.d.log.info({ itemId: fileItemId, path: file.path, by }, 'duplicate file deleted');
    return { done: true };
  }

  /** The title holding `itemId` (any of its versions) with its files; null when it is not in more than one file. */
  private async read(itemId: string, userId: string): Promise<Duplicate | null> {
    const item = await this.d.jellyfin.fullItem(itemId, userId);
    if (!item || (item.Type !== 'Movie' && item.Type !== 'Episode')) return null;
    const sources: Source[] = (Array.isArray(item.MediaSources) ? item.MediaSources : []).flatMap((s: Record<string, unknown>) => {
      const id = normalizeId(str(s, 'Id'));
      return id && str(s, 'Path') ? [{ itemId: id, path: str(s, 'Path'), sizeBytes: int(s.Size) }] : [];
    });
    if (sources.length < 2 || !sources.some((s) => s.itemId === normalizeId(itemId))) return null;
    const type = item.Type;
    const known = await this.backendPaths(type, item).catch((err: unknown) => {
      this.d.log.warn({ itemId, err: (err as Error).message }, 'duplicates: Sonarr or Radarr could not be asked');
      return null;
    });
    const files: DuplicateFile[] = [];
    for (const s of sources) {
      const version = s.itemId === normalizeId(String(item.Id)) ? item : await this.d.jellyfin.fullItem(s.itemId, userId);
      const knownByBackend = known === null ? null : known.some((k) => sameFile(s.path, k.path, k.relativePath));
      files.push({
        itemId: s.itemId, path: s.path, sizeBytes: s.sizeBytes, addedAt: str(version, 'DateCreated') || null, knownByBackend,
        deletable: type === 'Episode' && knownByBackend === false,
      });
    }
    return {
      itemId: files.find((f) => f.itemId === normalizeId(String(item.Id)))?.itemId ?? files[0]!.itemId,
      type, name: str(item, 'Name'), seriesName: str(item, 'SeriesName') || null,
      seasonNumber: type === 'Episode' ? int(item.ParentIndexNumber) : null, episodeNumber: type === 'Episode' ? int(item.IndexNumber) : null,
      backend: type === 'Episode' ? 'Sonarr' : 'Radarr', files,
    };
  }

  /**
   * The files Sonarr uses for the episode's series, or Radarr for the movie; [] when it does not have the title;
   * null when it is not set up. Throws when it cannot be reached.
   */
  private async backendPaths(type: 'Movie' | 'Episode', item: Record<string, unknown>): Promise<{ path: string; relativePath: string }[] | null> {
    const s = this.d.settings();
    const [url, key] = type === 'Episode' ? [str(s, 'SonarrUrl'), str(s, 'SonarrApiKey')] : [str(s, 'RadarrUrl'), str(s, 'RadarrApiKey')];
    if (!url.trim() || !key.trim()) return null;
    const file = (o: Json | null) => (str(o, 'path') && str(o, 'relativePath') ? [{ path: str(o, 'path'), relativePath: str(o, 'relativePath') }] : []);
    if (type === 'Movie') {
      const tmdbId = parseTmdbId(item.ProviderIds);
      const movie = tmdbId === null ? null : await this.d.servarr.movieByTmdb(url, key, tmdbId);
      return file(firstObject(movie?.movieFile ?? null));
    }
    const seriesId = normalizeId(str(item, 'SeriesId'));
    const series = seriesId ? (this.d.index.get(seriesId) ?? null) : null;
    const tvdbId = series?.tvdbId ?? (seriesId ? parseProviderId((await this.d.jellyfin.item(seriesId, 'ProviderIds'))?.ProviderIds, 'tvdb') : null);
    const sonarrId = tvdbId === null ? null : idOf(await this.d.servarr.seriesByTvdb(url, key, tvdbId));
    if (sonarrId === null) return [];
    const [list, episodes] = await Promise.all([this.d.servarr.episodeFiles(url, key, sonarrId), this.d.servarr.episodes(url, key, sonarrId)]);
    const objects = (v: unknown) => (Array.isArray(v) ? v : []).filter((o): o is Json => typeof o === 'object' && o !== null);
    // The files its episodes point at: a record no episode points at is not Sonarr's (seen on 19/10/2026: a rescan
    // made a copy the episode's file, and kept the former one's record, pointing nowhere).
    const used = new Set(objects(episodes).map((e) => int(e.episodeFileId)).filter((n): n is number => n !== null && n > 0));
    return objects(list).filter((f) => used.has(int(f.id) ?? 0)).flatMap((f) => file(f));
  }
}
