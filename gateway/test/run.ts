// Runs every test file, each in a process of its own (no state shared between files): the core's (test/*.test.ts),
// then the bricks' (test/private/*.test.ts) when there is such a folder. Stops at the first file that fails.
// `npm test -- name…` runs only the files whose name holds one of the words.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const filesOf = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.test.ts')).sort().map((f) => join(dir, f)) : []);
const words = process.argv.slice(2);
const files = [...filesOf(here), ...filesOf(join(here, 'private'))]
  .filter((f) => words.length === 0 || words.some((w) => f.includes(w)));

for (const file of files) {
  const { status, signal } = spawnSync(process.execPath, ['--import', 'tsx', file], { stdio: 'inherit' });
  if (status !== 0) {
    console.error(`\n${file}: ${signal ? `killed (${signal})` : `exit ${status}`}`);
    process.exit(status ?? 1);
  }
}
console.log(`\n${files.length} test files passed`);
