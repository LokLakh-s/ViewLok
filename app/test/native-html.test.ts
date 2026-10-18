// The Android app draws React Native's components only: an HTML element (<div>, <span>…) there throws « View config
// getter callback for component `div` must be a function » and breaks the whole screen. That was a member's crash of
// 10/11/2026: the filters' slider (RangeSlider.tsx) drawn with <div> on every platform. A web-only file is fine when
// the Android app never reaches it: it has a `.native.tsx` sibling there, or is named `.web.tsx`. This test follows the
// imports from every screen of src/app as Metro does for Android, and fails on an HTML element in any file it reaches.
// The same walk checks the lists that scroll inside a page: on Android a ScrollView held to a height (maxHeight) moves
// under the finger only with nestedScrollEnabled - else the page takes the gesture and the list never moves (a member's
// audio languages, 15/11/2026) - and a View never scrolls there, whatever its style says (`overflow: 'scroll'`).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const SRC = join(__dirname, '..', 'src');

/** Lower-case JSX tags React Native has no component for. */
const HTML = /<(div|span|p|a|button|input|select|option|textarea|label|section|article|header|footer|nav|main|aside|ul|ol|li|img|video|audio|canvas|iframe|form|details|summary|h[1-6]|table|thead|tbody|tr|td|th|strong|em|code|pre|br|hr)(?=[\s>/])/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/** A module as Metro finds it for Android: its `.native` file first, never a `.web` one. */
function resolveNative(base: string): string | null {
  for (const end of ['.native.tsx', '.native.ts', '.tsx', '.ts', '/index.native.tsx', '/index.native.ts', '/index.tsx', '/index.ts']) {
    if (existsSync(base + end) && statSync(base + end).isFile()) return base + end;
  }
  return /\.tsx?$/.test(base) && !/\.web\.tsx?$/.test(base) && existsSync(base) && statSync(base).isFile() ? base : null;
}

/** The code without its comments (a comment may say « a real <a href> on the web »). */
const code = (path: string) => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** The modules a file loads at run time: its imports (not `import type`), re-exports and require()s of this app. */
function imports(path: string): string[] {
  const src = code(path);
  const specs = [
    ...[...src.matchAll(/^\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]!),
    ...[...src.matchAll(/(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!),
  ];
  return specs.flatMap((s) => {
    const base = s.startsWith('@/') ? join(SRC, s.slice(2)) : s.startsWith('.') ? join(dirname(path), s) : null;
    const found = base ? resolveNative(base) : null;
    return found ? [found] : [];
  });
}

/** The files the Android app reaches from its screens (src/app), as Metro follows their imports. */
function reached(): Set<string> {
  const screens = files(join(SRC, 'app'))
    .filter((p) => !/\.web\.tsx?$/.test(p) && !/\/\+html\.tsx$/.test(p))
    .map((p) => resolveNative(p.replace(/(\.native)?\.tsx?$/, '')) ?? p);
  const seen = new Set<string>();
  const queue = [...new Set(screens)];
  while (queue.length) {
    const p = queue.pop()!;
    if (seen.has(p)) continue;
    seen.add(p);
    queue.push(...imports(p));
  }
  return seen;
}

/** The opening tags of a component in some code: from `<Name` to the `>` that closes it (not an arrow's, not inside
 *  braces). */
function openingTags(src: string, name: string): string[] {
  const tags: string[] = [];
  for (const m of src.matchAll(new RegExp(`<${name}(?=[\\s>/])`, 'g'))) {
    let depth = 0;
    let i = m.index! + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0 && src[i - 1] !== '=') break;
    }
    tags.push(src.slice(m.index!, i + 1));
  }
  return tags;
}

test('no HTML element in a file the Android app reaches from its screens', () => {
  const seen = reached();
  // JSX is in .tsx files only (a .ts one may build HTML text, as the announcement's).
  const offenders = [...seen].filter((p) => p.endsWith('.tsx') && HTML.test(code(p))).map((p) => relative(SRC, p));
  assert.deepEqual(offenders, [], 'give these files a .native.tsx drawn with React Native\'s components');
  assert.ok(seen.size > 200, `the walk reached the app (${seen.size} files)`);
  assert.ok(seen.has(join(SRC, 'ui/jellycrowd/filters/RangeSlider.native.tsx')), 'the filters\' slider, its Android file');
  assert.ok(!seen.has(join(SRC, 'ui/player/NextEpisodeCard.tsx')), 'the web player\'s parts are out of reach');
});

test('a list scrolling inside a page scrolls on Android too', () => {
  const seen = [...reached()].filter((p) => p.endsWith('.tsx'));
  const held = seen.flatMap((p) => openingTags(code(p), 'ScrollView')
    .filter((tag) => /\bmaxHeight\b/.test(tag) && !/\bhorizontal\b/.test(tag) && !/\bnestedScrollEnabled\b/.test(tag))
    .map((tag) => `${relative(SRC, p)}: ${tag.split('\n')[0]!.trim().slice(0, 100)}`));
  assert.deepEqual(held, [], 'a ScrollView held to a height inside a page: give it nestedScrollEnabled');
  const styled = seen.filter((p) => /\boverflow(Y)?\s*:\s*['"](scroll|auto)['"]/.test(code(p))).map((p) => relative(SRC, p));
  assert.deepEqual(styled, [], 'a View does not scroll on Android: a ScrollView (with nestedScrollEnabled inside a page)');
  // The rule sees the lists it is for.
  const tags = (file: string) => openingTags(code(join(SRC, file)), 'ScrollView').join('\n');
  assert.match(tags('ui/admin/controls.tsx'), /maxHeight[\s\S]*nestedScrollEnabled/, 'the drop-down list');
  assert.match(tags('ui/item/SubtitleSearch.tsx'), /maxHeight[\s\S]*nestedScrollEnabled/, 'the subtitles found');
});
