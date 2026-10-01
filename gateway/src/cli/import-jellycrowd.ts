// Command line of the JellyCrowd import (jellycrowd-import/import.ts).
//
//   node dist/cli/import-jellycrowd.js --data <JellyCrowd data folder> --config <xml or json>
//        [--db <lokview.db>] [--dry-run] [--users <file> | --jellyfin] [--skip <file,…>] [--json]
//
// --db       ViewLok's database (default: $DATA_DIR/lokview.db, DATA_DIR defaulting to /data).
// --dry-run  Reads and counts, writes nothing: the database is copied in memory first, so
//            not even a schema upgrade reaches the file.
// --users    A JSON file with Jellyfin's users (the answer of GET /Users, or a list of ids),
//            to count the users the data points to who no longer exist.
// --jellyfin Reads that list from Jellyfin (JELLYFIN_URL, JELLYFIN_API_KEY).
// --skip     Data files to leave out (e.g. notifications.json,activity.json).
// --json     The report as JSON instead of text.
//
// The report holds counts only. Exit code: 0, or 1 on an error.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { migrate, openDb, type Db } from '../db.js';
import { JellyfinClient, normalizeId } from '../jellyfin.js';
import { STORE_FILES } from '../jellycrowd-import/files.js';
import { runImport, type ImportReport } from '../jellycrowd-import/import.js';

interface Args {
  data: string | null;
  config: string | null;
  db: string;
  dryRun: boolean;
  users: string | null;
  jellyfin: boolean;
  skip: string[];
  json: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    data: null, config: null, db: join(process.env.DATA_DIR || '/data', 'lokview.db'), dryRun: false, users: null, jellyfin: false, skip: [], json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--data') args.data = value();
    else if (a === '--config') args.config = value();
    else if (a === '--db') args.db = value();
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--users') args.users = value();
    else if (a === '--jellyfin') args.jellyfin = true;
    else if (a === '--skip') args.skip = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--json') args.json = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!args.data && !args.config) throw new Error('give --data, --config, or both');
  for (const s of args.skip) if (!(STORE_FILES as readonly string[]).includes(s)) throw new Error(`--skip: ${s} is not a JellyCrowd store`);
  return args;
}

/** Ids from GET /Users's answer, or from a list of ids. */
function userIds(list: unknown): Set<string> {
  if (!Array.isArray(list)) throw new Error('the users file is not a JSON list');
  const ids = new Set<string>();
  for (const u of list) {
    const raw = typeof u === 'string' ? u : typeof u === 'object' && u !== null ? (u as { Id?: unknown }).Id : null;
    const id = typeof raw === 'string' ? normalizeId(raw) : null;
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * The database to import into; for a dry run, an in-memory copy of the file's bytes (opening
 * the file, even read-only, may create or checkpoint its WAL files).
 */
function database(args: Args): Db {
  if (!args.dryRun) return openDb(args.db);
  if (existsSync(`${args.db}-wal`) && statSync(`${args.db}-wal`).size > 0) {
    console.error('note: the database has writes still in its WAL file; the dry run does not see them');
  }
  let copy: Db;
  if (existsSync(args.db)) {
    const bytes = readFileSync(args.db);
    // A WAL database (header bytes 18-19 = 2) cannot be opened in memory: mark the copy as a
    // rollback-journal one (= 1), which changes nothing to its content.
    if (bytes.length >= 20 && bytes[18] === 2) bytes[18] = bytes[19] = 1;
    copy = new Database(bytes);
  } else {
    copy = new Database(':memory:');
  }
  copy.pragma('foreign_keys = ON');
  migrate(copy);
  return copy;
}

function text(report: ImportReport): string {
  const lines: string[] = [];
  lines.push(`JellyCrowd import${report.dryRun ? ' (dry run: nothing written)' : ''}`);
  lines.push('');
  lines.push('store                      status   read  inserted  present  invalid  notes');
  for (const [name, s] of Object.entries(report.stores)) {
    const invalid = Object.values(s.invalid).reduce((a, n) => a + n, 0);
    const notes = Object.entries(s.notes).map(([k, n]) => `${k}: ${n}`).join(', ');
    lines.push(`${name.padEnd(26)} ${s.status.padEnd(7)} ${String(s.read).padStart(5)} ${String(s.inserted).padStart(9)} ${String(s.alreadyPresent).padStart(8)} ${String(invalid).padStart(8)}  ${notes}`);
    for (const [reason, n] of Object.entries(s.invalid)) lines.push(`${''.padEnd(26)}   invalid: ${reason}: ${n}`);
  }
  const st = report.settings;
  lines.push('');
  if (st.format) {
    lines.push(`settings (${st.format}): ${st.found} found, ${st.inserted} inserted, ${st.alreadyPresent} already set, ${st.secretsSet} secrets among them (never shown), ${st.invalid} invalid, ${st.notCarried} not carried (JellyCrowd's own or without object), ${st.unknown} unknown`);
    if (st.hiddenFromUsers) lines.push('warning: HiddenFromUsers is true in this configuration (taken after JellyCrowd\'s sleep?): ViewLok\'s member features are hidden until it is set back to false');
  } else {
    lines.push('settings: no configuration given');
  }
  const u = report.users;
  lines.push(u.checked
    ? `users: ${u.referenced} referenced, ${u.unknown} no longer in Jellyfin${u.unknown ? ` (rows: ${Object.entries(u.rowsOfUnknown).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`
    : `users: ${u.referenced} referenced, not checked against Jellyfin (--users or --jellyfin)`);
  return lines.join('\n');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let knownUsers: Set<string> | null = null;
  if (args.users) {
    let list: unknown;
    try {
      list = JSON.parse(readFileSync(args.users, 'utf8'));
    } catch {
      throw new Error('the users file is not readable JSON');
    }
    knownUsers = userIds(list);
  }
  else if (args.jellyfin) {
    const url = process.env.JELLYFIN_URL;
    const key = process.env.JELLYFIN_API_KEY;
    if (!url || !key) throw new Error('--jellyfin needs JELLYFIN_URL and JELLYFIN_API_KEY');
    knownUsers = new Set((await new JellyfinClient(url, key).listUsers()).flatMap((u) => normalizeId(u.Id) ?? []));
  }
  const db = database(args);
  try {
    const report = runImport({
      db,
      dataDir: args.data,
      config: args.config ? readFileSync(args.config, 'utf8') : null,
      knownUsers,
      dryRun: args.dryRun,
      skip: args.skip,
    });
    console.log(args.json ? JSON.stringify(report, null, 2) : text(report));
  } finally {
    db.close();
  }
}

main().catch((err: unknown) => {
  console.error(`import failed: ${(err as Error).message}`);
  process.exit(1);
});
