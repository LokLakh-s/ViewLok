// The database's backups and recovery (backup.ts): consistent copies kept to the newest seven, a corrupt
// database moved aside and restored, and everything readable by its owner only (the database holds the
// settings' secrets, members' addresses and the parents' code hashes).
//
// Run with: npm test

import { existsSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupDatabase, listBackups, openDbWithRecovery } from '../src/backup.js';
import { assert, run, test } from './helpers/harness.js';

const mode = (f: string) => statSync(f).mode & 0o777;

test('a backup: its folder 700, the copy 600, the newest seven kept', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lv-backup-'));
  const db = openDbWithRecovery(join(dir, 'lokview.db'), join(dir, 'backups'), null);
  assert.equal(mode(join(dir, 'lokview.db')), 0o600, 'the database itself');
  for (let i = 0; i < 9; i++) await backupDatabase(db, join(dir, 'backups'), new Date(Date.UTC(2026, 9, 2, 0, 0, i)));
  assert.equal(mode(join(dir, 'backups')), 0o700);
  const kept = listBackups(join(dir, 'backups'));
  assert.equal(kept.length, 7);
  assert.ok(kept.every((b) => mode(b.file) === 0o600));
  db.close();
});

test('a corrupt database: moved aside, the newest backup restored, owner-only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lv-backup-'));
  const file = join(dir, 'lokview.db');
  const db = openDbWithRecovery(file, join(dir, 'backups'), null);
  await backupDatabase(db, join(dir, 'backups'), new Date(Date.UTC(2026, 9, 2)));
  db.close();
  writeFileSync(file, 'not a database at all, not a database at all, not a database at all');
  const restored = openDbWithRecovery(file, join(dir, 'backups'), null, () => new Date(Date.UTC(2026, 9, 2, 1)));
  assert.equal(mode(file), 0o600);
  assert.ok(existsSync(`${file}.corrupt-20261002-010000`));
  restored.close();
});

await run();
