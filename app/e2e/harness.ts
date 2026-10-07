// What every smoke test shares: `mock(options)` installs the mocks (e2e/mocks.ts). At the
// end, no call may have gone unanswered, and the page may not have thrown nor logged an
// error. Screenshots go to e2e/screenshots/.

import { expect, test as base, type Page } from '@playwright/test';
import { installMocks, type MockOptions, type Recorded } from './mocks';

export const test = base.extend<{ mock(options?: MockOptions): Promise<Recorded> }>({
  mock: async ({ page }, use) => {
    const recordings: Recorded[] = [];
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    // (The browser's own "Failed to load resource" lines are the refusals a test asks for.)
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`console: ${m.text()}`); });
    await use(async (options) => {
      const rec = await installMocks(page, options);
      recordings.push(rec);
      return rec;
    });
    for (const rec of recordings) expect(rec.unexpected, 'unexpected network calls').toEqual([]);
    expect(errors, 'errors in the page').toEqual([]);
  },
});

/**
 * The calls of ViewLok's server whose path (`/JellyCrowd/…`) matches. Left out: the library's sagas of films and the
 * member's language, asked with the catalogue hidden from them too.
 */
export const catalogueCalls = (rec: Recorded, path: RegExp) =>
  rec.crowd.map((c) => `${c.method} ${c.url.pathname}`).filter((c) => path.test(c.split(' ')[1]!) && !/\/(Catalog\/Sagas|Notifications\/Mine\/Language)$/.test(c));

export const shot = (page: Page, name: string) => page.screenshot({ path: `e2e/screenshots/${name}.png` });

/** A colour as the browser's computed styles write it. */
export const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
