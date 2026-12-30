// Which end-to-end tests a push or a pull request runs (.github/workflows/ci.yml): the essential paths and the specs it
// changed, in one run; nothing when the app did not change (these tests mock every server); the whole suite when the
// last commit's message holds COMPLETE (before a release), or when what changed is unknown and the run was asked by hand.
//
//   BEFORE=<commit> MESSAGE="$(git log -1 --format=%B)" node scripts/ci/e2e-plan.mjs
//
// Writes `matrix=<JSON>` (empty: no test) and `android=<true|false>` to $GITHUB_OUTPUT, and says why on the output.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const COMPLETE = '[full e2e]';
/** Signing in, the home and a title, the menu, the player, the search, the settings: the paths everyone takes. */
export const ESSENTIAL = ['smoke', 'sign-in', 'nav', 'player', 'search', 'admin-settings'].map((name) => `e2e/${name}.spec.ts`);
/** The pictures of the guide and of the README (GUIDE_SHOTS), when the last commit's message holds this: a job of their
 * own, its screenshots kept as the run's artifact. */
export const GUIDE = '[guide shots]';
/** More changed specs than that: the whole suite. */
export const MOST_CHANGED = 8;

/** `changed`: the files the push changed; null when unknown (a first push, a rewritten branch). */
export function plan(changed, message) {
  const { include, why } = tests(changed, message);
  const android = native(changed, message);
  if (!message.includes(GUIDE)) return { include, why, android };
  const guide = { name: 'guide', args: 'e2e/guide-shots.spec.ts e2e/readme-shots.spec.ts', desktop: false, guide: true };
  return { include: [...include, guide], why: `${why}; the guide's pictures`, android };
}

/** Whether the Android app is built too: the whole suite, or what its native project is made of changed. */
const native = (changed, message) => message.includes(COMPLETE)
  || (changed ?? []).some((f) => /^app\/(modules|patches|plugins)\/|^app\/(app|package)\.json$|^app\/scripts\/build-android\.sh$/.test(f));

function tests(changed, message) {
  const desktop = !changed || changed.some((f) => f.startsWith('desktop/'));
  if (message.includes(COMPLETE)) return { include: [{ name: 'e2e (all)', args: '', desktop: true }], why: 'the whole suite, asked by the commit\'s message' };
  if (changed && !changed.some((f) => /^(app|desktop)\//.test(f) || f === 'scripts/ci/e2e-plan.mjs' || f === '.github/workflows/ci.yml')) {
    return { include: [], why: 'none: the app did not change' };
  }
  const specs = (changed ?? []).filter((f) => /^app\/e2e\/[^/]+\.spec\.ts$/.test(f)).map((f) => f.slice('app/'.length)).filter((f) => !ESSENTIAL.includes(f));
  if (specs.length > MOST_CHANGED) return { include: [{ name: 'e2e (all)', args: '', desktop }], why: `the whole suite: ${specs.length} spec files changed` };
  return {
    include: [{ name: 'e2e', args: [...ESSENTIAL, ...specs].join(' '), desktop }],
    why: `the essential paths${specs.length ? ` and ${specs.join(', ')}` : ''}`,
  };
}

function changedSince(before) {
  if (!before || /^0+$/.test(before)) return null;
  try {
    // The CI's clone holds one commit: the one before is fetched alone.
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true') {
      execFileSync('git', ['fetch', '--quiet', '--no-tags', '--depth=1', 'origin', before], { stdio: 'ignore' });
    }
    // A deleted spec is no test to run.
    return execFileSync('git', ['diff', '--name-only', '-z', '--diff-filter=d', before, 'HEAD'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { include, why, android } = plan(changedSince(process.env.BEFORE), process.env.MESSAGE ?? '');
  console.log(`e2e: ${why}${android ? '; the Android app built' : ''}`);
  const line = `matrix=${include.length ? JSON.stringify({ include }) : ''}\nandroid=${android}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  else process.stdout.write(line);
}
