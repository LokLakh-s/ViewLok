// The desktop app's own update (asked 10/10/2026: a banner, as a music app's, for what needs a restart): the app
// downloads its next version by itself (desktop/updates.js) and tells the page through its bridge; the page offers it
// in a banner (ui/nav/DesktopUpdateBanner.tsx), whose click installs it and starts the app again. The Mac app cannot
// update itself (not signed by Apple): there, the click opens its download. An app older than 0.18.0 has no such
// bridge and still asks in a window of its own.
//
// Windows' 0.88.0 cannot update itself either (16/12/2026): its update screen answers neither of its buttons there. Its
// own search finds nothing any more (desktop/updates.js), so the site looks for it in the apps published (lib/appsSource.ts)
// and offers the installer, opened in the browser; installed over it, the next ones update by themselves again.

import { useSyncExternalStore } from 'react';
import type { AppFile } from '@/bricks/types';
import { desktopApp, mustReinstall } from './apps';
import { appsSource } from './appsSource';
import { newer } from './versions';

/** What the app says when asked to look now (desktop/updates.js, from 0.40.0). */
export type DesktopCheck = { state: 'none' | 'downloading' | 'ready' | 'unavailable'; version: string; manual: boolean };

interface Bridge {
  onUpdateReady?(cb: (info: { version: string; manual: boolean }) => void): void;
  installUpdate?(): void;
  checkUpdates?(): Promise<DesktopCheck | null>;
}

/** The first desktop app that answers « Rechercher les mises à jour » (Réglages › Appli PC et téléphone). */
export const DESKTOP_CHECK_FROM = '0.40.0';

const bridge = (): Bridge | undefined => (typeof window !== 'undefined' ? (window as { lokviewDesktop?: Bridge }).lokviewDesktop : undefined);

let ready: { version: string; manual: boolean } | null = null;
const listeners = new Set<() => void>();
let listening = false;

/** The Windows installer published, as last read for the app that cannot update itself. */
let installer: AppFile | null = null;

/** What the Windows app that cannot update itself is told: the version published, to download. Throws when unread. */
async function lookPublished(): Promise<DesktopCheck> {
  const mine = desktopApp()!.version;
  const published = (await appsSource().published()).windows;
  if (!published?.version) throw new Error('no Windows installer published');
  installer = published;
  return newer(published.version, mine) ? { state: 'ready', version: published.version, manual: true } : { state: 'none', version: mine, manual: true };
}

/** Looked for at the start, then every hour, as the app does for itself. */
const EVERY_MS = 3600_000;

function listen(): void {
  if (listening) return;
  listening = true;
  if (mustReinstall()) {
    const look = () => void lookPublished().then((found) => {
      if (found.state !== 'ready' || found.version === ready?.version) return;
      ready = { version: found.version, manual: true };
      listeners.forEach((l) => l());
    }, () => undefined); // unread: the next round
    look();
    setInterval(look, EVERY_MS);
    return;
  }
  bridge()?.onUpdateReady?.((info) => {
    if (!/^\d+\.\d+\.\d+$/.test(info.version)) return;
    ready = { version: info.version, manual: info.manual };
    listeners.forEach((l) => l());
  });
}

// From the start (the bundle's first run): the app tells it once the page is loaded.
listen();

/** The version downloaded and ready (or, on a Mac and for Windows' 0.88.0, published), or null. */
export function useDesktopUpdate(): { version: string; manual: boolean } | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => ready,
    () => null,
  );
}

/** Installs it and starts the app again (a Mac, Windows' 0.88.0: opens its download). */
export function installDesktopUpdate(): void {
  if (mustReinstall()) {
    // A new window, which the app hands to the system's browser.
    if (installer) window.open(new URL(installer.url, window.location.origin).href, '_blank');
    return;
  }
  bridge()?.installUpdate?.();
}

/**
 * Asked now (Réglages › Mises à jour, 18/10/2026, as a music app's): the app looks, downloads what it finds and offers it in
 * its banner once ready; a Mac only says what is published. undefined: an app too old to be asked (or no app).
 */
export async function checkDesktopUpdate(): Promise<DesktopCheck | null | undefined> {
  const check = mustReinstall() ? lookPublished : bridge()?.checkUpdates;
  if (!check) return undefined;
  try {
    return await check();
  } catch {
    return null;
  }
}
