// Backups of ViewLok's database, and the recovery of a corrupt one - what JellyCrowd's
// VersionedJsonFile did for its JSON files (JC/Services/VersionedJsonFile.cs:64-71, :93-115:
// a .bak kept at each write, a corrupt file moved aside to .corrupt and the .bak read instead,
// lesson 39). SQLite's transactions already make each write atomic; on top:
//   - a consistent copy of the database (SQLite's online backup) into <DATA_DIR>/backups, daily
//     and on demand, the 7 newest kept;
//   - at start, a database that will not open or fails SQLite's quick check is moved aside
//     (lokview.db.corrupt-<time>) and the newest backup put in its place.
// Backups hold the secrets the database holds: they stay next to it, never served by the API, and like the
// database itself they are readable by their owner only (the folder 700, the files 600).

import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { openDb, type Db } from './db.js';

export const BACKUPS_KEPT = 7;
const PATTERN = /^lokview-(\d{8}-\d{6})\.db$/;

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

/** Readable and writable by the owner only: the database, its journal files, a backup. */
export function ownerOnly(file: string): void {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) chmodSync(f, 0o600);
}

/** The backups of a folder, newest first. */
export function listBackups(dir: string): { file: string; sizeBytes: number }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => PATTERN.test(f)).sort().reverse()
    .map((f) => ({ file: join(dir, f), sizeBytes: statSync(join(dir, f)).size }));
}

/** Copies the database (consistent, while in use) into the folder; the oldest beyond `keep` go. */
export async function backupDatabase(db: Db, dir: string, now: Date, keep = BACKUPS_KEPT): Promise<{ file: string; sizeBytes: number }> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `lokview-${stamp(now)}.db`);
  await db.backup(file);
  ownerOnly(file);
  for (const old of listBackups(dir).slice(Math.max(1, keep))) unlinkSync(old.file);
  return { file, sizeBytes: statSync(file).size };
}

function healthy(db: Db): boolean {
  const rows = db.pragma('quick_check') as { quick_check: string }[];
  return rows.length === 1 && rows[0]!.quick_check === 'ok';
}

/**
 * Opens the database; a corrupt one is quarantined and replaced by the newest backup (logged as an
 * error). Without a backup, the failure stands.
 */
export function openDbWithRecovery(file: string, backupsDir: string, log: FastifyBaseLogger | null, now: () => Date = () => new Date()): Db {
  let failure: unknown = null;
  try {
    const db = openDb(file);
    if (healthy(db)) {
      ownerOnly(file);
      return db;
    }
    db.close();
    failure = new Error('the database failed SQLite\'s quick check');
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    if (!/^SQLITE_(CORRUPT|NOTADB)/.test(code)) throw err;
    failure = err;
  }
  const backup = listBackups(backupsDir)[0];
  if (!backup) throw failure;
  const quarantine = `${file}.corrupt-${stamp(now())}`;
  renameSync(file, quarantine);
  for (const extra of ['-wal', '-shm']) if (existsSync(file + extra)) renameSync(file + extra, quarantine + extra);
  copyFileSync(backup.file, file);
  log?.error({ quarantine, restoredFrom: backup.file, reason: (failure as Error).message }, 'the database was corrupt: moved aside and restored from the newest backup');
  const db = openDb(file);
  ownerOnly(file);
  return db;
}
