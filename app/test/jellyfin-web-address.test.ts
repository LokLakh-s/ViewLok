// jellyfin-web's addresses on the server's address lead to ViewLok's page of the same thing (lib/jellyfinWebAddress.ts,
// asked 20/10/2026): nginx sends /web/ to /, the "#/…" stays and is read here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { lokviewPageFor } from '@/lib/jellyfinWebAddress';
import { at } from './brandImages';

const id = '0123456789abcdef0123456789abcdef';

test("jellyfin-web's pages as ViewLok's: a title, the search, a library, live TV, settings, administration", () => {
  assert.equal(lokviewPageFor('#/home'), '/');
  assert.equal(lokviewPageFor('#/home.html'), '/');
  assert.equal(lokviewPageFor(`#/details?id=${id}&serverId=abc`), `/item/${id}`);
  assert.equal(lokviewPageFor(`#!/details.html?id=${id}`), `/item/${id}`, 'the older addresses too');
  assert.equal(lokviewPageFor('#/search?query=dune'), '/search?mode=library&q=dune');
  assert.equal(lokviewPageFor('#/search'), '/search?mode=library');
  assert.equal(lokviewPageFor(`#/movies?topParentId=${id}&collectionType=movies`), `/library/${id}`);
  assert.equal(lokviewPageFor(`#/tv?topParentId=${id}`), `/library/${id}`);
  assert.equal(lokviewPageFor(`#/list?parentId=${id}`), `/library/${id}`);
  assert.equal(lokviewPageFor('#/mypreferencesmenu'), '/settings');
  assert.equal(lokviewPageFor('#/dashboard'), '/admin');
  // Its pages ViewLok has under the same name (21/10/2026); the others, the menu.
  assert.equal(lokviewPageFor('#/dashboard/users'), '/admin/users');
  assert.equal(lokviewPageFor('#/dashboard/playback/transcoding'), '/admin/playback');
  assert.equal(lokviewPageFor('#/dashboard/plugins/repositories'), '/admin/plugins/repositories');
  assert.equal(lokviewPageFor('#/dashboard/livetv'), '/admin');
});

test('anything else: the home page; an id that is not one: the home page; no "#/": nothing to do', () => {
  assert.equal(lokviewPageFor('#/video'), '/');
  assert.equal(lokviewPageFor('#/details?id=../../admin'), '/');
  assert.equal(lokviewPageFor('#/movies'), '/');
  assert.equal(lokviewPageFor(''), null);
  assert.equal(lokviewPageFor('#section'), null);
});

/** The files a module loads as it starts, from app/ (types left out), and the packages they name. */
function loaded(start: readonly string[]): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (path: string) => {
    const file = ['.ts', '.tsx', '/index.ts', '/index.tsx', '.json', ''].map((end) => path + end).find((f) => /\.\w+$/.test(f) && existsSync(at(f)));
    assert.ok(file, path);
    if (files.has(file)) return;
    files.add(file);
    if (file.endsWith('.json')) return;
    for (const [, from] of readFileSync(at(file), 'utf8').matchAll(/^(?:import|export)\s(?!type\b)(?:[^;']*?\sfrom\s)?'([^']+)';/gm)) {
      if (from!.startsWith('@/')) visit(`src/${from!.slice(2)}`);
      else if (from!.startsWith('.')) visit(new URL(from!, `file:///${file}`).pathname.slice(1));
      else packages.add(from!);
    }
  };
  start.forEach(visit);
  return { files: [...files], packages: [...packages] };
}

test('the address is translated before expo-router loads: it keeps the one it finds then', () => {
  const line = /^if \(typeof document.*$/m.exec(readFileSync(at('index.js'), 'utf8'))?.[0] ?? '';
  const start = [...line.matchAll(/require\('\.\/([^']+)'\)/g)].map((m) => m[1]!);
  assert.deepEqual(start, ['src/lib/jellyfinWebAddress', 'src/bricks/jellyfinWebPages']);
  const { files, packages } = loaded(start);
  assert.ok(files.includes('src/lib/search/address.ts'), 'their own imports followed');
  assert.deepEqual(packages, [], files.join('\n'));
});
