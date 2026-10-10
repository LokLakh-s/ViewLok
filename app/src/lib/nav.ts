// The app's navigation as data, in a music app's pattern (its sidebar and its tab bar): the
// entries a member gets, which one is current, the phone's tabs, the title a screen gets
// by default in the phone's header, the sidebar's width (kept on this device), and when
// the layout switches between the phone's tabs and the computer's sidebar. Pure, tested
// (test/nav.test.ts); the views are in ui/nav/.

import type { Href } from 'expo-router';
import type { BrickNavEntry } from '@/bricks/types';
import type { Key } from '@/i18n';
import {
  activityHref, calendarHref, displaySettingsHref, guideHref, myChildrenHref, myMediaHref, notificationSettingsHref, viewingSettingsHref, watchlistHref,
} from './jellycrowd/routes';
import type { KeyValueStore } from './storage';

/** What decides the entries: the rules the top bar had, unchanged. */
export interface NavRights {
  /** The catalogue's entry points show: open to the member, or out of order (its pages then say so). */
  catalog: boolean;
  /** The catalogue is open to the member: the bell, the announcement, the quota, the report, the links. */
  visible: boolean;
  /** "Administration": a Jellyfin administrator whom JellyCrowd did not contradict. */
  admin: boolean;
  /** The guide (ui/guide/, 21/10/2026): offered unless the administrator turned it off. */
  guide: boolean;
  /** A child account (JellyCrowd's IsChild): no Découvrir, its rows are not for it (decided on 01/10/2026). */
  child?: boolean;
  /** "Visionnage": ViewLok's server answers (its viewing preferences), the catalogue open, not a child. */
  viewing?: boolean;
  /** The bricks' entries for this member (bricks/types.ts): among their own pages, first or last. */
  bricks?: readonly BrickNavEntry[];
  /** « Donner mon avis » written in the app (a brick's, bricks/types.ts FeedbackSource): a problem is one of its kinds, no entry of its own. */
  feedback?: boolean;
  /** "Listes de lecture" (21/10/2026, lib/listFeatures.ts): the administrator turned them on. */
  playlists?: boolean;
  /** « Téléchargements » (21/10/2026, lib/offline/): the Android app, an account allowed to download, or copies kept. */
  offline?: boolean;
}

/** An Ionicons name with an "-outline" twin: filled when current, outlined otherwise. */
export type NavIcon =
  | 'home' | 'search' | 'heart' | 'compass' | 'library' | 'bookmark' | 'calendar' | 'stats-chart' | 'shield-checkmark'
  | 'film' | 'tv' | 'videocam' | 'musical-notes' | 'albums' | 'radio' | 'settings' | 'cloud-download' | 'list-circle' | 'file-tray-stacked' | 'headset'
  | 'phone-portrait'
  // A brand's logo: the same filled or not (ui/nav/parts.tsx, entryIcon).
  | 'logo-youtube';

type CoreEntryId = 'home' | 'search' | 'liked' | 'playlists' | 'offline' | 'discover' | 'myMedia' | 'watchlist' | 'calendar' | 'activity' | 'settings' | 'admin';
/** A core entry's id, or a brick's. */
export type NavEntryId = CoreEntryId | (string & {});

export interface NavEntry {
  id: NavEntryId;
  href: string;
  label: Key;
  icon: NavIcon;
  /** Current on its own address only, or on the addresses under it too (/discover/movie/603). */
  match: 'exact' | 'section';
}

const ENTRIES: Record<CoreEntryId, NavEntry> = {
  home: { id: 'home', href: '/', label: 'nav.home', icon: 'home', match: 'exact' },
  search: { id: 'search', href: '/search', label: 'nav.search', icon: 'search', match: 'exact' },
  liked: { id: 'liked', href: '/liked', label: 'nav.liked', icon: 'heart', match: 'exact' },
  playlists: { id: 'playlists', href: '/playlists', label: 'lists.playlists.navLabel', icon: 'list-circle', match: 'exact' },
  offline: { id: 'offline', href: '/offline', label: 'offline.navLabel', icon: 'phone-portrait', match: 'exact' },
  discover: { id: 'discover', href: '/discover', label: 'catalog.nav.discover', icon: 'compass', match: 'section' },
  myMedia: { id: 'myMedia', href: String(myMediaHref), label: 'member.nav.myMedia', icon: 'library', match: 'exact' },
  watchlist: { id: 'watchlist', href: String(watchlistHref), label: 'member.nav.watchlist', icon: 'bookmark', match: 'exact' },
  calendar: { id: 'calendar', href: String(calendarHref), label: 'member.nav.calendar', icon: 'calendar', match: 'exact' },
  activity: { id: 'activity', href: String(activityHref), label: 'member.nav.activity', icon: 'stats-chart', match: 'exact' },
  settings: { id: 'settings', href: '/settings', label: 'prefs.navLabel', icon: 'settings', match: 'section' },
  admin: { id: 'admin', href: '/admin', label: 'admin.entry', icon: 'shield-checkmark', match: 'section' },
};

/** The main entries of the sidebar: Accueil, Recherche, Découvrir (not for a child account). */
export function mainEntries(r: NavRights): NavEntry[] {
  return [ENTRIES.home, ENTRIES.search, ...(r.catalog && !r.child ? [ENTRIES.discover] : [])];
}

/**
 * The phone's tabs, after its ≡ (asked 26/10/2026): Accueil, Recherche, Mes médias (when the catalogue's pages show),
 * Découvrir (not for a child account). Everything else is in the ≡'s side panel.
 */
export function phoneTabs(r: NavRights): NavEntry[] {
  return [ENTRIES.home, ENTRIES.search, ...(r.catalog ? [ENTRIES.myMedia] : []), ...(r.catalog && !r.child ? [ENTRIES.discover] : [])];
}

/** The member's pages in the phone's side panel: those of the sidebar but « Mes médias », a tab of its own there. */
export function panelSecondaryEntries(r: NavRights): NavEntry[] {
  return secondaryEntries(r).filter((e) => e.id !== 'myMedia');
}

/**
 * Under Recherche in the sidebar, in "Plus" on a phone (the tabs stay three): the bricks' first ones; "J'aime"
 * (15/10/2026: "voir ses titres likés") only when the catalogue's pages are hidden - it is a tab of "Mes médias" since
 * 21/10/2026; "Listes de lecture" (20/10/2026, lib/playlists.ts) when the administrator turned them on; the bricks' last
 * ones.
 */
export function personalEntries(r: Pick<NavRights, 'bricks' | 'playlists' | 'catalog' | 'offline'>): NavEntry[] {
  const bricks = (slot: BrickNavEntry['slot']): NavEntry[] => (r.bricks ?? []).filter((e) => e.slot === slot).map(({ slot: _, ...entry }) => entry);
  // « J'aime » is a tab of « Mes médias » (21/10/2026), there when the catalogue's pages are; else an entry of its own.
  // « Téléchargements » last (the Android app, 21/10/2026).
  return [...bricks('first'), ...(r.catalog ? [] : [ENTRIES.liked]), ...(r.playlists ? [ENTRIES.playlists] : []),
    ...bricks('last'), ...(r.offline ? [ENTRIES.offline] : [])];
}

/**
 * After the separator: the member's JellyCrowd pages, when the catalogue's entry points show. « Mes demandes » joined
 * « Mes médias » on 22/10/2026 (its « En cours »).
 */
export function secondaryEntries(r: NavRights): NavEntry[] {
  return r.catalog ? [ENTRIES.myMedia, ENTRIES.watchlist, ENTRIES.calendar, ENTRIES.activity] : [];
}

/**
 * "Réglages", for everyone, after the member's pages and before "Administration": in the sidebar and in "Plus", where
 * a music app has them (asked 18/10/2026, "pour la cohérence"; they were in the account's menu).
 */
export function settingsEntries(): NavEntry[] {
  return [ENTRIES.settings];
}

/** Last: "Administration", for an administrator. */
export function adminEntries(r: NavRights): NavEntry[] {
  return r.admin ? [ENTRIES.admin] : [];
}

/** The account's actions (the menu of the account row, the end of the phone's "Plus"), in order. */
export type AccountAction = 'feedback' | 'donate' | 'guide' | 'report' | 'community' | 'signOut' | 'signOutEverywhere';

/** `everywhere`: the sign-in is an identity provider's, whose own session can be closed too (bricks/types.ts, SignInSource). */
export function accountActions(r: NavRights, everywhere: boolean): AccountAction[] {
  const out: AccountAction[] = [];
  // "Donner mon avis" and "Soutenir" first, for every account but a child's, JellyCrowd or not (27/10/2026: support and
  // feedback easy to find); each left out of the menu when it has no link (lib/accountLinks.ts).
  if (!r.child) out.push('feedback', 'donate');
  // "Réglages" and ViewLok's apps left it for the sidebar and the settings (18/10/2026, as a music app).
  if (r.guide) out.push('guide');
  // A child account files no report: its parents do (decided 03/10/2026).
  if (r.visible) out.push(...(r.child || r.feedback ? [] : ['report' as const]), 'community');
  out.push('signOut');
  if (everywhere) out.push('signOutEverywhere');
  return out;
}

export const accountHrefs = {
  settings: '/settings', guide: String(guideHref),
} as const;

/** The pages "Réglages" leads to (ui/prefs/SettingsScreen.tsx). */
export const prefsHrefs = {
  theme: '/settings/theme' as Href, language: '/settings/language' as Href, home: '/home-layout' as Href, display: displaySettingsHref, viewing: viewingSettingsHref, notifications: notificationSettingsHref,
  playback: '/settings/playback' as Href, devicePlayback: '/settings/device-playback' as Href, subtitles: '/settings/subtitles' as Href, quickConnect: '/settings/quick-connect' as Href,
  /** "Mot de passe": where the members sign in with their Jellyfin account (ui/prefs/PasswordScreen.tsx). */
  password: '/settings/password' as Href,
  news: '/settings/news' as Href,
  /** "Manette" (08/12/2026, the desktop app: ui/prefs/ControllerScreen.tsx). */
  controller: '/settings/controller' as Href,
  /** "Amis" (20/10/2026, ViewLok's server; lib/friends.ts). */
  friends: '/settings/friends' as Href,
  /** "Appli PC et téléphone" (18/10/2026, as a music app's): the apps to install, their updates, the version; /apps before. */
  apps: '/settings/apps' as Href,
  /** "Médias signalés" (12/11/2026, ViewLok's server; lib/badMedia.ts). */
  badMedia: '/settings/bad-media' as Href,
} as const;

/** "Réglages" and the pages it leads to. */
export const isPrefsPage = (path: string) => path === accountHrefs.settings || path.startsWith(`${accountHrefs.settings}/`) || path === String(prefsHrefs.home);

/** Whether an entry is the page shown (an address without its query: /library/x, not ?sort=…). */
export function isCurrent(entry: { href: string; match: 'exact' | 'section'; id?: NavEntryId }, path: string): boolean {
  // "Réglages" stays marked on every page it leads to, the home's layout too.
  if (entry.id === 'settings') return isPrefsPage(path);
  // « J'aime » is a tab of « Mes médias » (21/10/2026); /requests leads there (22/10/2026).
  if (entry.id === 'myMedia' && (path === ENTRIES.liked.href || path === '/requests')) return true;
  const base = entry.href.split('?')[0]!;
  return entry.match === 'section' ? path === base || path.startsWith(`${base}/`) : path === base;
}

// ---- libraries

export interface LibraryLink {
  id: string;
  name: string;
  href: string;
  icon: NavIcon;
}

const LIBRARY_ICON: Record<string, NavIcon> = { movies: 'film', tvshows: 'tv', homevideos: 'videocam', musicvideos: 'musical-notes', boxsets: 'file-tray-stacked' };

/**
 * One entry per video library of the member (GET /UserViews, already filtered), in the server's order; Jellyfin's
 * "Collections" view (boxsets, there once a collection exists) leads to ViewLok's page of them (20/10/2026).
 */
export function libraryLinks(views: readonly { Id: string; Name?: string | null; CollectionType?: string | null }[]): LibraryLink[] {
  return views.map((v) => ({
    id: v.Id,
    name: v.Name ?? '',
    href: v.CollectionType === 'boxsets' ? '/collections' : `/library/${encodeURIComponent(v.Id)}`,
    icon: (v.CollectionType && LIBRARY_ICON[v.CollectionType]) || 'albums',
  }));
}

/** The phone's ≡ is current on any page its side panel leads to (not the tabs'). */
export function moreIsCurrent(path: string, r: NavRights, libraries: readonly LibraryLink[]): boolean {
  if ([...personalEntries(r), ...panelSecondaryEntries(r), ...settingsEntries(), ...adminEntries(r)].some((e) => isCurrent(e, path))) return true;
  if (libraries.some((l) => path === l.href)) return true;
  return isGuidePage(path) || path === String(myChildrenHref);
}

// ---- the phone's header

/** What the header shows when the screen sets no title of its own: the brand, a text, or nothing (a detail page). */
export type RouteTitle = { kind: 'brand' } | { kind: 'text'; key: Key } | { kind: 'none' };

const TITLES: [string, Key][] = [
  ['/search', 'nav.search'],
  ['/liked', 'member.myMedia.title'],
  ['/playlists', 'lists.playlists.title'],
  ['/collections', 'lists.collections.title'],
  ['/discover', 'catalog.nav.discover'],
  [String(myMediaHref), 'member.nav.myMedia'],
  [String(watchlistHref), 'member.nav.watchlist'],
  [String(calendarHref), 'member.nav.calendar'],
  [String(activityHref), 'member.nav.activity'],
  [accountHrefs.settings, 'prefs.title'],
  [String(prefsHrefs.theme), 'prefs.theme.title'],
  [String(prefsHrefs.language), 'prefs.language.title'],
  [String(prefsHrefs.playback), 'prefs.playback.title'],
  [String(prefsHrefs.subtitles), 'prefs.subtitles.title'],
  [String(prefsHrefs.devicePlayback), 'prefs.device.title'],
  [String(prefsHrefs.quickConnect), 'prefs.quickConnect.title'],
  [String(prefsHrefs.password), 'prefs.password.title'],
  [String(prefsHrefs.news), 'news.title'],
  [String(prefsHrefs.apps), 'prefs.apps.title'],
  ['/offline', 'offline.title'],
  [String(notificationSettingsHref), 'member.nav.notificationSettings'],
  [String(viewingSettingsHref), 'member.viewing.title'],
  [String(displaySettingsHref), 'member.display.title'],
  [String(myChildrenHref), 'kids.page.title'],
];

/** The guide and its tabs (/guide/<tab>). */
export const isGuidePage = (path: string) => path === accountHrefs.guide || path.startsWith(`${accountHrefs.guide}/`);

/** `bricks`: the bricks' screens' titles (bricks/installed.ts, brickScreenTitles). */
export function routeTitle(path: string, bricks: ReadonlyArray<readonly [string, Key]> = []): RouteTitle {
  if (path === '/') return { kind: 'brand' };
  if (isGuidePage(path)) return { kind: 'text', key: 'member.nav.guide' };
  const exact = [...TITLES, ...bricks].find(([p]) => p === path);
  if (exact) return { kind: 'text', key: exact[1] };
  if (path === '/admin' || path.startsWith('/admin/')) return { kind: 'text', key: 'admin.entry' };
  if (path.startsWith('/library/')) return { kind: 'text', key: 'nav.library' };
  // A film, a series, a title of the catalogue: the page's own picture says what it is.
  return { kind: 'none' };
}

/** The tabs' own pages have no way back: everything else does. */
export const isTabRoot = (path: string) => path === '/' || path === '/search' || path === '/discover' || path === String(myMediaHref);

// ---- the sidebar's width

export const SIDEBAR_MIN = 190;
export const SIDEBAR_MAX = 420;
export const SIDEBAR_DEFAULT = 232;
/** A narrow window leaves the sidebar at most this share of its width. */
export const SIDEBAR_SHARE = 0.28;
export const SIDEBAR_WIDTH_KEY = 'lokview.sidebarWidth';

export function clampSidebarWidth(w: number): number {
  if (!Number.isFinite(w)) return SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));
}

/** The width chosen on this device (the default when none, or when what is kept makes no sense). */
export function readSidebarWidth(store: KeyValueStore): number {
  const raw = store.get(SIDEBAR_WIDTH_KEY);
  const n = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? clampSidebarWidth(n) : SIDEBAR_DEFAULT;
}

export function writeSidebarWidth(store: KeyValueStore, w: number): void {
  store.set(SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(w)));
}

/** The sidebar's libraries folded under their heading (asked 19/10/2026), kept on this device as its width. */
export const LIBRARIES_FOLDED_KEY = 'lokview.librariesFolded';

export const readLibrariesFolded = (store: KeyValueStore): boolean => store.get(LIBRARIES_FOLDED_KEY) === '1';

export function writeLibrariesFolded(store: KeyValueStore, folded: boolean): void {
  store.set(LIBRARIES_FOLDED_KEY, folded ? '1' : '0');
}

/** The width drawn: the one chosen, unless the window is too narrow to give it (28 % of it, never under the minimum). */
export function sidebarWidthIn(chosen: number, windowWidth: number): number {
  return Math.min(clampSidebarWidth(chosen), Math.max(SIDEBAR_MIN, Math.round(windowWidth * SIDEBAR_SHARE)));
}

// ---- phone or computer

/**
 * From this window width on, the sidebar replaces the tabs: as soon as there is room with a
 * mouse (where cards and menus also turn "wide", ui/layout.ts), only a tablet on its side
 * with a finger (a music app's rule: a touch screen needs more room for it).
 */
export const SIDEBAR_FROM = { pointer: 800, touch: 1000 } as const;
/** Once a layout is shown, the window must go this far back past the line to switch: no flicker. */
export const LAYOUT_HYSTERESIS = 48;

/** Whether to show the sidebar, given what was shown (null: nothing yet) and the window's width. */
export function sidebarLayout(previous: boolean | null, width: number, from: number): boolean {
  if (previous === null) return width >= from;
  return previous ? width >= from - LAYOUT_HYSTERESIS : width >= from;
}
