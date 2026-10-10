// "Rechercher les mises à jour" (Réglages › Appli PC et téléphone, asked 18/10/2026: "je ne vois pas de mécanisme de
// mise à jour dans ViewLok, pour forcer la recherche"; as a music app's): the updates arrive by themselves (the site
// reloads at a quiet moment, lib/webUpdate.ts; the desktop app downloads its own, lib/desktopUpdate.ts; the Android app
// says its own, lib/androidUpdate.ts, or an app manager brings it); here they are looked for at once, on each thing this device runs:
//
//   - the site (in a browser and in the desktop app, which shows it): the version online against this page's;
//   - the desktop app: asked to look (from DESKTOP_CHECK_FROM; older ones only update by themselves);
//   - the Android app: the version published (lib/appsSource.ts) against this one's.
//
// Pure apart from what it is given, tested (test/updates.test.ts); the screen: ui/prefs/Updates.tsx.

import type { AppFile } from '@/bricks/types';
import type { DesktopCheck } from './desktopUpdate';
import { newer } from './versions';

export type UpdateFinding =
  | { kind: 'web'; state: 'new' | 'current'; version: string }
  | { kind: 'web'; state: 'unknown' }
  | { kind: 'desktop'; state: DesktopCheck['state']; version: string; manual: boolean }
  /** A desktop app older than DESKTOP_CHECK_FROM: it updates by itself, it cannot be asked. */
  | { kind: 'desktop'; state: 'old'; version: string }
  /** `url`: its file, or the page that gives it. */
  | { kind: 'android'; state: 'new'; version: string; url: string }
  | { kind: 'android'; state: 'current'; version: string }
  | { kind: 'android'; state: 'unknown' };

export interface UpdateSources {
  platform: 'web' | 'android' | 'ios' | string;
  appVersion: string;
  /** The version the site serves now; null when it cannot be told. */
  siteVersion(): Promise<string | null>;
  /** The desktop app the page runs in, or null. */
  desktop: { version: string } | null;
  /** checkDesktopUpdate: undefined for an app too old to be asked, null when it could not look. */
  checkDesktop(): Promise<DesktopCheck | null | undefined>;
  /** The Android app published (lib/appsSource.ts); null when it cannot be told. */
  android(): Promise<AppFile | null>;
}

/** The published version against this one's: the newer one to say, or "à jour" with this one. */
const compare = (published: string, mine: string) =>
  newer(published, mine) ? { state: 'new' as const, version: published } : { state: 'current' as const, version: mine };

export async function lookForUpdates(s: UpdateSources): Promise<UpdateFinding[]> {
  const out: UpdateFinding[] = [];
  if (s.platform === 'web') {
    const live = await s.siteVersion();
    out.push(live ? { kind: 'web', ...compare(live, s.appVersion) } : { kind: 'web', state: 'unknown' });
  }
  if (s.desktop) {
    const d = await s.checkDesktop();
    if (d === undefined) out.push({ kind: 'desktop', state: 'old', version: s.desktop.version });
    else if (d === null) out.push({ kind: 'desktop', state: 'unavailable', version: s.desktop.version, manual: false });
    else out.push({ kind: 'desktop', state: d.state, version: d.version, manual: d.manual });
  }
  if (s.platform === 'android') {
    const published = await s.android();
    if (!published?.version) out.push({ kind: 'android', state: 'unknown' });
    else if (newer(published.version, s.appVersion)) out.push({ kind: 'android', state: 'new', version: published.version, url: published.url });
    else out.push({ kind: 'android', state: 'current', version: s.appVersion });
  }
  return out;
}
