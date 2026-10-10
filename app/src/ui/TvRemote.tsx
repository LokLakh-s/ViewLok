// The TV mode's remote (lib/tvMode.ts: the desktop app in Steam's Game Mode, a Steam Deck or a Steam Machine on the
// TV; palier 2 of the member's ticket, 01/12/2026). On the page: the arrows move what is chosen to the nearest element
// that way (lib/tvNav.ts, Android's rule on a TV), ringed as the Android app on a TV rings it (the theme's text colour,
// lined with its background); Escape closes what is open, else goes back; a new page starts on its content. The
// controller (lib/gamepad.ts) presses these keys on what is chosen, and its other buttons act; which button does what
// is the member's (Réglages › Manette, lib/padSettings.ts), by default (the administrator's choice, 01/12/2026; the
// right stick and its click 08/12/2026):
//   cross, left stick   the arrows
//   A                   Enter on what is chosen (a link or a button is also clicked: a browser clicks only for a key it
//                       saw itself); on a text field, Steam's keyboard (the desktop app's bridge)
//   B                   Escape
//   X                   the « … » menu of what is chosen
//   Y                   the search; in the player, its subtitles (or its sound)
//   Menu (☰)            the home page
//   L1, R1              in the player: the previous, the next episode (Shift+P, Shift+N)
//   L2, R2              in the player: back, forward (J, L)
//   right stick ⬆ ⬇     in the player: the volume (the player's « lokview:pad » event)
//   right stick's click in the player: the sound cut or back (M)
// While Réglages › Manette waits for a button, nothing acts.
// The player turns the arrows, Enter and Escape into its own moves (ui/player/Player.tsx). Nothing outside the TV mode.

import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { createPadReader, currentPads } from '@/lib/gamepad';
import { actionOf, notePadUsed, padBindings, padCapturing, type PadAction } from '@/lib/padSettings';
import { firstIn, nextIn, type Box, type Direction } from '@/lib/tvNav';
import { padStatus } from '@/lib/padStatus';
import { desktopBridge, WEB_TV } from '@/lib/tvMode';

/** What can be chosen on the page. */
const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), textarea, select, [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"], '
  + '[role^="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"]';
/** What is open over the page (a menu, a window): the arrows stay in the last one opened, Escape closes it. */
const OVER = '[aria-modal="true"], [role="dialog"], [role="menu"], [role="listbox"]';
const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const KEY_OF: Partial<Record<PadAction, string>> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
/** Elements a browser clicks for a key it saw itself; the controller's Enter clicks them. */
const CLICKED = 'a[href], button, summary, [role="link"], input[type="checkbox"], input[type="radio"]';

const onPlayer = (path: string) => path.startsWith('/player');

/** An element's box when it shows (not hidden, not disabled, not under something hidden); null otherwise. */
function shownBox(el: Element): Box | null {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  if (el.matches('[disabled], [aria-disabled="true"]') || el.closest('[aria-hidden="true"], [inert]')) return null;
  if (getComputedStyle(el).visibility === 'hidden') return null;
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Where the arrows move: the last thing open over the page, else the page. */
function scope(): ParentNode {
  const open = Array.from(document.querySelectorAll(OVER)).filter((el) => shownBox(el));
  return open[open.length - 1] ?? document.body;
}

function choices(root: ParentNode): { el: HTMLElement; box: Box }[] {
  const out: { el: HTMLElement; box: Box }[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))) {
    const box = shownBox(el);
    if (box) out.push({ el, box });
  }
  return out;
}

/**
 * Whether the ring goes inside what is chosen: when the box that clips it (a row that scrolls, a menu) runs close to
 * its edges, a ring outside would be cut (seen on Banc Steam, 01/12/2026), as the Android app on a TV draws it inside
 * what clips.
 */
function ringInside(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const c = p.getBoundingClientRect();
    return r.top - c.top < 8 || c.bottom - r.bottom < 8 || r.left - c.left < 8 || c.right - r.right < 8;
  }
  return false;
}

function choose(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * The element to start on: the page's content (not the sidebar), in reading order, its small icons left aside (a
 * poster, « Lecture » before the pencil of the home page or a back arrow): an eighth of the largest one at least.
 */
function start(items: { el: HTMLElement; box: Box }[], orSidebar = true): HTMLElement | null {
  const content = items.filter((i) => !i.el.closest('[data-testid="sidebar"]'));
  if (!content.length && !orSidebar) return null;
  const from = content.length ? content : items;
  const area = (b: Box) => (b.right - b.left) * (b.bottom - b.top);
  const largest = Math.max(0, ...from.map((i) => area(i.box)));
  const large = from.filter((i) => area(i.box) >= largest / 8);
  return large[firstIn(large.map((i) => i.box))]?.el ?? null;
}

/** Moves what is chosen that way; whether it moved. */
function move(dir: Direction): boolean {
  const items = choices(scope());
  const active = document.activeElement as HTMLElement | null;
  const at = items.findIndex((i) => i.el === active);
  const target = at === -1 ? start(items) : items[nextIn(items[at]!.box, items.map((i) => i.box), dir)]?.el;
  if (!target) return false;
  choose(target);
  return true;
}

/** A key pressed on what is chosen (the page's own handlers act as for a keyboard); whether one of them took it. */
function pressKey(key: string, code: string, shiftKey = false): boolean {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  const init = { key, code, shiftKey, bubbles: true, cancelable: true };
  const taken = !target.dispatchEvent(new KeyboardEvent('keydown', init));
  target.dispatchEvent(new KeyboardEvent('keyup', init));
  return taken;
}

/** X: the « … » menu of what is chosen: its own, or the one of the card around it. */
function openActions(): void {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return;
  if (el.getAttribute('aria-haspopup') === 'menu') { el.click(); return; }
  const r = el.getBoundingClientRect();
  const area = Math.max(1, r.width * r.height);
  // Up to the card that holds it: never a box much larger (another part of the page's menu).
  for (let p = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
    const pr = p.getBoundingClientRect();
    if (pr.width * pr.height > area * 4) return;
    const more = p.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    if (more && more !== el) { more.click(); return; }
  }
}

/** Calls `fn` with the element `find` gives once it shows (a page still drawing), for a second at most. */
function whenShown(find: () => HTMLElement | null, fn: (el: HTMLElement) => void): void {
  let tries = 0;
  const look = () => {
    const el = find();
    if (el && shownBox(el)) fn(el);
    else if (++tries < 20) setTimeout(look, 50);
  };
  setTimeout(look, 50);
}

/** Whether nothing is chosen (the page just opened, or what was chosen left it: a list drawn again). */
const nothingChosen = () => {
  const active = document.activeElement;
  return !active || active === document.body || !document.body.contains(active);
};
/**
 * How often the page is looked at for that, how long its content is waited for before the sidebar, and until when what
 * was chosen so follows the page as it draws (a Steam Deck on Wi-Fi: Banc Steam, 01/12/2026).
 */
const LOOK_EVERY_MS = 250;
const CONTENT_WAIT_MS = 2000;
const CONTENT_LATE_MS = 30_000;

export function TvRemote() {
  if (!WEB_TV || Platform.OS !== 'web') return null;
  return <Remote />;
}

function Remote() {
  const router = useRouter();
  const pathname = usePathname();
  const where = useRef(pathname);
  where.current = pathname;

  // The ring around what is chosen (ui/webStyles.ts, in the theme's colours).
  useEffect(() => {
    document.documentElement.dataset.tv = '1';
    return () => { delete document.documentElement.dataset.tv; };
  }, []);

  // The ring inside what is chosen when what clips it runs close (ringInside), whoever chose it (the arrows, a menu, the
  // player).
  useEffect(() => {
    const mark = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && typeof el.toggleAttribute === 'function') el.toggleAttribute('data-tv-inside', ringInside(el));
    };
    document.addEventListener('focusin', mark);
    return () => document.removeEventListener('focusin', mark);
  }, []);

  // Nothing chosen (a new page, or what was chosen drawn again): its content chosen, once drawn; the sidebar if the page
  // has none after a while. What was chosen so follows the page as it draws (its first row coming late, after the
  // sidebar or a small button) until the member presses something. Not in the player: there, nothing chosen lets A play
  // or pause.
  const opened = useRef(0);
  /** What was chosen for the member, until they press something. */
  const forThem = useRef<Element | null>(null);
  useEffect(() => { opened.current = performance.now(); }, [pathname]);
  useEffect(() => {
    const pressed = () => { forThem.current = null; };
    window.addEventListener('keydown', pressed, true);
    window.addEventListener('pointerdown', pressed, true);
    const timer = setInterval(() => {
      if (onPlayer(where.current)) return;
      const since = performance.now() - opened.current;
      const follows = forThem.current !== null && document.activeElement === forThem.current && since < CONTENT_LATE_MS;
      if (!follows && !nothingChosen()) return;
      const el = start(choices(scope()), since > CONTENT_WAIT_MS);
      if (!el || el === document.activeElement) return;
      forThem.current = el;
      choose(el);
    }, LOOK_EVERY_MS);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', pressed, true);
      window.removeEventListener('pointerdown', pressed, true);
    };
  }, []);

  // The keyboard's arrows and Escape, and the controller's (pressed as keys, below).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const dir = ARROWS[e.key];
      if (dir) {
        // In a text field, ⬅ ➡ move in its text.
        const field = (e.target as HTMLElement | null)?.closest?.('input, textarea');
        if (field && (dir === 'left' || dir === 'right')) return;
        if (move(dir)) e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        // What is open closes itself.
        if (Array.from(document.querySelectorAll(OVER)).some((el) => shownBox(el))) return;
        if (where.current !== '/' && router.canGoBack()) {
          e.preventDefault();
          router.back();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  // The controller, read at each frame.
  useEffect(() => {
    const read = createPadReader(() => performance.now());
    const act = (p: PadAction) => {
      forThem.current = null;
      const player = onPlayer(where.current);
      const key = KEY_OF[p];
      if (key) { pressKey(key, key); return; }
      switch (p) {
        case 'ok': {
          const el = document.activeElement as HTMLElement | null;
          if (el?.matches('input, textarea')) { desktopBridge()?.openKeyboard?.(); return; }
          pressKey('Enter', 'Enter');
          if (el && el !== document.body && el.matches(CLICKED)) el.click();
          return;
        }
        case 'back': pressKey('Escape', 'Escape'); return;
        case 'more': openActions(); return;
        case 'search':
          if (player) {
            const tracks = (label: string) => document.querySelector<HTMLElement>(`button.lv-ctl[aria-label="${label}"]`);
            (tracks(t('player.subtitles')) ?? tracks(t('player.audio')))?.click();
            return;
          }
          router.navigate('/search');
          whenShown(() => document.querySelector<HTMLElement>('input[type="search"], input[type="text"], input:not([type])'), (input) => {
            choose(input);
            desktopBridge()?.openKeyboard?.();
          });
          return;
        case 'home': router.navigate('/'); return;
        case 'previous': if (player) pressKey('P', 'KeyP', true); return;
        case 'next': if (player) pressKey('N', 'KeyN', true); return;
        case 'rewind': if (player) pressKey('j', 'KeyJ'); return;
        case 'forward': if (player) pressKey('l', 'KeyL'); return;
        case 'mute': if (player) pressKey('m', 'KeyM'); return;
        case 'volumeUp':
        case 'volumeDown':
          if (player) window.dispatchEvent(new CustomEvent('lokview:pad', { detail: { kind: 'volume', steps: p === 'volumeUp' ? 1 : -1 } }));
          return;
      }
    };
    let frame = 0;
    const tick = () => {
      const fired = read(currentPads());
      padStatus.note(read.pads(), read.acting()?.key ?? null);
      // Réglages › Manette waiting for a button: it is its.
      if (fired.length && !padCapturing()) {
        const inHand = read.acting();
        if (inHand) notePadUsed(inHand.pad);
        const bindings = padBindings();
        for (const input of fired) {
          const action = actionOf(input, bindings);
          if (action) act(action);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [router]);

  return null;
}
