// The bricks' hooks into the core's services (bricks.ts, Provided), asked by the core when it needs them: what else
// holds room in a member's quota, tasks run with the requests', fields of a member's Settings/Visibility (their entries
// in the app's menu), library items a brick owns, the playbacks as they go, activity categories a brick shows elsewhere,
// and the reports a brick takes elsewhere. Without bricks, each is empty and the core alone answers.

import type { Caller } from './api/caller.js';
import type { MovieShelf } from './catalog/shelves.js';
import type { BellListener } from './notify/bell.js';
import type { ScheduledTask } from './requests/tasks.js';
import type { ReportDraft, TakeReport } from './social/reports.js';
import type { Json } from './servarr/client.js';
import type { TorrentFields } from './servarr/downloads.js';
import type { StorageExtension } from './requests/storage-routes.js';
import type { Settings } from './settings.js';
import type { PlaybackEvent } from './watch/playback.js';

/** What a brick holds of a member's quota (quota/service.ts, usage.ts). */
export interface QuotaShare {
  /** Bytes the member's things there take now. */
  used(userId: string): number;
  /** Bytes their things on the way will take (counted as reserved). */
  reserved?(userId: string): number;
  /** Bytes the brick's things on the way will take on the disk, every member together, each thing once. */
  reservedTotal?(): number;
  /** Fields of the brick's own in the member's quota answer (QuotaInfo). */
  fields?(userId: string): Record<string, number>;
}

/** The fields of a member's Settings/Visibility a brick adds (members/settings-routes.ts). */
export type VisibilityFields = (caller: Caller) => Record<string, unknown> | Promise<Record<string, unknown>>;

export class Hooks {
  readonly quota: QuotaShare[] = [];
  readonly jobs: ScheduledTask[] = [];
  readonly visibility: VisibilityFields[] = [];
  /** A library item (its ProviderIds) a brick owns: never deleted as nobody's (requests/unowned.ts). */
  readonly ownsItem: Array<(providerIds: unknown) => boolean> = [];
  /** Told of each playback's progress and stop, while ViewLok acts (requests/module.ts). */
  readonly onPlayback: Array<(e: PlaybackEvent) => void | Promise<void>> = [];
  /** A member's quota a brick gives, in place of the default one; null: none (quota/usage.ts). */
  readonly memberQuota: Array<(userId: string) => number | null> = [];
  /** What a brick adds to the administrators' storage screen (requests/storage-routes.ts). */
  readonly storageViews: StorageExtension[] = [];
  /** Activity categories the administrators' page leaves out: a brick shows them elsewhere (admin/routes.ts). */
  readonly hiddenActivity: string[] = [];
  /** The Radarr folder a brick puts a movie in, from Radarr's lookup (servarr/download-client.ts); null: not its. */
  readonly movieFolder: Array<(lookup: Json, settings: Settings) => string | null> = [];
  /** A member's media of a brick's that are no requests, shown with them in Mes médias (requests/routes.ts). */
  readonly moreMedia: Array<(userId: string) => Promise<object[]>> = [];
  /** A library item an administrator deleted (requests/removal.ts): what of a brick's ends with it. */
  readonly onItemDeleted: Array<(itemId: string) => Promise<void>> = [];
  /** Told of every bell entry, and of those read or cleared (notify/bell.ts). */
  readonly bell: BellListener[] = [];
  /** Whether a brick files a film on that shelf (catalog/shelves.ts): the members are told so. */
  readonly filesShelf: Array<(shelf: MovieShelf, settings: Settings) => boolean> = [];
  /** A brick taking a member's new report elsewhere (social/reports.ts). */
  readonly takeReport: TakeReport[] = [];
  /** A brick's torrent client, with fields of its own (servarr/downloads.ts): the first one given. */
  readonly torrentFields: TorrentFields[] = [];

  quotaUsed(userId: string): number {
    return this.quota.reduce((n, q) => n + q.used(userId), 0);
  }

  quotaReserved(userId: string): number {
    return this.quota.reduce((n, q) => n + (q.reserved?.(userId) ?? 0), 0);
  }

  quotaReservedTotal(): number {
    return this.quota.reduce((n, q) => n + (q.reservedTotal?.() ?? 0), 0);
  }

  quotaFields(userId: string): Record<string, number> {
    return Object.assign({}, ...this.quota.map((q) => q.fields?.(userId) ?? {}));
  }

  async visibilityOf(caller: Caller): Promise<Record<string, unknown>> {
    return Object.assign({}, ...(await Promise.all(this.visibility.map((v) => v(caller)))));
  }

  owns(providerIds: unknown): boolean {
    return this.ownsItem.some((owns) => owns(providerIds));
  }

  /** Each brick's own failure, told to `failed`: the others are told of the playback all the same. */
  playback(e: PlaybackEvent, failed: (err: Error) => void): void {
    for (const told of this.onPlayback) void (async () => told(e))().catch((err: unknown) => failed(err as Error));
  }

  memberQuotaOf(userId: string): number | null {
    for (const given of this.memberQuota) {
      const bytes = given(userId);
      if (bytes !== null) return bytes;
    }
    return null;
  }

  /** The bricks' bell listeners as one; null: none. */
  bellListener(): BellListener | null {
    if (!this.bell.length) return null;
    const all = this.bell;
    // Each one's failure its own: the others are told all the same.
    const each = (tell: (l: BellListener) => void) => {
      for (const l of all) {
        try {
          tell(l);
        } catch {
          // that listener's business
        }
      }
    };
    return { added: (entry) => each((l) => l.added(entry)), read: (userId, ids) => each((l) => l.read(userId, ids)) };
  }

  async moreMediaOf(userId: string): Promise<object[]> {
    return (await Promise.all(this.moreMedia.map((more) => more(userId)))).flat();
  }

  async itemDeleted(itemId: string): Promise<void> {
    for (const ends of this.onItemDeleted) await ends(itemId);
  }

  /** The shelf a film is filed on: the one TMDB gives it when a brick files it there, else null (the films'). */
  routedShelf(shelf: MovieShelf | null | undefined, settings: Settings): MovieShelf | null {
    return shelf && this.filesShelf.some((files) => files(shelf, settings)) ? shelf : null;
  }

  /** Whether a brick took that report (the first that does): if none, the core keeps it. */
  async takesReport(caller: Caller, report: ReportDraft, userAgent: string): Promise<boolean> {
    for (const take of this.takeReport) if (await take(caller, report, userAgent)) return true;
    return false;
  }

  /** The first brick's folder for that movie, or null. */
  movieFolderOf(lookup: Json, settings: Settings): string | null {
    for (const choose of this.movieFolder) {
      const folder = choose(lookup, settings);
      if (folder) return folder;
    }
    return null;
  }
}
