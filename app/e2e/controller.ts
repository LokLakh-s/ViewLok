// A controller in the page, as the desktop app's TV mode takes one (lib/tvMode.ts, lib/tvNav.ts): its buttons and sticks
// played, and what the focus is on.

import type { Page } from '@playwright/test';

export const SIZES = { deck: { width: 1280, height: 800 }, tv: { width: 1920, height: 1080 } } as const;

/** The desktop app's bridge (desktop/preload.js), as the app gives it in Game Mode. */
export const inGameMode = (page: Page) => page.addInitScript(() => {
  (window as unknown as { lokviewDesktop: unknown }).lokviewDesktop = Object.freeze({
    platform: 'linux', version: '0.85.0', gameMode: true,
    onUpdateReady: () => {}, installUpdate: () => {}, setIcon: () => {},
    checkUpdates: async () => ({ state: 'none', version: '0.85.0', manual: false }),
    openKeyboard: () => { (window as unknown as { keyboardAsked: number }).keyboardAsked = ((window as unknown as { keyboardAsked?: number }).keyboardAsked ?? 0) + 1; },
  });
});

/** A controller in the page: one pad, the standard layout, its buttons set by press(). */
export const withController = (page: Page) => page.addInitScript(() => {
  const pad = {
    id: 'Steam Deck (Banc Steam)', index: 0, connected: true, mapping: 'standard', timestamp: 0,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
  };
  (window as unknown as { benchPad: typeof pad }).benchPad = pad;
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null], configurable: true });
});

const BUTTON = { a: 0, b: 1, x: 2, y: 3, l1: 4, r1: 5, l2: 6, r2: 7, menu: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** Held 70 ms, and until the page has drawn twice: it reads the pad at each frame, which a busy machine spaces out. */
const held = async (page: Page) => {
  await page.waitForTimeout(70);
  await page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
};

/** A button pressed, held a few frames, let go. */
export async function press(page: Page, name: keyof typeof BUTTON, times = 1) {
  for (let i = 0; i < times; i++) {
    const set = (down: boolean) => page.evaluate(([index, on]) => {
      const b = (window as unknown as { benchPad: { buttons: { pressed: boolean; value: number }[] } }).benchPad.buttons[index as number]!;
      b.pressed = on as boolean;
      b.value = on ? 1 : 0;
    }, [BUTTON[name], down] as const);
    await set(true);
    await held(page);
    await set(false);
    await page.waitForTimeout(150);
  }
}

/** A stick leaned (axes 0-1 the left one, 2-3 the right one), held a few frames, let go. */
export async function lean(page: Page, axis: number, value: number) {
  const set = (v: number) => page.evaluate(([i, x]) => {
    (window as unknown as { benchPad: { axes: number[] } }).benchPad.axes[i as number] = x as number;
  }, [axis, v] as const);
  await set(value);
  await held(page);
  await set(0);
  await page.waitForTimeout(300);
}

/** A button by its place in the standard layout (View 8, the sticks' clicks 10 and 11). */
export async function pressIndex(page: Page, index: number) {
  const set = (down: boolean) => page.evaluate(([i, on]) => {
    const b = (window as unknown as { benchPad: { buttons: { pressed: boolean; value: number }[] } }).benchPad.buttons[i as number]!;
    b.pressed = on as boolean;
    b.value = on ? 1 : 0;
  }, [index, down] as const);
  await set(true);
  await held(page);
  await set(false);
  await page.waitForTimeout(150);
}

/** What is chosen: its name, whether in the sidebar, whether ringed, the ring light or dark, inside or around. */
export const chosen = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return null;
  const css = getComputedStyle(el);
  const [r, g, b] = (css.outlineColor.match(/[\d.]+/g) ?? []).map(Number);
  return {
    name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 80),
    inSidebar: Boolean(el.closest('[data-testid="sidebar"]')),
    // 4 px, zoomed with the interface (×1.33 on a Deck's screen).
    ringed: css.outlineStyle === 'solid' && parseFloat(css.outlineWidth) >= 3,
    // The theme's text colour: light on a dark theme, dark on a light one.
    ringLight: (0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)) / 255 > 0.5,
    // Drawn inside when what clips it runs close: never a card of a row, which has room for it.
    inside: el.hasAttribute('data-tv-inside'),
    href: el.getAttribute('href'),
  };
});
