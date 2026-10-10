// The apps to install (the page "Applis", asked 05/10/2026) and their updates: each system's newest file as this server
// says it, and the visitor's own system first. Pure, tested (test/apps.test.ts); where they come from: lib/appsSource.ts.

import type { AppFile, AppFiles } from '@/bricks/types';
import { newer } from './versions';

export type DesktopSystem = 'windows' | 'mac' | 'linux';
export type System = DesktopSystem | 'android' | 'ios';

const VERSION = /^\d+\.\d+\.\d+$/;

/** GET /apps ({ Windows: { Version, Url } | null, … }): the files it gives, anything else left out. */
export function parseApps(json: unknown): AppFiles {
  const said = (typeof json === 'object' && json !== null ? json : {}) as Record<string, { Version?: unknown; Url?: unknown } | null | undefined>;
  const out: AppFiles = {};
  for (const [system, name] of [['windows', 'Windows'], ['mac', 'Mac'], ['linux', 'Linux'], ['android', 'Android']] as const) {
    const { Version: version, Url: url } = said[name] ?? {};
    if (typeof version === 'string' && VERSION.test(version) && typeof url === 'string' && url.startsWith('https://')) out[system] = { version, url };
  }
  return out;
}

/** The Android app published, when it is newer than this one. */
export const updateFrom = (published: AppFile | null, mine: string): { version: string; url: string } | null =>
  (published?.version && newer(published.version, mine) ? { version: published.version, url: published.url } : null);

/** The visitor's system, from what the browser says of itself; null when it says nothing known. */
export function systemOf(userAgent: string, maxTouchPoints = 0): System | null {
  const ua = userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android';
  // An iPad says "Macintosh" since iPadOS 13: a Mac with a touch screen is one.
  if (/iphone|ipad|ipod/.test(ua) || (/macintosh/.test(ua) && maxTouchPoints > 1)) return 'ios';
  if (/windows/.test(ua)) return 'windows';
  if (/macintosh|mac os x/.test(ua)) return 'mac';
  if (/linux|x11|cros/.test(ua)) return 'linux';
  return null;
}

/** The desktop systems in the order shown: the visitor's first, then Windows, macOS, Linux. */
export function desktopOrder(mine: System | null): DesktopSystem[] {
  const all: DesktopSystem[] = ['windows', 'mac', 'linux'];
  return mine && (all as System[]).includes(mine) ? [mine as DesktopSystem, ...all.filter((s) => s !== mine)] : all;
}

/** The desktop app the page runs in, when it does (desktop/preload.js): its system and version. */
export function desktopApp(): { platform: string; version: string } | null {
  const bridge = (globalThis as { lokviewDesktop?: { platform?: unknown; version?: unknown } }).lokviewDesktop;
  return bridge && typeof bridge.platform === 'string' ? { platform: bridge.platform, version: typeof bridge.version === 'string' ? bridge.version : '' } : null;
}

/** Whether this is the Windows app that cannot install its updates: 0.88.0 (lib/desktopUpdate.ts). */
export function mustReinstall(app = desktopApp()): boolean {
  return app?.platform === 'win32' && app.version === '0.88.0';
}
