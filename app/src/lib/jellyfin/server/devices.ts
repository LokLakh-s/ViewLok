// "Appareils" (20/10/2026, the audit of the panel): each device's app at a glance, the filters by app and by member,
// and the clean-up of the devices nobody used for 30 days. The kinds come from the app names Jellyfin keeps (read on
// the server on 20/10/2026: "ViewLok", "ViewLok server", "Jellyfin Web", "Jellyfin Android TV", "Jellyfin for
// Android", "Jellyfin iPadOS", "Jellyfin Desktop", "Jellyfin for Tizen", "Home Assistant"…).

import { brand } from '@/brand';
import type { DeviceInfo } from './api';

export type DeviceKind = 'lokview' | 'jellyfin' | 'browser' | 'other';
/** The tabs (in the address, `?app=`): every device, one kind, or those not used for INACTIVE_DAYS. */
export const DEVICE_FILTERS = ['all', 'lokview', 'jellyfin', 'browser', 'other', 'inactive'] as const;
export type DeviceFilter = (typeof DEVICE_FILTERS)[number];
export const isDeviceFilter = (v: unknown): v is DeviceFilter => typeof v === 'string' && (DEVICE_FILTERS as readonly string[]).includes(v);

export const INACTIVE_DAYS = 30;
const DAY = 86_400_000;
/** The apps' and the server's own name, as their devices bear it. */
const OURS = brand.name.toLowerCase();

/** ViewLok's apps (and its server's own device), jellyfin-web in a browser, Jellyfin's other apps, the rest. */
export function deviceKind(d: Pick<DeviceInfo, 'AppName'>): DeviceKind {
  const app = (d.AppName ?? '').trim().toLowerCase();
  if (app.startsWith(OURS)) return 'lokview';
  if (app === 'jellyfin web') return 'browser';
  if (app.startsWith('jellyfin')) return 'jellyfin';
  return 'other';
}

/** A browser's name, as ViewLok's site names its device ("Firefox (Windows)", lib/browserName.ts). */
const BROWSER = /^(firefox|chrome|chromium|safari|opera|edge|brave|vivaldi|samsung internet)\b/;

/**
 * The icon of a device's app (an Ionicons name): what it runs on, as its app or device name says it. ViewLok's site
 * names a device after its browser ("Chrome (Android)"), its phone app after the phone ("Pixel 9 Pro XL (Android)").
 */
export function deviceIcon(d: Pick<DeviceInfo, 'AppName' | 'Name'>): string {
  const app = (d.AppName ?? '').toLowerCase();
  const name = (d.Name ?? '').toLowerCase();
  const both = `${app} ${name}`;
  if (app === `${OURS} server`) return 'server-outline';
  if (app === 'jellyfin web' || (app.startsWith(OURS) && BROWSER.test(name))) return 'globe-outline';
  if (/home assistant/.test(app)) return 'home-outline';
  if (/\btv\b|tizen|webos|roku|fire ?tv|shield|chromecast|kodi/.test(both)) return 'tv-outline';
  if (/ipad|tablet/.test(both)) return 'tablet-portrait-outline';
  if (/android|iphone|ios\b|mobile/.test(both)) return 'phone-portrait-outline';
  if (/desktop|media player|windows|mac|linux/.test(both)) return 'desktop-outline';
  return 'hardware-chip-outline';
}

/** Not used for INACTIVE_DAYS days (or never said when). */
export function isInactive(d: Pick<DeviceInfo, 'DateLastActivity'>, now: number): boolean {
  const at = d.DateLastActivity ? Date.parse(d.DateLastActivity) : NaN;
  return !Number.isFinite(at) || now - at >= INACTIVE_DAYS * DAY;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const sameUser = (a: string | null | undefined, b: string) => (a ?? '').replace(/-/g, '').toLowerCase() === b.replace(/-/g, '').toLowerCase();

/** How many devices each tab holds. */
export function deviceCounts(devices: readonly DeviceInfo[], now: number): Record<DeviceFilter, number> {
  const counts: Record<DeviceFilter, number> = { all: devices.length, lokview: 0, jellyfin: 0, browser: 0, other: 0, inactive: 0 };
  for (const d of devices) {
    counts[deviceKind(d)] += 1;
    if (isInactive(d, now)) counts.inactive += 1;
  }
  return counts;
}

/** The devices of a tab and a member (their last user), matching the words (its names, its app, its member). */
export function filterDevices(devices: readonly DeviceInfo[], o: { filter: DeviceFilter; member: string | null; query: string }, now: number): DeviceInfo[] {
  const q = fold(o.query.trim());
  return devices.filter((d) => {
    if (o.filter === 'inactive' ? !isInactive(d, now) : o.filter !== 'all' && deviceKind(d) !== o.filter) return false;
    if (o.member && !sameUser(d.LastUserId, o.member)) return false;
    return !q || fold([d.CustomName, d.Name, d.AppName, d.LastUserName].filter(Boolean).join(' ')).includes(q);
  });
}

/** The members the devices were last used by, by name, once each. */
export function deviceMembers(devices: readonly DeviceInfo[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const d of devices) {
    const id = (d.LastUserId ?? '').replace(/-/g, '').toLowerCase();
    if (id && !seen.has(id)) seen.set(id, d.LastUserName || id);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}

/** What « Supprimer les inactifs » deletes: the devices not used for INACTIVE_DAYS, never this one. */
export const inactiveToRemove = (devices: readonly DeviceInfo[], now: number, mine: string) => devices.filter((d) => d.Id !== mine && isInactive(d, now));
