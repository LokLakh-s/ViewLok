// The native module of this folder (android/: LokviewMediaModule): what the device decodes, then what the app's own
// FFmpeg decoder adds (audio); the offline copies' files (android/…/OfflineFiles.kt, lib/offline/).
// Absent on the web and in the tests: an empty list, and no offline files (offlineFiles is null).

import { requireOptionalNativeModule } from 'expo-modules-core';

export interface Decoder {
  /** A MIME type ("video/hevc", "audio/eac3"…). */
  type: string;
  /** Android's profile numbers it takes (MediaCodecInfo.CodecProfileLevel). */
  profiles: number[];
  /** The app's own FFmpeg decoder (audio), not the device's. */
  software?: boolean;
}

/** A download Android's DownloadManager carries out. */
export interface NativeDownload {
  id: number;
  state: 'pending' | 'running' | 'paused' | 'done' | 'failed' | 'gone';
  bytes: number;
  /** -1 while unknown. */
  total: number;
  /** DownloadManager's reason, when paused or failed. */
  reason: number;
}

/** The offline folder's files; every path is relative to it (Android/data/<app>/files/offline). */
export interface OfflineFilesModule {
  /** Hands a file to Android's DownloadManager (with these request headers); its id. */
  offlineEnqueue(url: string, path: string, title: string, wifiOnly: boolean, headers: Record<string, string>): number;
  offlineStatus(ids: number[]): NativeDownload[];
  offlineCancel(id: number): number;
  /** -1: no such file. */
  offlineSize(path: string): number;
  offlineDelete(path: string): boolean;
  offlineWriteText(path: string, text: string): Promise<void>;
  offlineReadText(path: string): Promise<string | null>;
  /** A small file (subtitles, a picture) fetched with these headers: HTTP's status, the file kept only on a 200. */
  offlineFetch(url: string, path: string, headers: Record<string, string>): Promise<number>;
  /** The folders under a path ('' for the offline folder itself). */
  offlineList(path: string): string[];
  offlineUri(path: string): string;
  offlineFreeBytes(): number;
  offlineNetwork(): 'none' | 'metered' | 'unmetered';
}

const native = requireOptionalNativeModule<{ decoders(): Decoder[] } & OfflineFilesModule>('LokviewMedia');

/** The offline files, on Android only. */
export const offlineFiles: OfflineFilesModule | null = native && typeof native.offlineEnqueue === 'function' ? native : null;

export function decoders(): Decoder[] {
  try {
    return native?.decoders() ?? [];
  } catch {
    return [];
  }
}
