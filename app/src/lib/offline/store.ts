// The copies kept on the phone (lib/offline/model.ts says what and why): read from their folder at start, downloaded
// (the file by Android's DownloadManager, which goes on with the app closed; the text subtitles, the picture and the
// record here), followed every few seconds while one runs, erased by the member or after 30 days, "the next 3
// episodes" kept for the series the member chose, and the positions watched offline sent to the server once it
// answers. Android only: on the web, `offline.available` is false and nothing here runs.

import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { decoders, offlineFiles, type OfflineFilesModule } from '../../../modules/lokview-media';
import { sessionStore } from '../auth/store';
import { jellyfinUrl, TEST_BUILD } from '../config';
import { downloadLink } from '../downloads';
import { jellyfin, jellyfinAuthorization } from '../jellyfin';
import { api } from '../jellyfin/api';
import type { BaseItem } from '../jellyfin/types';
import { buildNativeProfile, nativeCaps } from '../playback/nativeProfile';
import { playbackInfoBody } from '../playback/stream';
import { persistentStore } from '../storage';
import {
  aheadPlan, expired, recordPath, safeId, stateOf, subtitlePath, subtitleTracks, subtitleUrl, unsynced, userDataBody, videoPath,
  folderOf, type EpisodeRef, type OfflineCopy,
} from './model';

/** Why a download did not start (or failed): shown to the member (offline.errors.*). */
export type OfflineError = 'unavailable' | 'no_right' | 'daily_limit' | 'unplayable' | 'no_space' | 'network' | 'server';

/** A copy as the screens show it: its record, and how far its file is. */
export interface OfflineView extends OfflineCopy {
  progress: number | null;
}

const WIFI_ONLY_KEY = 'lokview.offline.wifiOnly';
const AHEAD_KEY = 'lokview.offline.ahead';
/** Room kept free on the phone besides a file. */
const SPARE_BYTES = 500 * 1024 * 1024;
/** A direct play asked of the server without a ceiling: is the file itself readable here? */
const NO_CEILING = 400_000_000;
const POLL_MS = 2000;

class OfflineStore {
  readonly available: boolean;
  private copies = new Map<string, OfflineCopy>();
  private progress = new Map<string, number | null>();
  private listeners = new Set<() => void>();
  private snapshot: readonly OfflineView[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private loading: Promise<void> | null = null;

  constructor(private readonly files: OfflineFilesModule | null) {
    this.available = files !== null;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getSnapshot = () => this.snapshot;

  private changed() {
    this.snapshot = [...this.copies.values()]
      .map((c) => ({ ...c, progress: c.state === 'done' ? 1 : this.progress.get(c.itemId) ?? null }))
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    this.listeners.forEach((fn) => fn());
  }

  /** Reads the copies from their folder (once), erases those past their 30 days, follows the running ones. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      const files = this.files;
      if (!files) return;
      for (const name of files.offlineList('items')) {
        try {
          const text = await files.offlineReadText(`items/${name}/copy.json`);
          const copy = text ? (JSON.parse(text) as OfflineCopy) : null;
          if (copy && safeId(copy.itemId) === name) this.copies.set(name, copy);
          else files.offlineDelete(`items/${name}`);
        } catch {
          // An unreadable record: its folder is of no use.
          files.offlineDelete(`items/${name}`);
        }
      }
      await this.purge(Date.now());
      this.changed();
      this.follow();
    })();
    return this.loading;
  }

  /** A copy of the item (whatever its state), or null. */
  copy(itemId: string): OfflineCopy | null {
    const key = safeId(itemId);
    return key ? this.copies.get(key) ?? null : null;
  }

  /** A complete copy, ready to play without the network. */
  playable(itemId: string): OfflineCopy | null {
    const c = this.copy(itemId);
    return c?.state === 'done' ? c : null;
  }

  /** The file's address for the player (file://…). */
  uri(path: string): string | null {
    return this.files?.offlineUri(path) ?? null;
  }

  readText(path: string): Promise<string | null> {
    return this.files?.offlineReadText(path) ?? Promise.resolve(null);
  }

  get wifiOnly(): boolean {
    return persistentStore.get(WIFI_ONLY_KEY) !== '0';
  }

  set wifiOnly(on: boolean) {
    persistentStore.set(WIFI_ONLY_KEY, on ? '1' : '0');
    this.changed();
  }

  /** The phone's network now (null on the web). */
  network(): 'none' | 'metered' | 'unmetered' | null {
    try {
      return this.files?.offlineNetwork() ?? null;
    } catch {
      return null;
    }
  }

  /** The bytes left on the phone. */
  freeBytes(): number {
    return this.files?.offlineFreeBytes() ?? 0;
  }

  /**
   * Downloads a film or an episode: the server says first whether this phone reads the file as it is, and whether the
   * member may download it (the rules of « Télécharger »); then Android fetches it. Resolves with null once started.
   */
  async download(item: BaseItem, origin: OfflineCopy['origin'] = 'manual'): Promise<OfflineError | null> {
    const files = this.files;
    const key = safeId(item.Id);
    const userId = sessionStore.get()?.user.id;
    if (!files || !key || !userId) return 'unavailable';
    await this.load();
    const existing = this.copies.get(key);
    if (existing && existing.state !== 'failed') return null;
    if (existing) await this.remove(existing.itemId);

    let full: BaseItem;
    let config: OfflineCopy['config'] = null;
    try {
      [full, config] = await Promise.all([api.item(jellyfin, item.Id), api.me(jellyfin).then((me) => me.Configuration ?? null, () => null)]);
    } catch {
      return 'network';
    }
    const source = full.MediaSources?.[0];
    if (!source) return 'unplayable';
    // Read as it is on this phone? (Offline, nothing converts it.)
    try {
      const profile = buildNativeProfile(nativeCaps(decoders()), { maxBitrate: NO_CEILING });
      const info = await api.playbackInfo(jellyfin, item.Id, playbackInfoBody({
        userId, mediaSourceId: source.Id, audioIndex: null, subtitleIndex: -1, startTicks: 0, maxBitrate: NO_CEILING, profile, enableDirectPlay: true, live: false,
      }));
      if (!info.MediaSources?.[0]?.SupportsDirectPlay) return 'unplayable';
    } catch {
      return 'network';
    }
    const size = source.Size ?? null;
    if (size !== null && size + SPARE_BYTES > files.offlineFreeBytes()) return 'no_space';

    // The file's address: ViewLok's server's link (its rules; no token in it), or Jellyfin's in a test build.
    let url: string;
    let headers: Record<string, string> = {};
    if (TEST_BUILD) {
      url = `${jellyfinUrl()}/Items/${encodeURIComponent(item.Id)}/Download`;
      headers = { Authorization: jellyfinAuthorization() };
    } else {
      const link = await downloadLink(item.Id);
      if (link.kind === 'dailyLimit') return 'daily_limit';
      if (link.kind === 'notAllowed') return 'no_right';
      if (link.kind !== 'ready') return 'server';
      url = link.url;
    }

    const file = videoPath(item.Id, source.Container);
    const title = full.Type === 'Episode' && full.SeriesName ? `${full.SeriesName} · ${full.Name ?? ''}` : full.Name ?? '';
    let downloadId: number;
    try {
      downloadId = files.offlineEnqueue(url, file, title, this.wifiOnly || origin === 'ahead', headers);
    } catch {
      return 'no_space';
    }
    const copy: OfflineCopy = {
      itemId: item.Id, item: full, config, origin, file, size, subtitles: [], image: null, downloadId, state: 'queued', error: null,
      addedAt: new Date().toISOString(), doneAt: null, position: null,
    };
    this.copies.set(key, copy);
    await this.save(copy);
    this.changed();
    this.follow();
    void this.extras(copy, source.Id);
    return null;
  }

  /** The text subtitles and the picture, fetched beside the file (small: here, with the member's header). */
  private async extras(copy: OfflineCopy, mediaSourceId: string) {
    const files = this.files;
    if (!files) return;
    const auth = { Authorization: jellyfinAuthorization() };
    for (const track of subtitleTracks(copy.item.MediaSources?.[0]?.MediaStreams)) {
      const path = subtitlePath(copy.itemId, track);
      try {
        if (await files.offlineFetch(`${jellyfinUrl()}${subtitleUrl(copy.itemId, mediaSourceId, track)}`, path, auth) === 200) {
          copy.subtitles.push({ index: track.index, path, format: track.format });
        }
      } catch {
        // That track stays online only.
      }
    }
    const image = `${folderOf(copy.itemId)}/image.jpg`;
    try {
      // The episode's still, the film's poster.
      if (await files.offlineFetch(`${jellyfinUrl()}/Items/${encodeURIComponent(copy.itemId)}/Images/Primary?maxWidth=480&quality=85`, image, {}) === 200) copy.image = image;
    } catch {
      // No picture: the screen shows an icon.
    }
    if (this.copies.get(safeId(copy.itemId)!) === copy) {
      await this.save(copy);
      this.changed();
    }
  }

  /** Erases a copy: its download stopped, its folder deleted. */
  async remove(itemId: string): Promise<void> {
    const key = safeId(itemId);
    const copy = key ? this.copies.get(key) : undefined;
    if (!this.files || !key) return;
    if (copy?.downloadId != null) {
      try {
        this.files.offlineCancel(copy.downloadId);
      } catch {
        // Already gone.
      }
    }
    this.files.offlineDelete(folderOf(itemId));
    this.copies.delete(key);
    this.progress.delete(copy?.itemId ?? itemId);
    this.changed();
  }

  async removeAll(): Promise<void> {
    for (const c of [...this.copies.values()]) await this.remove(c.itemId);
  }

  /** At start and each time the app comes back: past copies erased, positions sent, the series' next episodes. */
  async upkeep(): Promise<void> {
    if (!this.files) return;
    await this.load();
    await this.purge(Date.now());
    await this.sync();
    await this.refreshAhead();
  }

  /** Those past their 30 days. */
  private async purge(now: number) {
    for (const c of [...this.copies.values()]) if (expired(c, now)) await this.remove(c.itemId);
  }

  private async save(copy: OfflineCopy) {
    try {
      await this.files?.offlineWriteText(recordPath(copy.itemId), JSON.stringify(copy));
    } catch {
      // Kept in memory; written again at the next change.
    }
  }

  /** Follows the running downloads every few seconds, and stops once none runs. */
  private follow() {
    const running = () => [...this.copies.values()].filter((c) => c.downloadId != null && (c.state === 'queued' || c.state === 'downloading' || c.state === 'waiting'));
    if (this.timer || running().length === 0) return;
    this.timer = setInterval(() => {
      const list = running();
      if (!this.files || list.length === 0) {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        return;
      }
      let statuses: ReturnType<OfflineFilesModule['offlineStatus']>;
      try {
        statuses = this.files.offlineStatus(list.map((c) => c.downloadId!));
      } catch {
        return;
      }
      for (const native of statuses) {
        const copy = list.find((c) => c.downloadId === native.id);
        if (!copy) continue;
        const { state, progress } = stateOf(native, copy);
        this.progress.set(copy.itemId, progress);
        if (state === copy.state && state !== 'done' && state !== 'failed') continue;
        copy.state = state;
        if (state === 'done') {
          copy.doneAt = new Date().toISOString();
          copy.downloadId = null;
        } else if (state === 'failed') {
          copy.downloadId = null;
          copy.error = failureOf(native.reason);
          this.files.offlineDelete(copy.file);
        }
        void this.save(copy);
      }
      this.changed();
    }, POLL_MS);
  }

  /** Where the member is in a copy (the player, while it plays one); sent to the server by sync(). */
  record(itemId: string, seconds: number, played: boolean): void {
    const copy = this.copy(itemId);
    if (!copy) return;
    copy.position = { ticks: Math.max(0, Math.round(seconds * 10_000_000)), played, at: new Date().toISOString(), synced: false };
    void this.save(copy);
    this.changed();
  }

  /** Sends the positions watched offline to the server, when it answers. */
  async sync(): Promise<void> {
    if (!this.files || this.files.offlineNetwork() === 'none' || !sessionStore.token()) return;
    for (const copy of unsynced([...this.copies.values()])) {
      try {
        await jellyfin.request('POST', `/UserItems/${encodeURIComponent(copy.itemId)}/UserData`, { body: userDataBody(copy.position!) });
        copy.position = { ...copy.position!, synced: true };
        await this.save(copy);
      } catch {
        return;
      }
    }
    this.changed();
  }

  /** The series whose next 3 episodes are kept ahead. */
  aheadSeries(): string[] {
    try {
      const list = JSON.parse(persistentStore.get(AHEAD_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  async setAhead(seriesId: string, on: boolean): Promise<void> {
    const rest = this.aheadSeries().filter((id) => id !== seriesId);
    persistentStore.set(AHEAD_KEY, JSON.stringify(on ? [...rest, seriesId] : rest));
    if (!on) {
      // Those kept ahead for it go; the member's own stay.
      for (const c of [...this.copies.values()]) if (c.origin === 'ahead' && c.item.SeriesId === seriesId) await this.remove(c.itemId);
    }
    this.changed();
    if (on) void this.refreshAhead();
  }

  /** On Wi-Fi: each chosen series' next 3 episodes fetched, the ones watched (or past) erased. */
  async refreshAhead(): Promise<OfflineError | null> {
    if (!this.files || this.files.offlineNetwork() !== 'unmetered' || !sessionStore.get()) return null;
    await this.load();
    for (const seriesId of this.aheadSeries()) {
      let episodes: EpisodeRef[];
      try {
        const res = await jellyfin.request<{ Items?: BaseItem[] }>('GET', `/Shows/${encodeURIComponent(seriesId)}/Episodes`, {
          query: { userId: sessionStore.get()!.user.id, fields: 'UserData' },
        });
        episodes = res.Items ?? [];
      } catch {
        return 'network';
      }
      const mine = [...this.copies.values()].filter((c) => c.item.SeriesId === seriesId);
      const plan = aheadPlan(episodes, mine);
      for (const id of plan.drop) await this.remove(id);
      for (const id of plan.fetch) {
        const error = await this.download({ Id: id } as BaseItem, 'ahead');
        // Out of downloads for today, or no right: the rest waits.
        if (error === 'daily_limit' || error === 'no_right' || error === 'no_space') return error;
      }
    }
    return null;
  }
}

/** DownloadManager's reason for a failure: the HTTP status (the server's refusal) or its own error. */
function failureOf(reason: number): string {
  if (reason === 403) return 'no_right';
  if (reason === 429) return 'daily_limit';
  if (reason === 1006) return 'no_space';
  return reason >= 400 && reason < 600 ? 'server' : 'network';
}

export const offline = new OfflineStore(offlineFiles);

/** Signed in on Android: the copies' upkeep at start and each time the app comes back to the front. */
export function useOfflineUpkeep(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn || !offline.available) return;
    void offline.upkeep();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void offline.upkeep(); });
    return () => sub.remove();
  }, [signedIn]);
}

/** The copies, newest first (empty on the web). */
export function useOfflineCopies(): readonly OfflineView[] {
  return useSyncExternalStore(offline.subscribe, offline.getSnapshot, offline.getSnapshot);
}

/** One item's copy, if any. */
export function useOfflineCopy(itemId: string | null | undefined): OfflineView | null {
  const all = useOfflineCopies();
  const key = itemId ? safeId(itemId) : null;
  return key ? all.find((c) => safeId(c.itemId) === key) ?? null : null;
}
