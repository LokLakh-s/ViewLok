// The changeover's one-off tidy-up of the Enfants folder (decided 02/10/2026): every title a child already
// wants (an active request of a child account) is moved to the Enfants root folder of Radarr or Sonarr when it is
// stored elsewhere. New requests are placed there as they are sent (servarr/download-client.ts); this covers
// what was requested before. Run inside the gateway's container, with its database and settings:
//
//   node dist/cli/kids-folders.js [--apply] [--db <lokview.db>]
//
// Without --apply, it says what it would move. It prints counts and TMDB ids only. Exit code: 0, or 1.

import { join } from 'node:path';
import { openDb } from '../db.js';
import { RequestStore } from '../requests/store.js';
import { wantedByChild } from '../requests/scope.js';
import { ServarrClient } from '../servarr/client.js';
import { ServarrDownloadClient } from '../servarr/download-client.js';
import { SettingsStore } from '../settings.js';
import { CachingTmdbClient, TmdbClient } from '../tmdb.js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const dbArg = args.indexOf('--db');
const db = openDb(dbArg >= 0 ? args[dbArg + 1]! : join(process.env.DATA_DIR || '/data', 'lokview.db'));
const settings = new SettingsStore(db);
const tmdb = new CachingTmdbClient(new TmdbClient({ apiKey: () => String(settings.get('TmdbApiKey') ?? ''), baseUrl: process.env.TMDB_URL || undefined }));
const client = new ServarrDownloadClient({ servarr: new ServarrClient(), tmdb, settings: () => settings.all() });

const children = new Set((db.prepare('SELECT user_id FROM child_accounts').all() as { user_id: string }[]).map((r) => r.user_id));
const all = new RequestStore(db).all();
const titles = new Map<string, { mediaType: string; tmdbId: number }>();
for (const r of all) {
  if (children.has(r.userId) && wantedByChild(all, r, (u) => children.has(u))) titles.set(`${r.mediaType}:${r.tmdbId}`, { mediaType: r.mediaType, tmdbId: r.tmdbId });
}

const counts: Record<string, number> = { off: 0, absent: 0, 'in-place': 0, 'to-move': 0, moved: 0, failed: 0 };
const listed: Record<string, string[]> = { 'to-move': [], moved: [], failed: [] };
for (const t of titles.values()) {
  try {
    const where = await client.placeForChild(t.mediaType, t.tmdbId, apply);
    counts[where]!++;
    if (where in listed) listed[where]!.push(`${t.mediaType}:${t.tmdbId}`);
  } catch (err) {
    counts.failed!++;
    listed.failed!.push(`${t.mediaType}:${t.tmdbId} (${(err as Error).message.slice(0, 120)})`);
  }
}
console.log(`titles wanted by a child: ${titles.size}`);
for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
for (const [k, v] of Object.entries(listed)) if (v.length) console.log(`${k}: ${v.join(', ')}`);
if (!apply && counts['to-move']) console.log('(nothing moved: --apply to move them)');
db.close();
process.exit(counts.failed ? 1 : 0);
