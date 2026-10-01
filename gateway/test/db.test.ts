// The schema's migrations: a new database gets every table; opening twice changes nothing; a failing migration leaves
// the database as it was; a newer database is refused; a brick's own migrations (migrateBrick) are kept apart. The
// bricks' tables, and a database made before they were theirs: test/private/brick-migrations.test.ts.
//
// Run with: npm test

import Database from 'better-sqlite3';
import { migrate, migrateBrick, MigrationError, openDb, schemaVersion } from '../src/db.js';
import { LATEST_VERSION, MIGRATIONS } from '../src/migrations.js';
import { assert, run, test } from './helpers/harness.js';

const tables = (db: Database.Database) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);

test('a new database is at the latest version with every table', () => {
  const db = openDb(':memory:');
  assert.equal(schemaVersion(db), LATEST_VERSION);
  assert.equal(LATEST_VERSION, 40);
  const names = tables(db);
  for (const t of [
    'brick_versions', 'requests', 'quota_overrides', 'user_groups', 'user_group_members', 'child_accounts', 'child_parents',
    'watchlist', 'reviews', 'reports', 'polls', 'poll_options', 'poll_votes', 'notifications', 'member_prefs', 'hidden_resume',
    'playback_history', 'activity_log', 'auto_requests', 'adaptive_quota', 'adaptive_daily_watch', 'settings', 'import_runs',
    'library_items', 'watch_state', 'server_keys', 'child_device_locks', 'parent_pins', 'expiry_warnings', 'unowned_since', 'series_mappings', 'likes', 'series_genres', 'downloads',
    'liked_release_alerts', 'released_titles',
  ]) assert.ok(names.includes(t), `table ${t}`);
  const columns = (table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  assert.ok(columns('quota_overrides').includes('plugin_access') && columns('user_groups').includes('plugin_access'), 'PluginAccess (version 4)');
  assert.ok(columns('member_prefs').includes('language'), 'the declared language (version 4)');
  assert.ok(columns('member_prefs').includes('liked_releases') && columns('member_prefs').includes('notify_liked_releases'), 'the releases of liked titles (version 25)');
  assert.ok(columns('bad_media').includes('download_id') && columns('bad_media').includes('owner_ids'), 'the bad media reported (version 27)');
  assert.ok(columns('child_accounts').includes('provider_username') && columns('child_accounts').includes('created_at'), "a child's own provider account (version 5)");
  assert.ok(columns('requests').includes('dispatch_failing_since') && columns('requests').includes('awaiting_release_date'), 'JellyCrowd 1.7 (version 11)');
  assert.ok(columns('requests').includes('held_for_space'), 'a request held for room on the disk (version 33)');
  assert.ok(columns('member_prefs').includes('by_email'), 'e-mails at all (version 15)');
  assert.ok(['season', 'episode', 'item_id'].every((c) => columns('reports').includes(c)), "a report's season, episode and item (version 16)");
  assert.ok(['user_id', 'day', 'item_id', 'first_at'].every((c) => columns('downloads').includes(c)), 'downloads of the day (version 18)');
  assert.ok(columns('member_prefs').includes('keep_days'), 'how long a member keeps their media (version 19)');
  assert.ok(columns('member_prefs').includes('keep_series_days'), 'how long a member keeps their series (version 34)');
  for (const t of ['friend_profiles', 'friendships', 'recommendations']) assert.ok(names.includes(t), `${t} (version 20)`);
  assert.ok(names.includes('playlist_shares'), 'playlist_shares (version 22)');
  for (const t of ['oidc_links', 'app_sessions', 'audiobooks', 'storage_tiers', 'episode_watch']) assert.ok(!names.includes(t), `${t}: a brick's`);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  db.close();
});

test("a brick's own migrations: their version apart, applied once; a database that has its tables keeps them", () => {
  const brick = [
    { version: 1, name: 'one', sql: 'CREATE TABLE brick_one (a TEXT);' },
    { version: 2, name: 'two', sql: 'ALTER TABLE brick_one ADD COLUMN b TEXT;' },
  ];
  const fresh = openDb(':memory:');
  assert.deepEqual(migrateBrick(fresh, 'test', brick), [1, 2]);
  assert.deepEqual(migrateBrick(fresh, 'test', brick), [], 'a second pass applies nothing');
  assert.equal(schemaVersion(fresh), LATEST_VERSION, "the core's version untouched");
  assert.deepEqual(fresh.prepare('SELECT brick, version FROM brick_versions').all(), [{ brick: 'test', version: 2 }]);
  fresh.close();
  // Its table made before (its first version only): taken on as it is, the second applied.
  const before = openDb(':memory:');
  before.exec("CREATE TABLE brick_one (a TEXT); INSERT INTO brick_one VALUES ('kept');");
  assert.deepEqual(migrateBrick(before, 'test', brick, () => 1), [2]);
  assert.deepEqual(before.prepare('SELECT a, b FROM brick_one').all(), [{ a: 'kept', b: null }]);
  assert.throws(() => migrateBrick(before, 'test', brick.slice(0, 1)), MigrationError, 'a newer brick refused');
  before.close();
});

test('version 34: a choice longer than the films\' 30 days goes back to the general time, and its films get 7 more days', () => {
  const db = new Database(':memory:');
  migrate(db, MIGRATIONS.filter((m) => m.version < 34));
  const pref = db.prepare('INSERT INTO member_prefs (user_id, keep_days) VALUES (?, ?)');
  pref.run('long', 60);
  pref.run('month', 30);
  pref.run('none', null);
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('ExpiryNotBefore', '\"2026-01-01T00:00:00.000Z\"', 'x')").run();
  migrate(db);
  const keep = (id: string) => db.prepare('SELECT keep_days AS d, keep_series_days AS s FROM member_prefs WHERE user_id = ?').get(id);
  for (const id of ['long', 'month', 'none']) assert.deepEqual(keep(id), { d: null, s: null }, id);
  const floor = JSON.parse((db.prepare("SELECT value FROM settings WHERE key = 'ExpiryNotBefore'").get() as { value: string }).value) as string;
  assert.ok(Date.parse(floor) > Date.now() + 6 * 86_400_000, 'moved 7 days ahead');
  db.close();
});

test('version 34: without such a choice, ExpiryNotBefore is left as it was', () => {
  const db = new Database(':memory:');
  migrate(db, MIGRATIONS.filter((m) => m.version < 34));
  db.prepare('INSERT INTO member_prefs (user_id, keep_days) VALUES (?, ?)').run('month', 30);
  migrate(db);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'ExpiryNotBefore'").get(), undefined);
  db.close();
});

test('a failing migration leaves the database at the previous version', () => {
  const db = new Database(':memory:');
  const broken = [...MIGRATIONS, { version: LATEST_VERSION + 1, name: 'broken', sql: 'CREATE TABLE x (a); CREATE TABLE x (a);' }];
  assert.throws(() => migrate(db, broken));
  assert.equal(schemaVersion(db), LATEST_VERSION, 'the good ones are kept');
  assert.ok(!tables(db).includes('x'), 'the broken one left nothing');
  db.close();
});

test('a database from a newer gateway is refused', () => {
  const db = new Database(':memory:');
  db.pragma(`user_version = ${LATEST_VERSION + 1}`);
  assert.throws(() => migrate(db), MigrationError);
  db.close();
});

test('constraints hold: request status and media type, one watchlist entry per title', () => {
  const db = openDb(':memory:');
  const req = db.prepare(`INSERT INTO requests (id, user_id, tmdb_id, media_type, title, status, requested_at) VALUES (?, 'u', 1, ?, 't', ?, 'x')`);
  req.run('a', 'movie', 'Available');
  assert.throws(() => req.run('b', 'movie', 'Lost'));
  assert.throws(() => req.run('c', 'book', 'Pending'));
  const wl = db.prepare(`INSERT INTO watchlist (id, user_id, tmdb_id, media_type, title, added_at) VALUES (?, 'u', 1, 'movie', 't', 'x')`);
  wl.run('w1');
  assert.throws(() => wl.run('w2'));
  // Removing a poll removes its options and votes.
  db.exec(`INSERT INTO polls (id, question, created_at) VALUES ('p', 'q', 'x');
    INSERT INTO poll_options (id, poll_id, position, text) VALUES ('o', 'p', 0, 'yes');
    INSERT INTO poll_votes (poll_id, user_id, voted_at) VALUES ('p', 'u', 'x');
    DELETE FROM polls WHERE id = 'p';`);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM poll_options').get() as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM poll_votes').get() as { n: number }).n, 0);
  db.close();
});

await run();
