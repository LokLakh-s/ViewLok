// ViewLok's own tasks on the administrators' dashboard (admin/tasks.ts, 20/10/2026): what each did last and does
// next, « Lancer » without waiting, refused while running or while ViewLok may not act; administrators only.
//
// Run with: npm test

import { ViewLokTasks, taskRoutes, type TaskState } from '../src/admin/tasks.js';
import { TaskScheduler } from '../src/requests/tasks.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const quiet = { warn() {}, info() {}, error() {}, debug() {} } as never;

test('the scheduler: « Lancer » starts a task without waiting, refuses while it runs or may not act; its next run only when it may', async () => {
  let clock = 1_000_000;
  let release: () => void = () => {};
  let active = true;
  const s = new TaskScheduler([
    { name: 'deletion', intervalMs: () => 15 * 60_000, firstDelayMs: 120_000, acts: true, run: () => new Promise<void>((done) => { release = done; }) },
  ], { active: () => active, libraryReady: () => true, log: quiet, now: () => clock });
  assert.deepEqual(s.stateOf('deletion'), { lastRunAt: null, nextAt: 1_120_000, running: false, lastError: null });
  assert.equal(s.trigger('deletion'), 'started');
  assert.equal(s.stateOf('deletion')!.running, true);
  assert.equal(s.trigger('deletion'), 'running');
  clock = 1_500_000;
  release();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(s.stateOf('deletion'), { lastRunAt: 1_500_000, nextAt: 1_500_000 + 15 * 60_000, running: false, lastError: null });
  active = false;
  assert.equal(s.trigger('deletion'), 'refused');
  assert.equal(s.stateOf('deletion')!.nextAt, null, 'it will not run while ViewLok does not act');
  assert.equal(s.trigger('unknown'), 'refused');
  assert.equal(s.stateOf('unknown'), null);
});

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');

test('GET Maintenance/Tasks: the requests\' tasks with their states; POST …/Run: 202, 409, 404; administrators only', async () => {
  const list = (await m.get('/Maintenance/Tasks', admin)).json as { Id: string; LastRunAt: string | null; NextRunAt: string | null; Running: boolean; LastError: string | null }[];
  assert.deepEqual(list.map((t) => t.Id), ['dispatch', 'deletion'], 'the genres and the live TV are added by app.ts when they are on');
  assert.equal((await m.get('/Maintenance/Tasks', alice)).status, 403);
  assert.equal((await m.post('/Maintenance/Tasks/deletion/Run', alice, {})).status, 403);
  assert.equal((await m.post('/Maintenance/Tasks/nothing/Run', admin, {})).status, 404);

  // A source of its own (as app.ts adds the genres): started, then refused while it runs.
  let state: TaskState = { lastRunAt: null, nextAt: Date.parse('2026-10-20T12:00:00Z'), running: false, lastError: 'OMDb: 401' };
  m.api.tasks.add({ id: 'genres', state: () => state, run: () => {
    if (state.running) return 'running';
    state = { ...state, running: true };
    return 'started';
  } });
  const started = await m.post('/Maintenance/Tasks/genres/Run', admin, {});
  assert.equal(started.status, 202);
  assert.equal((await m.post('/Maintenance/Tasks/genres/Run', admin, {})).status, 409);
  const genres = ((await m.get('/Maintenance/Tasks', admin)).json as typeof list).find((t) => t.Id === 'genres');
  // A null is left out, as everywhere in JellyCrowd's JSON (never run yet: no LastRunAt).
  assert.deepEqual(genres, { Id: 'genres', NextRunAt: '2026-10-20T12:00:00.000Z', Running: true, LastError: 'OMDb: 401' });
});

test("the order of the dashboard, whatever the order of the sources: the core's, then the bricks' by their ids", () => {
  const tasks = new ViewLokTasks();
  const source = (id: string) => ({ id, state: () => ({ lastRunAt: null, nextAt: null, running: false, lastError: null }), run: () => 'started' as const });
  for (const id of ['zz-brick', 'genres', 'aa-brick', 'deletion']) tasks.add(source(id));
  assert.deepEqual(tasks.list().map((t) => t.id), ['deletion', 'genres', 'aa-brick', 'zz-brick']);
  assert.equal(tasks.get('dispatch'), null);
  assert.equal(typeof taskRoutes, 'function');
});

await run(() => m.close());
