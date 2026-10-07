// How the guide's pictures are taken (guide-shots.spec.ts, and the bricks' own in private/): a part of a page cropped in a
// theme, with the place of each numbered mark.

import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import { displayPreferencesMock } from './display-preferences-mocks';
import * as fx from './jellycrowd-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { feedbackWritten } from './installed';
import { kidsMock } from './kids-mocks';
import { seedSession, type MockOptions } from './mocks';

const OUT = 'e2e/screenshots/guide';
export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };
export type Theme = 'dark' | 'light';
export type Box = { x: number; y: number; width: number; height: number };
/** A mark: one thing, or several framed together. */
export type Mark = Locator | Locator[];

const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
};

async function boxOf(target: Mark): Promise<Box> {
  const list = Array.isArray(target) ? target : [target];
  const boxes: Box[] = [];
  for (const l of list) {
    await expect(l).toBeVisible();
    const b = await l.boundingBox();
    if (!b) throw new Error(`no box for ${l}`);
    boxes.push(b);
  }
  return union(boxes);
}

/** Every picture of the page loaded, nothing moving any more. */
async function settled(page: Page) {
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete))).toBe(true);
  await page.waitForTimeout(400);
}

/**
 * One picture: `area` (a part of the page, or a box in its points) with `pad` points around it, kept inside the
 * window; each mark's frame as fractions of the picture. `brick`: the brick whose chapter it is for (its folder of
 * src/private/), none for the core's.
 */
export async function capture(page: Page, theme: Theme, id: string, area: Mark | Box, marks: Mark[] = [], o: { pad?: number; mouse?: [number, number] | null; brick?: string } = {}) {
  const view = page.viewportSize()!;
  if (o.mouse !== null) await page.mouse.move(...(o.mouse ?? [view.width - 2, 2]));
  if (!('x' in area && typeof area.x === 'number')) await (Array.isArray(area) ? area[0]! : area as Locator).scrollIntoViewIfNeeded();
  await settled(page);
  const raw = 'x' in area && typeof area.x === 'number' ? area as Box : await boxOf(area as Mark);
  const pad = o.pad ?? 12;
  const x = Math.max(0, Math.floor(raw.x - pad));
  const y = Math.max(0, Math.floor(raw.y - pad));
  const clip = { x, y, width: Math.min(view.width, Math.ceil(raw.x + raw.width + pad)) - x, height: Math.min(view.height, Math.ceil(raw.y + raw.height + pad)) - y };
  if (raw.y + raw.height > view.height + 1) throw new Error(`${id}: taller than the window (${Math.round(raw.y + raw.height)} > ${view.height})`);
  const frames: number[][] = [];
  for (const m of marks) {
    const b = await boxOf(m);
    const f = [(b.x - clip.x) / clip.width, (b.y - clip.y) / clip.height, b.width / clip.width, b.height / clip.height];
    if (f[0]! < -0.01 || f[1]! < -0.01 || f[0]! + f[2]! > 1.01 || f[1]! + f[3]! > 1.01) throw new Error(`${id}: mark ${frames.length + 1} outside the picture`);
    frames.push(f.map((v) => Math.round(v * 1000) / 1000));
  }
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/${id}-${theme}.png`, clip, animations: 'disabled', caret: 'hide' });
  writeFileSync(`${OUT}/${id}-${theme}.json`, JSON.stringify({ id, brick: o.brick ?? null, theme, width: clip.width, height: clip.height, marks: frames }));
}

/** The whole window. */
export const screen = (page: Page): Box => ({ x: 0, y: 0, ...page.viewportSize()! });

/** Opens a page once the account's theme is read: it draws the screens again (lib/theme.tsx). */
export async function open(page: Page, href: string) {
  await page.goto(href);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

export const nav = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });
export const main = (page: Page) => page.getByRole('main');
/** The part of the main column from its top down to `bottom` points at most, or to the end of what it shows. */
export async function top(page: Page, bottom: number): Promise<Box> {
  await expect(main(page)).toBeVisible();
  const m = (await main(page).boundingBox())!;
  const end = await main(page).evaluate((el, limit) => {
    const from = el.getBoundingClientRect().top;
    let last = from;
    // What shows: the innermost elements (a container may be as tall as the page).
    for (const child of el.querySelectorAll('*')) {
      if (child.children.length || getComputedStyle(child).visibility === 'hidden') continue;
      const r = child.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top < from + limit) last = Math.max(last, Math.min(r.bottom, from + limit));
    }
    return last - from;
  }, bottom);
  return { x: m.x, y: m.y, width: m.width, height: Math.min(bottom, Math.ceil(end) + 24, m.height) };
}

/** The mocks as members have them in production: the guide offered, in this theme. */
export const member = (theme: Theme, o: MockOptions = {}, jc: Parameters<typeof jellycrowdMock>[0] = {}): MockOptions => ({
  // Not a parent (most members): no child's profile in the menus.
  kids: kidsMock({ children: [], mine: [] }), ...(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {}), ...o,
  // « Donner mon avis » written in the app where a brick does it: its menu entry in the pictures.
  jellycrowd: jellycrowdMock({ language: fx.languageSettings({ GuideEnabled: true }), ...(feedbackWritten ? { visibility: fx.visibilitySettings({ Feedback: true }) } : {}), ...jc }),
});

/** Before each picture: the member signed in, on a computer. */
export async function ready(page: Page) {
  // The home's band offering the guide is not in its pictures (lib/guide.ts).
  await page.addInitScript(() => localStorage.setItem('lokview.guide.seen', '1'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(DESKTOP);
  await seedSession(page);
}
