// How the screens use the window, measured at every size ViewLok may meet (asked 02/10/2026: "toute la largeur,
// tous les redimensionnements et ratios, jusqu'à la 8K"): a phone, a tablet in portrait, laptops, 1080p, 1440p, an
// ultra-wide, 4K and 8K at 100 % (CSS pixels). For each screen: whether anything overflows sideways, and how far
// right the content reaches within the main area. Runs only with LAYOUT_MEASURE=1 (scripts/e2e.sh); writes
// e2e/screenshots/layout/measure.json and one picture per screen and size.

import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { test } from './harness';
import { seedSession } from './mocks';

export const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet-portrait', width: 834, height: 1194 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'hd', width: 1920, height: 1080 },
  { name: 'qhd', width: 2560, height: 1440 },
  { name: 'ultrawide', width: 3440, height: 1440 },
  { name: '4k', width: 3840, height: 2160 },
  { name: '8k', width: 7680, height: 4320 },
] as const;

const SCREENS = [
  { name: 'home', path: '/' },
  { name: 'library', path: '/library/lib-films' },
  { name: 'search', path: '/search' },
  { name: 'discover', path: '/discover' },
  { name: 'item', path: '/item/movie-dune' },
  { name: 'catalog-title', path: '/discover/movie/1084736' },
  { name: 'my-media', path: '/my-media' },
  { name: 'watchlist', path: '/watchlist' },
  { name: 'calendar', path: '/calendar' },
  { name: 'activity', path: '/activity' },
  { name: 'notifications', path: '/settings/notifications' },
  { name: 'guide', path: '/guide' },
  { name: 'admin-requests', path: '/admin/requests', admin: true },
  { name: 'admin-moderation', path: '/admin/moderation', admin: true },
  { name: 'admin-polls', path: '/admin/polls', admin: true },
  { name: 'admin-stats', path: '/admin/stats', admin: true },
  { name: 'admin-media', path: '/admin/media', admin: true },
  { name: 'admin-users', path: '/admin/users', admin: true },
  { name: 'admin-logs', path: '/admin/logs', admin: true },
  { name: 'admin-settings', path: '/admin/settings/general', admin: true },
];

/** In the main area: the right edge of the rightmost visible content, the main area's box, any sideways overflow. */
const measure = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('[role=main]') ?? document.body;
  const box = main.getBoundingClientRect();
  let right = 0;
  let bottom = 0;
  for (const el of Array.from(main.querySelectorAll('*'))) {
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > window.innerHeight) continue;
    const style = getComputedStyle(el as HTMLElement);
    if (style.visibility === 'hidden' || style.opacity === '0') continue;
    const leaf = el.children.length === 0 || el.tagName === 'IMG';
    if (!leaf) continue;
    right = Math.max(right, Math.min(r.right, box.right));
    bottom = Math.max(bottom, r.bottom);
  }
  const body = document.scrollingElement!;
  const font = parseFloat(getComputedStyle(main.querySelector('[dir=auto]') ?? main).fontSize);
  return {
    mainLeft: Math.round(box.left), mainWidth: Math.round(box.width),
    usedWidth: Math.round(right - box.left), usedShare: Math.round(((right - box.left) / box.width) * 100),
    overflowX: body.scrollWidth > body.clientWidth + 1, bodyFont: font,
  };
});

for (const admin of [false, true]) {
  test(`the screens at every size${admin ? ' (administrator)' : ''}`, async ({ page, mock }) => {
    test.skip(!process.env.LAYOUT_MEASURE, 'LAYOUT_MEASURE not given');
    test.setTimeout(20 * 60_000);
    mkdirSync('e2e/screenshots/layout', { recursive: true });
    const results: Record<string, Record<string, unknown>> = {};
    await mock({ admin });
    await seedSession(page, { isAdmin: admin });
    for (const screen of SCREENS.filter((s) => !!s.admin === admin)) {
      results[screen.name] = {};
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto(screen.path);
        await expect(page.locator('[role=main]')).toBeVisible();
        await page.waitForTimeout(1200);
        results[screen.name]![size.name] = await measure(page);
        await page.screenshot({ path: `e2e/screenshots/layout/${screen.name}-${size.name}.png` });
      }
    }
    writeFileSync(`e2e/screenshots/layout/measure${admin ? '-admin' : ''}.json`, JSON.stringify(results, null, 1));
  });
}
