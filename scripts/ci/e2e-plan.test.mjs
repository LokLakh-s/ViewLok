import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { COMPLETE, ESSENTIAL, GUIDE, MOST_CHANGED, plan } from './e2e-plan.mjs';

const root = new URL('../../app/', import.meta.url);

test('the essential specs exist', () => {
  for (const spec of ESSENTIAL) assert.ok(existsSync(new URL(spec, root)), spec);
});

test('a push of the app: one run, with the specs it changed, once each', () => {
  const { include } = plan(['app/src/a.ts', 'app/e2e/nav.spec.ts', 'app/e2e/guide.spec.ts', 'app/e2e/mocks.ts'], 'x');
  assert.equal(include.length, 1);
  assert.equal(include[0].args, [...ESSENTIAL, 'e2e/guide.spec.ts'].join(' '));
  assert.equal(include[0].desktop, false);
});

test('the gateway alone: no run; what changed unknown: the essential ones, the desktop app too', () => {
  assert.deepEqual(plan(['gateway/src/settings.ts', 'docs/a.md'], 'x').include, []);
  assert.equal(plan(null, 'x').include[0].args, ESSENTIAL.join(' '));
  assert.equal(plan(null, 'x').include[0].desktop, true);
  for (const f of ['.github/workflows/ci.yml', 'desktop/setup.js']) assert.equal(plan([f], 'x').include[0].desktop, f.startsWith('desktop/'), f);
});

test('too many changed specs: the whole suite, and said', () => {
  const { include, why } = plan(Array.from({ length: MOST_CHANGED + 1 }, (_, i) => `app/e2e/s${i}.spec.ts`), 'x');
  assert.equal(include[0].args, '');
  assert.match(why, /whole suite/);
});

test('the whole suite, asked by the message', () => {
  const { include } = plan(['app/src/a.ts'], `Release ${COMPLETE}`);
  assert.deepEqual(include, [{ name: 'e2e (all)', args: '', desktop: true }]);
});

test('the Android app: built when its native project changed, and with the whole suite', () => {
  for (const f of ['app/modules/a/b.kt', 'app/app.json', 'app/package.json', 'app/patches/x.patch', 'app/scripts/build-android.sh']) assert.equal(plan([f], 'x').android, true, f);
  assert.equal(plan(['app/src/a.ts', 'gateway/package.json'], 'x').android, false);
  assert.equal(plan(null, 'x').android, false);
  assert.equal(plan([], COMPLETE).android, true);
});

test('the guide\'s pictures, asked by the message: a job of their own, beside the run the push gets', () => {
  const asked = plan(['app/src/a.ts'], `Pictures ${GUIDE}`).include;
  assert.equal(asked.length, 2);
  assert.equal(asked[1].guide, true);
  for (const spec of asked[1].args.split(' ')) assert.ok(existsSync(new URL(spec, root)), spec);
  assert.equal(plan([], `Pictures ${GUIDE}`).include.length, 1);
});
