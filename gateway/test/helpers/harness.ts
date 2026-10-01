// A minimal test runner: cases run one after another, each failure is printed with its
// cause, and the process exits non-zero if any failed.

export { strict as assert } from 'node:assert';

/**
 * Lets work nobody waits for finish: at least `ms`, in 50 turns of the event loop. A plain timer of 50 ms is not enough on
 * a loaded machine, where the process may not run at all meanwhile (CI, 22/12/2026: two deployments stopped by it).
 */
export async function settle(ms = 50): Promise<void> {
  for (let i = 0; i < 50; i++) await new Promise((resolve) => setTimeout(resolve, ms / 50));
}

type Case = { name: string; fn: () => unknown };
const cases: Case[] = [];

export function test(name: string, fn: () => unknown): void {
  cases.push({ name, fn });
}

/** Runs the registered cases, then `cleanup`, then exits. */
export async function run(cleanup?: () => unknown): Promise<never> {
  let failed = 0;
  for (const { name, fn } of cases) {
    try {
      await fn();
      console.log(`✓ ${name}`);
    } catch (err) {
      failed++;
      console.log(`✗ ${name}`);
      console.error(String((err as Error)?.stack ?? err).replace(/^/gm, '    '));
    }
  }
  await cleanup?.();
  console.log(`${cases.length - failed}/${cases.length} passed`);
  process.exit(failed > 0 ? 1 : 0);
}
