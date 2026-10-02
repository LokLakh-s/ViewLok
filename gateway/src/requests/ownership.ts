// Who owns what in the library, and the administrator's changes to it (JellyCrowd 1.9's OwnershipService, the
// « Appartenance » screen): the library's movies and seasons with their owners; media given to members (they are
// told, as AssignOwner does; one they own already is renewed); media taken away from them, silently - their quota
// is freed and the files stay (the unowned cleanup deletes them later, when it covers their library), and Sonarr
// stops following what nobody wants any more. A season taken from someone who owns the whole show leaves them the
// show's other seasons in the library, with the same dates, in one write: their expiry does not restart and the
// split does not count as new requests.

import type { FastifyBaseLogger } from 'fastify';
import { parseDetails } from '../catalog/parse.js';
import type { LibraryIndex, LibraryMedia } from '../library/index.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import { titleOf } from '../notify/messages.js';
import type { NotificationService } from '../notify/service.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { DownloadDispatcher } from './dispatcher.js';
import type { KeyedLock } from './locks.js';
import type { NewRequest, RequestRecord } from './model.js';
import { overlaps } from './scope.js';
import type { RequestStore } from './store.js';

/** A media of the library, as the screen sends it back to give or take it. */
export interface OwnershipMedia {
  mediaType: string;
  tmdbId: number;
  title: string;
  posterPath: string | null;
  season: number | null;
  episode: number | null;
  releaseDate: string | null;
}

export interface OwnershipChange {
  given: number;
  alreadyOwned: number;
  removed: number;
  notOwned: number;
  /** Media that could not be given (not in the library, or invalid). */
  failed: number;
}

/** A member owning a media: the media itself, through the whole show, or some of its episodes. */
export interface MediaHolder {
  UserId: string;
  Name: string;
  SinceUtc: string | null;
  WholeShow: boolean;
  Episodes: number[];
  /** They asked for its deletion (still theirs until it is done). */
  Leaving: boolean;
}

export interface OwnedMedia {
  JellyfinItemId: string;
  MediaType: string;
  TmdbId: number;
  Title: string;
  PosterPath: string | null;
  Season: number | null;
  SizeBytes: number;
  Owners: MediaHolder[];
  /** ViewLok's own (16/10/2026): the show of a season, so that the administrators' "Médias" can delete it whole. */
  SeriesItemId: string | null;
  /** ViewLok's own (20/10/2026): when anyone last watched it (ISO), from the viewing history; null: never seen there. */
  LastPlayedAt: string | null;
  /** ViewLok's own (20/10/2026): the library it is in (a season, its show's); null when Jellyfin did not say. */
  LibraryId: string | null;
  LibraryName: string | null;
}

export interface OwnershipDeps {
  store: RequestStore;
  index: LibraryIndex;
  notifications: NotificationService;
  activity: ActivityLog;
  directory: UserDirectory;
  dispatcher: DownloadDispatcher;
  tmdb: CachingTmdbClient;
  /** One change of a member's requests at a time (the creation gate). */
  users: KeyedLock;
  log: FastifyBaseLogger;
  now: () => Date;
  /** When each library item was last watched (HistoryStore.lastPlayedByItem); absent: never known. */
  lastPlayed?: () => Map<string, string>;
  /** Each movie's and series' library (library/membership.ts); absent: never known. */
  libraries?: () => Promise<Map<string, { id: string; name: string }>>;
}

const ordinalIgnoreCase = (a: string, b: string) => {
  const x = a.toUpperCase();
  const y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

const libraryFields = (lib: { id: string; name: string } | undefined) => ({ LibraryId: lib?.id ?? null, LibraryName: lib?.name ?? null });

const isValid = (m: OwnershipMedia) => m.tmdbId > 0 && (m.mediaType === 'movie' || m.mediaType === 'tv') && m.title.trim() !== '';

export class OwnershipService {
  constructor(private readonly d: OwnershipDeps) {}

  /**
   * FindOwnableItemId (JC RequestsController :117-132): an episode, a season or the whole movie/series; a season
   * must hold an episode (Jellyfin keeps an empty season folder, which is nothing to own).
   */
  ownableItemId(mediaType: string, tmdbId: number, season: number | null, episode: number | null): string | null {
    const index = this.d.index;
    if (mediaType !== 'tv' || season === null) return index.findItemId(mediaType, tmdbId);
    if (episode !== null) return index.findEpisodeItemId(tmdbId, season, episode);
    return index.findEpisodeItemId(tmdbId, season, null) === null ? null : index.findSeasonItemId(tmdbId, season);
  }

  /** The library's movies and seasons with their owners, by title then season. */
  async list(): Promise<OwnedMedia[]> {
    const all = this.d.store.all();
    const owned = all.filter((r) => r.status === 'Available');
    // A request remembers the title as TMDB names it (the library may use another name) and its poster.
    const known = new Map<string, { title: string; poster: string | null }>();
    for (const r of all) {
      const key = `${r.mediaType}:${r.tmdbId}`;
      const seen = known.get(key);
      if (!seen) known.set(key, { title: r.title, poster: r.posterPath });
      else if (!seen.poster && r.posterPath) seen.poster = r.posterPath;
    }
    const out: OwnedMedia[] = [];
    const played = this.d.lastPlayed?.() ?? new Map<string, string>();
    const libraries = (await this.d.libraries?.()) ?? new Map<string, { id: string; name: string }>();
    for (const item of this.d.index.listLibraryMedia()) {
      const request = known.get(`${item.mediaType}:${item.tmdbId}`);
      const holdings = new Map<string, RequestRecord[]>();
      for (const r of owned) {
        if (r.tmdbId !== item.tmdbId || r.mediaType !== item.mediaType || !overlaps(item.season, null, r.season, r.episode)) continue;
        holdings.set(r.userId, [...(holdings.get(r.userId) ?? []), r]);
      }
      const owners: MediaHolder[] = [];
      for (const [userId, rs] of holdings) {
        const wholeShow = item.season !== null && rs.some((r) => r.season === null);
        // Only some episodes of the season: say which.
        const episodes = !wholeShow && rs.every((r) => r.episode !== null) ? [...new Set(rs.map((r) => r.episode!))].sort((a, b) => a - b) : [];
        owners.push({
          UserId: userId, Name: await this.d.directory.name(userId),
          SinceUtc: rs.map((r) => r.availableAt).filter((v): v is string => v !== null).sort().at(-1) ?? null,
          WholeShow: wholeShow, Episodes: episodes, Leaving: rs.every((r) => r.deletionRequestedAt !== null),
        });
      }
      owners.sort((a, b) => ordinalIgnoreCase(a.Name, b.Name));
      out.push({
        JellyfinItemId: item.jellyfinItemId, MediaType: item.mediaType, TmdbId: item.tmdbId,
        Title: request?.title.trim() ? request.title : item.title, PosterPath: request?.poster ?? null,
        Season: item.season, SizeBytes: item.sizeBytes, Owners: owners, SeriesItemId: item.seriesItemId,
        LastPlayedAt: played.get(item.jellyfinItemId) ?? null,
        ...libraryFields(libraries.get(item.seriesItemId ?? item.jellyfinItemId)),
      });
    }
    return out.sort((a, b) => ordinalIgnoreCase(a.Title, b.Title) || (a.Season ?? 0) - (b.Season ?? 0));
  }

  /**
   * Gives a media of the library to a member (AssignOwner, :763-837): one they own already (this scope or a broader
   * one) is renewed; else an ownership is created and they are told. Null when the media is not in the library.
   */
  async giveOne(userId: string, media: OwnershipMedia): Promise<{ record: RequestRecord; created: boolean } | null> {
    const itemId = this.ownableItemId(media.mediaType, media.tmdbId, media.season, media.episode);
    if (!itemId) return null;
    const poster = media.posterPath ?? null;
    return this.d.users.run(userId, async () => {
      const owned = this.d.store.byUser(userId).find((x) => x.tmdbId === media.tmdbId && x.mediaType === media.mediaType && x.status === 'Available'
        && overlaps(media.season, media.episode, x.season, x.episode));
      if (owned) return { record: this.d.store.renewAvailable(owned.id, this.d.now()) ?? owned, created: false };
      const created = this.d.store.create({
        userId, tmdbId: media.tmdbId, mediaType: media.mediaType, title: media.title, posterPath: poster ?? (await this.posterOf(media)),
        releaseDate: media.releaseDate, season: media.season, episode: media.episode, status: 'Available', jellyfinItemId: itemId,
        availableAt: this.d.now().toISOString(),
      });
      void this.d.notifications.personal(userId, 'None', (t) => ({
        title: created.title, subject: t('notif_assigned_subject'), body: t('notif_assigned_body').replaceAll('{title}', titleOf(created, t)),
      }), created.posterPath).catch(() => undefined);
      return { record: created, created: true };
    });
  }

  /** Gives every media to every member; one line in the activity log. */
  async give(userIds: readonly string[], media: readonly OwnershipMedia[], adminName: string): Promise<OwnershipChange> {
    const result: OwnershipChange = { given: 0, alreadyOwned: 0, removed: 0, notOwned: 0, failed: 0 };
    const users = [...new Set(userIds)];
    for (const m of media) {
      if (!isValid(m) || users.length === 0) {
        result.failed++;
        continue;
      }
      let given = false;
      for (const userId of users) {
        const grant = await this.giveOne(userId, m);
        if (!grant) break; // not in the library: the same for every member
        given = true;
        if (grant.created) result.given++;
        else result.alreadyOwned++;
      }
      if (!given) result.failed++;
    }
    await this.log('gave', adminName, users, media, result.given);
    return result;
  }

  /**
   * Takes every media away from every member, silently: their ownerships within it go (the files stay), a whole
   * show's is cut into its other seasons; then Sonarr lets go of what nobody wants any more (not a movie:
   * cancelling one removes it from Radarr with its files).
   */
  async remove(userIds: readonly string[], media: readonly OwnershipMedia[], adminName: string): Promise<OwnershipChange> {
    const result: OwnershipChange = { given: 0, alreadyOwned: 0, removed: 0, notOwned: 0, failed: 0 };
    const users = [...new Set(userIds)];
    const takenAway: RequestRecord[] = [];
    let library: LibraryMedia[] | null = null;
    for (const userId of users) {
      await this.d.users.run(userId, async () => {
        for (const m of media.filter(isValid)) {
          const theirs = this.d.store.byUser(userId).filter((r) => r.status === 'Available' && r.tmdbId === m.tmdbId && r.mediaType === m.mediaType
            && overlaps(m.season, m.episode, r.season, r.episode));
          if (theirs.length === 0) {
            result.notOwned++;
            continue;
          }
          for (const record of theirs) {
            if (record.season === null && m.season !== null && m.mediaType === 'tv') {
              library ??= this.d.index.listLibraryMedia();
              this.d.store.replace(record.id, otherSeasons(record, m.season, library, this.d.store.byUser(userId)));
            } else {
              this.d.store.delete(record.id);
            }
            takenAway.push(record);
          }
          result.removed++;
        }
      });
    }
    for (const r of takenAway.filter((x) => x.mediaType === 'tv')) await this.d.dispatcher.cancel(r);
    await this.log('took', adminName, users, media, result.removed);
    return result;
  }

  // A media given from the library may never have been requested, so nothing remembers its poster: TMDB's, so
  // the member's library and notification show it like any other. Best-effort.
  private async posterOf(media: OwnershipMedia): Promise<string | null> {
    try {
      return parseDetails(await this.d.tmdb.details(media.mediaType, media.tmdbId, 'en-US') as never, media.mediaType)?.PosterPath ?? null;
    } catch (err) {
      this.d.log.debug({ tmdbId: media.tmdbId, err: (err as Error).message }, 'ownership: no TMDB poster');
      return null;
    }
  }

  // One line per change, whatever its size: a bulk change must not flood the activity log.
  private async log(verb: 'gave' | 'took', adminName: string, userIds: readonly string[], media: readonly OwnershipMedia[], count: number): Promise<void> {
    if (count === 0) return;
    const titles = [...new Set(media.map((m) => (m.season !== null ? `${m.title} S${m.season}` : m.title)))];
    const names = await Promise.all(userIds.map((id) => this.d.directory.name(id)));
    const text = `${adminName} ${verb} ${titles.slice(0, 5).join(', ')}${titles.length > 5 ? ', …' : ''} ${verb === 'gave' ? 'to' : 'from'} ${names.join(', ')}`;
    try {
      this.d.activity.log('info', 'user', text, adminName);
    } catch {
      // the activity log is best-effort
    }
  }
}

/**
 * The ownerships a whole show's is cut into when one of its seasons is taken: one per other season in the library
 * that the member does not already own on its own, with the whole show's dates (a pending deletion included).
 */
export function otherSeasons(wholeShow: RequestRecord, taken: number, library: readonly LibraryMedia[], held: readonly RequestRecord[]): (NewRequest & { requestedAt: string })[] {
  const seasons = [...new Set(library.filter((m) => m.mediaType === 'tv' && m.tmdbId === wholeShow.tmdbId && m.season !== null && m.season !== taken)
    .map((m) => m.season!))].sort((a, b) => a - b);
  return seasons
    .filter((season) => !held.some((r) => r.id !== wholeShow.id && r.status === 'Available' && r.mediaType === 'tv' && r.tmdbId === wholeShow.tmdbId
      && r.season === season && r.episode === null))
    .map((season) => ({
      userId: wholeShow.userId, tmdbId: wholeShow.tmdbId, mediaType: wholeShow.mediaType, title: wholeShow.title, posterPath: wholeShow.posterPath,
      releaseDate: wholeShow.releaseDate, season, episode: null, status: 'Available' as const, requestedAt: wholeShow.requestedAt,
      decidedAt: wholeShow.decidedAt, decidedBy: wholeShow.decidedBy, availableAt: wholeShow.availableAt,
      deletionRequestedAt: wholeShow.deletionRequestedAt, dispatchedAt: wholeShow.dispatchedAt,
      jellyfinItemId: library.find((m) => m.mediaType === 'tv' && m.tmdbId === wholeShow.tmdbId && m.season === season)!.jellyfinItemId,
    }));
}
