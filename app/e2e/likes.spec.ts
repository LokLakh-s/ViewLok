// « J'aime » on any title of the catalogue (asked 15/10/2026), against the mocked servers (the likes on ViewLok's
// server: e2e/mocks.ts): the heart of a catalogue card (under the mouse on a computer, always on a touch screen, always
// once liked), of a title's page (one on ViewLok liked there), the "J'aime" page's row of the titles not on ViewLok,
// "Pour toi" with the likes' ideas; and "Mon activité" with its pictures (by name from JellyCrowd, by id from
// ViewLok's server). Screenshots e2e/screenshots/likes-*.png (dark and light, computer and phone).

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { displayPreferencesMock } from './display-preferences-mocks';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type MockOptions } from './mocks';

const DESKTOP = { width: 1440, height: 900 };

const card = (page: Page, title: string) => page.getByRole('link', { name: new RegExp(`^${title},`) }).first();
const like = (page: Page, title: string) => page.getByRole('button', { name: `J’aime « ${title} »`, exact: true });
const unlike = (page: Page, title: string) => page.getByRole('button', { name: `Je n’aime plus « ${title} »`, exact: true });

const PHONE = { width: 390, height: 844 };

/** The likes of the "J'aime" page's test: two titles not on ViewLok, one on it. */
const LIKES: MockOptions['likes'] = [
  { TmdbId: fx.arcane.TmdbId, MediaType: 'tv', Title: fx.arcane.Title, PosterPath: '/arcane.jpg', AddedAt: '2026-10-15T19:00:00.000Z' },
  { TmdbId: fx.gladiator.TmdbId, MediaType: 'movie', Title: fx.gladiator.Title, AddedAt: '2026-10-14T19:00:00.000Z' },
  { TmdbId: fx.dune.TmdbId, MediaType: 'movie', Title: fx.dune.Title, ItemId: 'movie-dune' },
];

/** A liked card and one under the mouse, in Découvrir. */
async function heartsInSight(page: Page) {
  await page.goto('/discover');
  await expect(card(page, 'Le Comte de Monte-Cristo')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await card(page, 'Shōgun').hover();
  await expect(like(page, 'Shōgun').first()).toBeVisible();
}

test('a catalogue card: the heart under the mouse, liked in one click and kept in sight; a title\'s page takes it back', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock();
  await seedSession(page);
  await page.goto('/discover');
  const monte = 'Le Comte de Monte-Cristo';
  await expect(card(page, monte)).toBeVisible();
  // Every row in place: nothing moves under the mouse any more.
  await page.waitForLoadState('networkidle');
  await expect(like(page, monte)).toHaveCount(0);
  await card(page, monte).hover();
  await expect(like(page, monte).first()).toBeVisible();
  await like(page, monte).first().click();
  await expect.poll(() => rec.likes.calls).toEqual(['add movie:1084736']);
  // Liked: in sight without the mouse, on every card of the title.
  await page.mouse.move(5, 5);
  await expect(unlike(page, monte).first()).toBeVisible();
  await expect(unlike(page, monte).first()).toHaveAttribute('aria-pressed', 'true');
  await card(page, 'Shōgun').hover();
  await expect(like(page, 'Shōgun').first()).toBeVisible();
  await shot(page, 'likes-card-dark');

  await page.goto('/discover/movie/1084736');
  const heart = page.getByRole('button', { name: `Je n’aime plus « ${monte} »` });
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await heart.click();
  await expect.poll(() => rec.likes.calls).toEqual(['add movie:1084736', 'remove movie:1084736']);
  await expect(page.getByRole('button', { name: `J’aime « ${monte} »` })).toHaveAttribute('aria-pressed', 'false');
});

test(`a title on ${brand.name}, liked from the catalogue: liked there (its item); the keyboard reaches the heart`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ likedOnServer: { 'movie:693134': 'movie-dune' } });
  await seedSession(page);
  await page.goto('/discover/movie/693134');
  await page.getByRole('button', { name: 'J’aime « Dune : Deuxième partie »' }).click();
  await expect.poll(() => rec.likes.entries).toEqual([expect.objectContaining({ TmdbId: 693134, ItemId: 'movie-dune' })]);
  // A card, by the keyboard: the link, the bookmark, then the heart.
  await page.goto('/discover');
  await card(page, 'Anatomie d’une chute').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(like(page, 'Anatomie d’une chute').first()).toBeFocused();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });
  test('every card shows its heart (no mouse to bring it)', async ({ page, mock }) => {
    await mock();
    await seedSession(page);
    await page.goto('/discover');
    await expect(card(page, 'Le Comte de Monte-Cristo')).toBeVisible();
    await expect(like(page, 'Le Comte de Monte-Cristo').first()).toBeVisible();
    await shot(page, 'likes-card-phone-dark');
  });
});

test(`"J'aime": the titles not on ${brand.name} yet, a row of their own (requested from there, taken back there)`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const rec = await mock({ likes: LIKES });
  await seedSession(page);
  await page.goto('/liked');
  const row = page.getByRole('region', { name: `Pas encore sur ${brand.name}` });
  await expect(row.getByRole('link')).toHaveCount(2);
  await expect(card(page, 'Arcane')).toBeVisible();
  await expect(row.getByRole('link', { name: /^Dune : Deuxième partie/ })).toHaveCount(0);
  await shot(page, 'likes-liked-dark');
  await page.setViewportSize(PHONE);
  await shot(page, 'likes-liked-phone-dark');
  await page.setViewportSize(DESKTOP);
  await unlike(page, 'Gladiator').first().click();
  await expect(row.getByRole('link')).toHaveCount(1);
  expect(rec.likes.calls).toEqual(['remove movie:98']);
});

test('"Mon activité": each line with its poster - by name from JellyCrowd, an episode its series\'', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/activity');
  const top = page.getByRole('list', { name: 'Mes films les plus vus' });
  await expect(top.locator('img').first()).toHaveAttribute('src', /\/Items\/movie-dune\/Images\/Primary/);
  const recent = page.getByRole('list', { name: 'Activité récente' });
  await expect(recent.locator('img').first()).toHaveAttribute('src', /\/Items\/series-severance\/Images\/Primary/);
  await page.getByRole('radio', { name: 'Historique' }).click();
  const list = page.getByRole('list', { name: 'Ton historique' });
  await expect(list.locator('img')).toHaveCount(3);
  const sources = await list.locator('img').evaluateAll((els) => els.map((e) => (e.getAttribute('src') ?? '').replace(/\?.*$/, '')));
  expect(sources.map((s) => s.replace(/^.*\/Items\//, ''))).toEqual(['series-severance/Images/Primary', 'movie-dune/Images/Primary', 'movie-madmax/Images/Primary']);
  await shot(page, 'likes-history-dark');
  await page.setViewportSize(PHONE);
  await shot(page, 'likes-history-phone-dark');
});

test('the same in the light theme: cards, "J\'aime", "Mon activité" (computer and phone)', async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  await mock({ likes: [{ TmdbId: fx.monteCristo.TmdbId, MediaType: 'movie', Title: fx.monteCristo.Title }, ...LIKES!], displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
  await seedSession(page);
  await heartsInSight(page);
  await expect(unlike(page, 'Le Comte de Monte-Cristo').first()).toBeVisible();
  await shot(page, 'likes-card-light');
  await page.goto('/liked');
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name}` }).getByRole('link')).toHaveCount(3);
  await shot(page, 'likes-liked-light');
  await page.goto('/activity');
  await page.getByRole('radio', { name: 'Historique' }).click();
  await expect(page.getByRole('list', { name: 'Ton historique' }).locator('img')).toHaveCount(3);
  await shot(page, 'likes-history-light');
  await page.setViewportSize(PHONE);
  await shot(page, 'likes-history-phone-light');
  await page.goto('/liked');
  await expect(page.getByRole('region', { name: `Pas encore sur ${brand.name}` }).getByRole('link')).toHaveCount(3);
  await shot(page, 'likes-liked-phone-light');
});

test.describe('on a touch screen, light', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });
  test('every card shows its heart', async ({ page, mock }) => {
    await mock({ displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) });
    await seedSession(page);
    await page.goto('/discover');
    await expect(like(page, 'Le Comte de Monte-Cristo').first()).toBeVisible();
    await shot(page, 'likes-card-phone-light');
  });
});

test(`"Mon activité" with ${brand.name}'s server: the pictures by the ids it gives`, async ({ page, mock }) => {
  await page.setViewportSize(DESKTOP);
  const jc = jellycrowdMock();
  jc.member.history = {
    Hidden: false,
    Entries: mx.history().Entries.map((e, i) => ({ ...e, ItemId: `item-${i}`, SeriesId: e.SeriesName ? 'series-x' : null })),
  };
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/activity');
  await page.getByRole('radio', { name: 'Historique' }).click();
  const list = page.getByRole('list', { name: 'Ton historique' });
  await expect(list.locator('img')).toHaveCount(3);
  const sources = await list.locator('img').evaluateAll((els) => els.map((e) => (e.getAttribute('src') ?? '').replace(/^.*\/Items\//, '').replace(/\?.*$/, '')));
  expect(sources).toEqual(['series-x/Images/Primary', 'item-1/Images/Primary', 'item-2/Images/Primary']);
});
