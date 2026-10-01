// JellyCrowd's data files, read as its VersionedJsonFile reads them
// (JC/Services/VersionedJsonFile.cs): an envelope {SchemaVersion, Items} or, older, a bare
// array; an empty file is an empty store; a file that does not parse is replaced by the copy
// taken before the last write (.bak). Nothing is ever written: JellyCrowd's quarantine of a
// corrupt file (.corrupt) is not reproduced.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The stores of the data folder (JC/PluginServiceRegistrator.cs:19-34), by file name. */
export const STORE_FILES = [
  'requests.json', 'watchlist.json', 'notifications.json', 'user-prefs.json', 'comments.json', 'reports.json',
  'polls.json', 'activity.json', 'user-activity.json', 'playback-history.json', 'auto-requests.json', 'hidden-resume.json',
  'series-mappings.json',
] as const;

export type StoreFile = (typeof STORE_FILES)[number];

export interface StoreRead {
  /** absent: no file; ok: read; backup: the file did not parse, its .bak was read; unreadable: neither could be. */
  status: 'absent' | 'ok' | 'backup' | 'unreadable';
  /** null for a bare array (JellyCrowd's version 0) or nothing read. */
  schemaVersion: number | null;
  items: unknown[];
}

function parse(text: string): { schemaVersion: number | null; items: unknown[] } {
  if (!text.trim()) return { schemaVersion: null, items: [] };
  const value = JSON.parse(text) as unknown;
  if (Array.isArray(value)) return { schemaVersion: null, items: value };
  if (typeof value === 'object' && value !== null) {
    const env = value as { SchemaVersion?: unknown; Items?: unknown };
    return { schemaVersion: typeof env.SchemaVersion === 'number' ? env.SchemaVersion : null, items: Array.isArray(env.Items) ? env.Items : [] };
  }
  throw new SyntaxError('neither an envelope nor an array');
}

/** Reads one store of the data folder. */
export function readStore(dataDir: string, file: StoreFile): StoreRead {
  const path = join(dataDir, file);
  if (!existsSync(path)) return { status: 'absent', schemaVersion: null, items: [] };
  try {
    return { status: 'ok', ...parse(readFileSync(path, 'utf8')) };
  } catch {
    // VersionedJsonFile.cs:48-56 then ReadBackupAsync (:129-152).
    try {
      const bak = `${path}.bak`;
      if (!existsSync(bak)) return { status: 'unreadable', schemaVersion: null, items: [] };
      return { status: 'backup', ...parse(readFileSync(bak, 'utf8')) };
    } catch {
      return { status: 'unreadable', schemaVersion: null, items: [] };
    }
  }
}
