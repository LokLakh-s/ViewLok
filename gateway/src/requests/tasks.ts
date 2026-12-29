// ViewLok's scheduled tasks, at JellyCrowd's frequencies (docs/sortie-jellycrowd/1-demandes-telechargement.md
// §15): each runs again an interval after its previous run ended, never twice at once. A task
// that acts (on Radarr/Sonarr, on the library, on requests) only runs while ViewLok is active
// (VIEWLOK_ACTIVE) AND the library index is known (the Jellyfin watch's first full sweep of this
// run succeeded): an empty or stale index would make every ownership look gone.

import type { FastifyBaseLogger } from 'fastify';

export interface ScheduledTask {
  name: string;
  /** Read at each scheduling, so that a setting change takes effect without a restart. */
  intervalMs: () => number;
  /** Before the first run. */
  firstDelayMs: number;
  /** Gated by the switch and the library index. */
  acts: boolean;
  run: () => Promise<unknown>;
}

export interface SchedulerOptions {
  active: () => boolean;
  libraryReady: () => boolean;
  log: FastifyBaseLogger;
  now?: () => number;
  /** How often due tasks are looked for (default 15 s). */
  tickMs?: number;
}

export class TaskScheduler {
  private readonly state = new Map<string, { nextAt: number; running: boolean; lastRunAt: number | null; lastError: string | null }>();
  private timer: NodeJS.Timeout | null = null;
  private readonly now: () => number;

  constructor(private readonly tasks: readonly ScheduledTask[], private readonly o: SchedulerOptions) {
    this.now = o.now ?? Date.now;
    const start = this.now();
    for (const t of tasks) this.state.set(t.name, { nextAt: start + t.firstDelayMs, running: false, lastRunAt: null, lastError: null });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.o.tickMs ?? 15_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Whether an acting task may run now. */
  canAct(): boolean {
    return this.o.active() && this.o.libraryReady();
  }

  /** Runs every due task (resolves once those started here are done). */
  async tick(): Promise<void> {
    const due = this.tasks.filter((t) => {
      const st = this.state.get(t.name)!;
      return !st.running && this.now() >= st.nextAt && (!t.acts || this.canAct());
    });
    await Promise.all(due.map((t) => this.runTask(t)));
  }

  /** Runs one task now, whatever its schedule (still refused when it acts and may not). */
  async runNow(name: string): Promise<boolean> {
    const t = this.tasks.find((x) => x.name === name);
    if (!t || (t.acts && !this.canAct()) || this.state.get(name)!.running) return false;
    await this.runTask(t);
    return true;
  }

  /**
   * The same, without waiting (the dashboard's « Lancer », admin/tasks.ts): 'started', 'running' when it is, 'refused'
   * when it acts and may not (or is unknown).
   */
  trigger(name: string): 'started' | 'running' | 'refused' {
    const t = this.tasks.find((x) => x.name === name);
    if (!t || (t.acts && !this.canAct())) return 'refused';
    if (this.state.get(name)!.running) return 'running';
    void this.runTask(t);
    return 'started';
  }

  /** A task's state for the dashboard; its next run is due only once ViewLok may act, for one that acts. */
  stateOf(name: string): { lastRunAt: number | null; nextAt: number | null; running: boolean; lastError: string | null } | null {
    const t = this.tasks.find((x) => x.name === name);
    const st = this.state.get(name);
    if (!t || !st) return null;
    return { lastRunAt: st.lastRunAt, nextAt: !t.acts || this.canAct() ? st.nextAt : null, running: st.running, lastError: st.lastError };
  }

  private async runTask(t: ScheduledTask): Promise<void> {
    const st = this.state.get(t.name)!;
    st.running = true;
    try {
      await t.run();
      st.lastError = null;
    } catch (err) {
      st.lastError = (err as Error).message;
      this.o.log.warn({ task: t.name, err: st.lastError }, 'scheduled task failed');
    } finally {
      st.running = false;
      st.lastRunAt = this.now();
      st.nextAt = st.lastRunAt + Math.max(60_000, t.intervalMs());
    }
  }

  /** What each task did last, for the logs and the tests. */
  status(): { name: string; lastRunAt: number | null; nextAt: number; lastError: string | null }[] {
    return this.tasks.map((t) => ({ name: t.name, ...this.state.get(t.name)! }));
  }
}

/**
 * LibraryEventEntryPoint's debounce (JC/Services/LibraryEventEntryPoint.cs:38-66), on the leading
 * edge: an event within 5 s of the last run is dropped; the 5 min reconciliation catches it up
 * (1-demandes §20 E 25, reproduced).
 */
export class LeadingEdgeDebounce {
  private last = -Infinity;

  constructor(private readonly windowMs = 5000, private readonly now: () => number = Date.now) {}

  /** Whether to run now. */
  hit(): boolean {
    const t = this.now();
    if (t - this.last < this.windowMs) return false;
    this.last = t;
    return true;
  }
}
