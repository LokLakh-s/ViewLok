// The core's configuration (config.ts): defaults, list parsing, and one clear message listing every problem. With
// the bricks' settings: test/private/configure.test.ts.
//
// Run with: npm test

import { ConfigError, loadConfig } from '../src/config.js';
import { assert, run, test } from './helpers/harness.js';

const MINIMAL = {
  JELLYFIN_URL: 'http://jellyfin:8096/',
  JELLYFIN_API_KEY: 'k-123',
};

function problemsOf(env: Record<string, string>): string[] {
  try {
    loadConfig(env);
  } catch (err) {
    assert.ok(err instanceof ConfigError);
    return err.problems;
  }
  assert.fail('the configuration was accepted');
}

test('a minimal environment gets the documented defaults', () => {
  const c = loadConfig(MINIMAL);
  assert.equal(c.port, 8080);
  assert.equal(c.host, '0.0.0.0');
  assert.equal(c.dataDir, '/data');
  assert.equal(c.logLevel, 'info');
  assert.equal(c.jellyfin.url, 'http://jellyfin:8096', 'trailing slash removed');
  assert.deepEqual(c.trustedProxies, ['127.0.0.1']);
  assert.equal(c.webDir, '', 'the site served by another');
  assert.equal(c.active, true);
  assert.deepEqual(c.watch, { enabled: true, libraryUser: null, sweepMinutes: 5, fullSweepMinutes: 60 }, 'Jellyfin watch on');
});

test('the Jellyfin watch: off with WATCH_JELLYFIN=false, and then nothing acts; its account and sweep intervals checked', () => {
  const c = loadConfig({ ...MINIMAL, WATCH_JELLYFIN: 'true', WATCH_LIBRARY_USER: ' lokview-library ', WATCH_SWEEP_MINUTES: '2', WATCH_FULL_SWEEP_MINUTES: '30' });
  assert.deepEqual(c.watch, { enabled: true, libraryUser: 'lokview-library', sweepMinutes: 2, fullSweepMinutes: 30 });
  const off = loadConfig({ ...MINIMAL, WATCH_JELLYFIN: 'false' });
  assert.deepEqual([off.watch.enabled, off.active], [false, false]);
  const idle = loadConfig({ ...MINIMAL, VIEWLOK_ACTIVE: 'false' });
  assert.deepEqual([idle.watch.enabled, idle.active], [true, false]);
  const problems = problemsOf({ ...MINIMAL, WATCH_JELLYFIN: 'yes', WATCH_SWEEP_MINUTES: '0' });
  assert.ok(problems.some((p) => p.startsWith('WATCH_JELLYFIN')));
  assert.ok(problems.some((p) => p.startsWith('WATCH_SWEEP_MINUTES')));
  assert.ok(problemsOf({ ...MINIMAL, VIEWLOK_ACTIVE: 'true', WATCH_JELLYFIN: 'false' }).some((p) => p.startsWith('VIEWLOK_ACTIVE=true needs WATCH_JELLYFIN')));
});

test('lists are split on commas, trimmed, without empty entries or duplicates', () => {
  assert.deepEqual(loadConfig({ ...MINIMAL, TRUSTED_PROXIES: '13.37.14.1, 127.0.0.1,, 13.37.14.1' }).trustedProxies, ['13.37.14.1', '127.0.0.1']);
});

test('every setting is read', () => {
  const c = loadConfig({ ...MINIMAL, PORT: '9000', HOST: '127.0.0.1', DATA_DIR: '/var/lib/lokview', LOG_LEVEL: 'DEBUG', LOG_RETENTION_DAYS: '3' });
  assert.equal(c.port, 9000);
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.dataDir, '/var/lib/lokview');
  assert.equal(c.logLevel, 'debug');
  assert.equal(c.logRetentionDays, 3);
});

test('an empty TRUSTED_PROXIES trusts no proxy at all', () => {
  assert.deepEqual(loadConfig({ ...MINIMAL, TRUSTED_PROXIES: '' }).trustedProxies, []);
});

test('missing required variables are all reported at once', () => {
  assert.deepEqual(problemsOf({}).map((p) => p.split(' ')[0]), ['JELLYFIN_URL', 'JELLYFIN_API_KEY']);
});

test('malformed values are reported with the variable name and the value', () => {
  const problems = problemsOf({ ...MINIMAL, JELLYFIN_URL: 'jellyfin:8096', PORT: '80a', TRUSTED_PROXIES: '13.37.14.1/33', LOG_LEVEL: 'verbose' });
  const expect = [['JELLYFIN_URL', 'jellyfin:8096'], ['PORT', '80a'], ['TRUSTED_PROXIES', '/33'], ['LOG_LEVEL', 'verbose']];
  for (const [name, value] of expect) {
    assert.ok(problems.some((p) => p.startsWith(name!) && p.includes(value!)), `${name} reported with ${value}`);
  }
  assert.equal(problems.length, expect.length);
});

test('the error message lists the problems but never the API key', () => {
  try {
    loadConfig({ ...MINIMAL, JELLYFIN_API_KEY: 'very-secret-key', JELLYFIN_URL: 'nope' });
    assert.fail('accepted');
  } catch (err) {
    assert.ok(err instanceof ConfigError);
    assert.match(err.message, /Invalid configuration:\n {2}- JELLYFIN_URL/);
    assert.ok(!err.message.includes('very-secret-key'));
  }
});

await run();
