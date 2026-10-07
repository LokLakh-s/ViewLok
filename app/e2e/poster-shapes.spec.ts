// A card in its picture's shape (29/10/2026, the administrator's choice over cutting the middle out of it): in
// Documentaires, a wide picture, as a video's (16:9) on two columns, an audiobook's cover square, a film's
// poster as ever; the title page shows the wide picture whole. Dark and light, a computer and a phone:
// e2e/screenshots/poster-shapes-*.png.

import { expect, type Page, type Route } from '@playwright/test';
import type { BaseItem } from '../src/lib/jellyfin/types';
import { displayPreferencesMock } from './display-preferences-mocks';
import { SERVER_ID } from './fixtures';
import { shot, test } from './harness';
import { JELLYFIN, seedSession } from './mocks';
import { scenePicture } from './pictures';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept' };
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const title = (Id: string, Name: string, ratio: number, year: number): BaseItem => ({
  Id, Name, Type: 'Movie', MediaType: 'Video', IsFolder: false, ServerId: SERVER_ID, ProductionYear: year, PrimaryImageAspectRatio: ratio,
  ImageTags: { Primary: `${Id}-p` }, BackdropImageTags: [], UserData: { PlaybackPositionTicks: 0, Played: false, IsFavorite: false },
  Overview: 'Une vidéo, pas une affiche.',
});
const WIDE = title('doc-wide', 'Pourquoi la vie des abysses change autour des épaves', 1280 / 720, 2026);
const SQUARE = title('doc-square', 'E01 - La Clairière', 1, 2025);
const POSTER = title('doc-poster', 'Microcosmos', 2 / 3, 1996);
const SIZES: Record<string, [number, number]> = { 'doc-wide': [1280, 720], 'doc-square': [600, 600], 'doc-poster': [400, 600] };

/** Documentaires holds the three; their pictures in their own sizes; the wide one's page. */
async function documentaries(page: Page): Promise<void> {
  await page.route(`${JELLYFIN}/Items?**`, async (route: Route, req) => {
    const q = new URL(req.url()).searchParams;
    if (req.method() !== 'GET' || q.get('parentId') !== 'lib-docs' || q.has('searchTerm')) return route.fallback();
    await route.fulfill({ status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ Items: [WIDE, SQUARE, POSTER], TotalRecordCount: 3, StartIndex: 0 }) });
  });
  await page.route(/\/Items\/doc-[a-z]+\/Images\/Primary/, async (route: Route, req) => {
    const id = /\/Items\/(doc-[a-z]+)\//.exec(req.url())![1]!;
    const [w, h] = SIZES[id]!;
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: CORS, body: scenePicture(`${id}:Primary`, w, h, true) });
  });
  await page.route(/\/Items\/doc-wide(\?.*)?$/, (route: Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(WIDE) }));
}

/** The picture of a card, by its title: its box on the page. */
async function pictureBox(page: Page, name: string) {
  const box = await page.getByRole('link', { name: new RegExp(`^${name}`) }).first().locator('img').first().boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

for (const theme of ['dark', 'light'] as const) {
  test(`Documentaires, ${theme}: a wide picture on two columns, a square one, a poster; the wide one's page`, async ({ page, mock }) => {
    await page.setViewportSize(DESKTOP);
    await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
    await documentaries(page);
    await seedSession(page);
    await page.goto('/library/lib-docs');
    await expect(page.getByRole('link', { name: new RegExp(`^${WIDE.Name}`) }).first()).toBeVisible();
    const [wide, square, poster] = [await pictureBox(page, WIDE.Name!), await pictureBox(page, SQUARE.Name!), await pictureBox(page, POSTER.Name!)];
    // Whole, never cut: each in its shape; the wide one as wide as two columns and their gap.
    expect(Math.abs(wide.width / wide.height - 16 / 9)).toBeLessThan(0.03);
    expect(Math.abs(square.width - square.height)).toBeLessThan(2);
    expect(Math.abs(poster.height / poster.width - 1.5)).toBeLessThan(0.03);
    expect(wide.width).toBeGreaterThan(poster.width * 2);
    expect(Math.abs(square.width - poster.width)).toBeLessThan(2);
    await shot(page, `poster-shapes-${theme}`);

    await page.setViewportSize(PHONE);
    await expect(page.getByRole('link', { name: new RegExp(`^${WIDE.Name}`) }).first()).toBeVisible();
    await shot(page, `poster-shapes-${theme}-phone`);

    await page.setViewportSize(DESKTOP);
    await page.goto('/item/doc-wide');
    await expect(page.getByRole('heading', { name: WIDE.Name! })).toBeVisible();
    await shot(page, `poster-shapes-title-${theme}`);
  });
}
