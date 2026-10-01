// What the unowned cleanup (requests/unowned.ts) would delete now: to look at before switching it on at the
// changeover. It deletes nothing; the deletion task does, once UnownedCleanupLibraryIds is set and ViewLok acts
// (or POST /lokview-api/Maintenance/Unowned/Run). Run inside the gateway's container, with its database:
//
//   node dist/cli/unowned.js [--libraries <id>,<id>] [--db <lokview.db>]
//
// --libraries: in place of the setting (to look before setting it). Prints names, never a token.
// Exit code: 0, or 1 when Jellyfin could not be read.

import { join } from 'node:path';
import Fastify from 'fastify';
import { openDb } from '../db.js';
import { JellyfinClient } from '../jellyfin.js';
import { LibraryIndex } from '../library/index.js';
import { SeriesMappingStore } from '../servarr/series-mapping.js';
import { ActivityLog } from '../members/activity.js';
import { formatBytes } from '../requests/admin-routes.js';
import { describe } from '../requests/removal.js';
import { RequestStore } from '../requests/store.js';
import { UnownedSweep } from '../requests/unowned.js';
import { SettingsStore } from '../settings.js';

const env = (name: string) => process.env[name]?.trim() ?? '';
const url = env('JELLYFIN_URL');
const key = env('JELLYFIN_API_KEY');
if (!url || !key) {
  console.error('JELLYFIN_URL and JELLYFIN_API_KEY are required');
  process.exit(1);
}
const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? '' : null;
};
const db = openDb(option('--db') ?? join(process.env.DATA_DIR || '/data', 'lokview.db'));
const libraries = option('--libraries');
const sweep = new UnownedSweep({
  jellyfin: new JellyfinClient(url, key), store: new RequestStore(db), index: new LibraryIndex(db, new SeriesMappingStore(db)), settings: new SettingsStore(db), mappings: new SeriesMappingStore(db),
  activity: new ActivityLog(db), log: Fastify({ logger: { level: 'warn', stream: process.stderr } }).log,
}, libraries === null ? null : libraries.split(',').map((s) => s.trim()).filter(Boolean));

try {
  const plan = await sweep.plan();
  if (plan.libraries.length === 0) {
    console.log('no library: set UnownedCleanupLibraryIds, or pass --libraries');
  } else {
    console.log(`libraries: ${plan.libraries.map((l) => `${l.name} (${l.id})`).join(', ')}`);
    console.log(`titles looked at: ${plan.considered}; titles to delete: ${plan.titles}, of which ${plan.unexplained} ViewLok did not release itself (a run stops past ${plan.limit} of those)`);
    for (const c of plan.candidates) console.log(`  delete  [${c.libraryName}] ${describe(c.target)}  ${formatBytes(c.sizeBytes)}  added ${c.addedAt ?? '?'}`);
    for (const x of plan.skipped) console.log(`  leave   [${x.libraryName}] ${x.name}  (${x.reason === 'recent' ? 'added less than 24 h ago' : 'no TMDB id'})`);
    if (plan.unexplained > plan.limit) console.log('(too many: a run would stop and delete nothing; POST Maintenance/Unowned/Run {"Force": true} goes past it)');
  }
  db.close();
  process.exit(0);
} catch (err) {
  console.error(`could not plan: ${(err as Error).message}`);
  db.close();
  process.exit(1);
}
