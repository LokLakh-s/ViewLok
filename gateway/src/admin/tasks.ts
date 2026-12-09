// ViewLok's own tasks on the administrators' dashboard (asked 20/10/2026, the audit of the panel): Jellyfin's are
// there already, ViewLok's ran unseen. Each says when it last ran, when it runs next, whether it is running and why
// its last run failed; « Lancer » runs it now.
//   - GET  Maintenance/Tasks              the tasks ViewLok runs here (a task off, such as the genres without an OMDb
//                                         key, is not listed)
//   - POST Maintenance/Tasks/{id}/Run     202 once started (it goes on in the background), 409 when it is running or
//                                         may not act (LOKVIEW_ACTIVE off, the library not known yet), 404 unknown
// The sources: the requests' scheduler (requests/tasks.ts: « dispatch », « deletion »), the series' genres
// (genres/job.ts), and the bricks' own (bricks.ts), after the core's in the order of their ids.

import { notFound, ok, problem } from '../api/http.js';
import { brand } from '../brand/index.js';
import type { Router } from '../api/router.js';

/** The core's tasks, in the dashboard's order. */
export const TASK_IDS = ['dispatch', 'deletion', 'genres'] as const;
/** A core task's id, or a brick's. */
export type TaskId = (typeof TASK_IDS)[number] | (string & {});

export interface TaskState {
  /** Epoch ms of the end of its last run; null: not yet since the start. */
  lastRunAt: number | null;
  /** Epoch ms of its next run; null: none planned (stopped). */
  nextAt: number | null;
  running: boolean;
  lastError: string | null;
}

export interface TaskSource {
  id: TaskId;
  state(): TaskState;
  /** Starts a run now without waiting for it: 'started', or why not. */
  run(): 'started' | 'running' | 'refused';
}

export class ViewLokTasks {
  private readonly sources = new Map<TaskId, TaskSource>();

  add(source: TaskSource): void {
    this.sources.set(source.id, source);
  }

  /** In the dashboard's order: the core's, then the bricks'. */
  list(): TaskSource[] {
    const core: readonly string[] = TASK_IDS;
    const bricks = [...this.sources.keys()].filter((id) => !core.includes(id)).sort();
    return [...TASK_IDS, ...bricks].flatMap((id) => this.sources.get(id) ?? []);
  }

  get(id: string): TaskSource | null {
    return this.sources.get(id) ?? null;
  }
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function taskRoutes(r: Router, tasks: ViewLokTasks) {
  const adminOnly = { access: 'admin' as const };

  r.get('/Maintenance/Tasks', adminOnly, async (_req, reply) => ok(reply, tasks.list().map((t) => {
    const s = t.state();
    return { Id: t.id, LastRunAt: iso(s.lastRunAt), NextRunAt: iso(s.nextAt), Running: s.running, LastError: s.lastError };
  })));

  r.post('/Maintenance/Tasks/:id/Run', adminOnly, async (req, reply) => {
    const task = tasks.get((req.params as { id: string }).id);
    if (!task) return notFound(reply);
    const outcome = task.run();
    if (outcome === 'running') return problem(reply, 409, 'This task is running already.');
    if (outcome === 'refused') return problem(reply, 409, `${brand.name} does not act now (LOKVIEW_ACTIVE off, or the library not known yet).`);
    return reply.status(202).send({ Started: true });
  });
}
