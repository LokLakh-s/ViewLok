// SQLite in WAL mode: a few thousand rows at most, no database container needed. The
// schema is versioned (migrations.ts): opening a database applies the migrations it does not
// have yet, so a database from an earlier version is upgraded in place. Each brick's tables
// have migrations of their own (migrateBrick), which the brick applies as it starts.

import Database from 'better-sqlite3';
import { LATEST_VERSION, MIGRATIONS, type Migration } from './migrations.js';

export type Db = Database.Database;

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/** The schema version the database is at (PRAGMA user_version). */
export function schemaVersion(db: Db): number {
  return db.pragma('user_version', { simple: true }) as number;
}

/**
 * Applies the migrations newer than the database's version, each in its own transaction
 * together with the version bump: a failure leaves the database at the previous version.
 * Refuses a database from a newer gateway rather than guessing.
 */
export function migrate(db: Db, migrations: readonly Migration[] = MIGRATIONS): number[] {
  const current = schemaVersion(db);
  const latest = migrations[migrations.length - 1]?.version ?? 0;
  if (current > latest) {
    throw new MigrationError(`the database is at schema version ${current}, newer than this gateway (${latest})`);
  }
  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      migration.run?.(db);
      db.pragma(`user_version = ${migration.version}`);
    })();
    applied.push(migration.version);
  }
  return applied;
}

/**
 * A brick's own migrations (bricks.ts), its version kept in brick_versions: applied as the core's are, each in its own
 * transaction with its version. A brick without a row yet (its first run since 14/11/2026, or a database made before)
 * asks `adopt` which version its tables are already at, from what they hold: those are not applied again.
 */
export function migrateBrick(db: Db, brick: string, migrations: readonly Migration[], adopt: (db: Db) => number = () => 0): number[] {
  const row = db.prepare('SELECT version FROM brick_versions WHERE brick = ?').get(brick) as { version: number } | undefined;
  const latest = migrations[migrations.length - 1]?.version ?? 0;
  let current = row?.version;
  if (current === undefined) {
    current = adopt(db);
    db.prepare('INSERT INTO brick_versions (brick, version) VALUES (?, ?)').run(brick, current);
  }
  if (current > latest) {
    throw new MigrationError(`the brick ${brick}'s tables are at version ${current}, newer than this gateway's (${latest})`);
  }
  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      migration.run?.(db);
      db.prepare('UPDATE brick_versions SET version = ? WHERE brick = ?').run(migration.version, brick);
    })();
    applied.push(migration.version);
  }
  return applied;
}

/** Whether the database has that table: what a brick's `adopt` reads. */
export function hasTable(db: Db, name: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

/** Whether that table has that column. */
export function hasColumn(db: Db, table: string, column: string): boolean {
  return (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[]).some((c) => c.name === column);
}

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

export { LATEST_VERSION };
