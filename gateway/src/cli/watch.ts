// Runs the Jellyfin watch alone and prints what it sees, one JSON object per line: the
// index after each library change ({"kind":"index"}), then every event (titles, playback,
// connections). Used by the real test (e2e/watch_e2e.py) and to look at a Jellyfin by hand.
//
//   JELLYFIN_URL=… JELLYFIN_API_KEY=… [WATCH_LIBRARY_USER=…] [WATCH_SWEEP_MINUTES=…]
//   node dist/cli/watch.js [--db <file>]   (default: in memory)
//
// Prints no token. Stops on SIGTERM or SIGINT.

import Fastify from 'fastify';
import { openDb } from '../db.js';
import { JellyfinClient } from '../jellyfin.js';
import { LibraryIndex } from '../library/index.js';
import { SeriesMappingStore } from '../servarr/series-mapping.js';
import { JellyfinWatcher } from '../watch/watcher.js';

const env = (name: string) => process.env[name]?.trim() ?? '';
const url = env('JELLYFIN_URL');
const key = env('JELLYFIN_API_KEY');
if (!url || !key) {
  console.error('JELLYFIN_URL and JELLYFIN_API_KEY are required');
  process.exit(1);
}
const dbArg = process.argv.indexOf('--db');
const db = openDb(dbArg > 0 ? process.argv[dbArg + 1]! : ':memory:');
const index = new LibraryIndex(db, new SeriesMappingStore(db));
// Fastify's logger (pino) on stderr, so that stdout holds the events only.
const log = Fastify({ logger: { level: env('LOG_LEVEL') || 'info', stream: process.stderr } }).log;
const print = (o: unknown) => process.stdout.write(`${JSON.stringify(o)}\n`);
const printIndex = () => print({ kind: 'index', at: new Date().toISOString(), items: index.count(), media: index.listLibraryMedia() });

const watcher = new JellyfinWatcher({
  jellyfin: new JellyfinClient(url, key),
  index,
  db,
  log,
  libraryUser: env('WATCH_LIBRARY_USER') || null,
  sweepMinutes: Number(env('WATCH_SWEEP_MINUTES') || 5),
  fullSweepMinutes: Number(env('WATCH_FULL_SWEEP_MINUTES') || 60),
  progressEveryMs: Number(env('WATCH_PROGRESS_SECONDS') || 60) * 1000,
});
let pending: NodeJS.Timeout | null = null;
watcher.on((e) => {
  print(e);
  // One index line after a burst of title events.
  if (e.kind.startsWith('title-')) {
    if (pending) clearTimeout(pending);
    pending = setTimeout(printIndex, 200);
  }
});

const stop = () => {
  watcher.stop();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

await watcher.start();
printIndex();
