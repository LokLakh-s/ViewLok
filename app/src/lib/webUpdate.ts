// The site's own updates (asked 10/10/2026: "la MàJ peut se faire silencieusement" when it needs no restart; as
// a music app's lib/webUpdate.ts). The version the site serves (/version.txt, written by scripts/deploy-web.sh) is looked
// for at start, every five minutes and when the tab comes back; a newer one than this page's is taken without asking:
// the page reloads by itself at a quiet moment, then says "ViewLok est à jour" for a few seconds (app/(app)/_layout).
// The desktop app shows the site: it is updated the same way; only the app itself needs a restart, offered in a
// banner (lib/desktopUpdate.ts).
//
// Quiet: no video playing (the player's page), nothing being typed, no unsaved change nor dialog open (holdUpdates),
// and no one using the page for a minute - or the tab hidden.

import { Platform } from 'react-native';
import { APP_VERSION } from './config';
import { newer } from './versions';

const EVERY_MS = 5 * 60_000;
/** A page behind tries to reload that often, until it is quiet. */
const TRY_MS = 5_000;
/** No key, click or scroll for so long: no one is using the page. */
const IDLE_MS = 60_000;
/** Set just before the reload, read by the page that comes: "ViewLok est à jour". */
const MARK = 'lokview.webUpdatedAt';
const MARK_WITHIN_MS = 2 * 60_000;
/** The last automatic reload: a page still behind after it waits this long (no loop, a cache in the way). */
const TRIED = 'lokview.webUpdateTriedAt';
const RETRY_AFTER_MS = 30 * 60_000;

export { newer } from './versions';

/** The version the site serves now, or null (offline, the native app). */
export async function siteVersion(): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch('/version.txt', { cache: 'no-store' });
    const text = res.ok ? (await res.text()).trim() : '';
    return /^\d+\.\d+\.\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** What holds the update back now: a form with unsaved changes, a dialog open (each its own key). */
const holds = new Set<string>();
export function holdUpdates(key: string, on: boolean): void {
  if (on) holds.add(key); else holds.delete(key);
}

let lastInput = Date.now();

function typing(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function quiet(now = Date.now()): boolean {
  if (holds.size || location.pathname.startsWith('/player') || typing()) return false;
  return document.visibilityState === 'hidden' || now - lastInput >= IDLE_MS;
}

/** Reloads into the version online now ("Recharger" of Réglages › Mises à jour too): "ViewLok est à jour" follows. */
export function reloadIntoUpdate(): void {
  try {
    sessionStorage.setItem(MARK, String(Date.now()));
    sessionStorage.setItem(TRIED, String(Date.now()));
  } catch { /* no notice, the update still */ }
  location.reload();
}

function triedLately(): boolean {
  try { return Date.now() - Number(sessionStorage.getItem(TRIED)) < RETRY_AFTER_MS; } catch { return false; }
}

/** This page came from an automatic update (read once). */
export function takeUpdatedMark(): boolean {
  try {
    const at = Number(sessionStorage.getItem(MARK));
    sessionStorage.removeItem(MARK);
    return at > 0 && Date.now() - at < MARK_WITHIN_MS;
  } catch {
    return false;
  }
}

/** The last reload for code gone missing (reloadForNewCode): not twice within this time (no loop). */
const CODE_RELOAD = 'lokview.codeReloadAt';
const CODE_RELOAD_WITHIN_MS = 5 * 60_000;

/**
 * A part of the app loaded on demand (the player's hls.js) failed to load because the site has a newer version since
 * this page was opened (10/10/2026: a film would not start in a tab opened before two releases): the page reloads into
 * that version, at the same address. True if it does; false for another error, or once already lately.
 */
export function reloadForNewCode(error: unknown): boolean {
  if (Platform.OS !== 'web' || typeof location === 'undefined') return false;
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (!/AsyncRequireError|Loading module .* failed|ChunkLoadError|dynamically imported module/i.test(message)) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(CODE_RELOAD)) < CODE_RELOAD_WITHIN_MS) return false;
    sessionStorage.setItem(CODE_RELOAD, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

let started = false;

/** Web only, once: looks for the site's new versions and takes them at a quiet moment. */
export function startWebUpdates(): void {
  if (started || Platform.OS !== 'web' || typeof document === 'undefined') return;
  started = true;
  for (const e of ['keydown', 'pointerdown', 'wheel', 'touchstart']) {
    window.addEventListener(e, () => { lastInput = Date.now(); }, { capture: true, passive: true });
  }
  let trying: ReturnType<typeof setInterval> | null = null;
  const check = async () => {
    if (trying || triedLately()) return;
    const live = await siteVersion();
    if (!live || !newer(live, APP_VERSION)) return;
    // Quiet twice in a row: not a passing instant.
    let calm = 0;
    trying = setInterval(() => { calm = quiet() ? calm + 1 : 0; if (calm >= 2) reloadIntoUpdate(); }, TRY_MS);
  };
  setInterval(() => void check(), EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  void check();
}
