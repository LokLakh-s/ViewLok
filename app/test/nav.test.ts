// The navigation as data (a music app's sidebar and tab bar, lib/nav.ts): the entries each
// member gets under the top bar's old rules, the current entry, the libraries, the phone's
// "Plus", the header's default titles, the sidebar's width kept on the device, and the
// layout's switch with its hysteresis.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountActions, adminEntries, clampSidebarWidth, isCurrent, isTabRoot, LAYOUT_HYSTERESIS, libraryLinks, mainEntries, moreIsCurrent, personalEntries, phoneTabs,
  prefsHrefs, readSidebarWidth, routeTitle, secondaryEntries, settingsEntries, SIDEBAR_DEFAULT, SIDEBAR_FROM, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_WIDTH_KEY, sidebarLayout,
  sidebarWidthIn, writeSidebarWidth, LIBRARIES_FOLDED_KEY, readLibrariesFolded, writeLibrariesFolded, type NavRights,
} from '@/lib/nav';
import { memoryStore } from '@/lib/storage';
import type { BrickNavEntry } from '@/bricks/types';

const MEMBER: NavRights = { catalog: true, visible: true, admin: false, guide: false };
/** A brick's entries (bricks/types.ts): first or last among the member's pages. */
const FIRST: BrickNavEntry = { id: 'first-brick', href: '/first-brick', label: 'nav.home', icon: 'radio', match: 'section', slot: 'first' };
const LAST: BrickNavEntry = { id: 'last-brick', href: '/last-brick', label: 'nav.home', icon: 'albums', match: 'exact', slot: 'last' };
const HIDDEN: NavRights = { catalog: false, visible: false, admin: false, guide: false };
/** JellyCrowd out of order: its entries stay (its pages say so), nothing that needs its answers. */
const UNAVAILABLE: NavRights = { catalog: true, visible: false, admin: false, guide: false };
const ADMIN: NavRights = { ...MEMBER, admin: true };

const ids = (entries: { id: string }[]) => entries.map((e) => e.id);

test('entries: a member gets the catalogue and their pages, in the sidebar\'s order', () => {
  assert.deepEqual(ids(mainEntries(MEMBER)), ['home', 'search', 'discover']);
  assert.deepEqual(ids(secondaryEntries(MEMBER)), ['myMedia', 'watchlist', 'calendar', 'activity'], '« Mes demandes » in « Mes médias » (22/10/2026)');
  assert.deepEqual(adminEntries(MEMBER), []);
  assert.deepEqual(mainEntries(MEMBER).map((e) => e.href), ['/', '/search', '/discover']);
  assert.deepEqual(secondaryEntries(MEMBER).map((e) => e.href), ['/my-media', '/watchlist', '/calendar', '/activity']);
});

test('entries: the catalogue hidden leaves Accueil and Recherche; out of order keeps its entries; an admin gets "Administration"', () => {
  assert.deepEqual(ids(mainEntries(HIDDEN)), ['home', 'search']);
  assert.deepEqual(secondaryEntries(HIDDEN), []);
  assert.deepEqual(ids(mainEntries(UNAVAILABLE)), ['home', 'search', 'discover']);
  assert.deepEqual(ids(secondaryEntries(UNAVAILABLE)), ['myMedia', 'watchlist', 'calendar', 'activity']);
  assert.deepEqual(ids(adminEntries(ADMIN)), ['admin']);
  assert.deepEqual(ids(adminEntries({ ...HIDDEN, admin: true })), ['admin']);
});

test('"J\'aime": a tab of "Mes médias" (21/10/2026), whose entry is marked there; an entry of its own when the catalogue is hidden', () => {
  assert.deepEqual(personalEntries(MEMBER), []);
  assert.deepEqual(personalEntries(HIDDEN).map((e) => [e.id, e.href, e.label, e.icon]), [['liked', '/liked', 'nav.liked', 'heart']]);
  const myMedia = secondaryEntries(MEMBER).find((e) => e.id === 'myMedia')!;
  assert.equal(isCurrent(myMedia, '/liked'), true);
  assert.equal(isCurrent(myMedia, '/my-media'), true);
  assert.deepEqual(ids(mainEntries({ ...HIDDEN, child: true })), ['home', 'search']);
  // On a phone « Mes médias » is a tab (26/10/2026): « J'aime » marks it, not the ≡; its own entry is in the ≡'s panel.
  for (const r of [MEMBER, { ...MEMBER, child: true }]) assert.equal(moreIsCurrent('/liked', r, []), false);
  assert.equal(moreIsCurrent('/liked', HIDDEN, []), true);
  assert.deepEqual(routeTitle('/liked'), { kind: 'text', key: 'member.myMedia.title' });
  assert.equal(isTabRoot('/liked'), false);
});

test("a brick's entries: first or last under Recherche, without their slot; in \"Plus\" on a phone", () => {
  const withBricks = { ...MEMBER, bricks: [LAST, FIRST], offline: true, playlists: true };
  assert.deepEqual(ids(personalEntries(withBricks)), ['first-brick', 'playlists', 'last-brick', 'offline']);
  assert.ok(personalEntries(withBricks).every((e) => !('slot' in e)), 'entries as the views draw them');
  assert.deepEqual(ids(personalEntries({ ...HIDDEN, bricks: [FIRST] })), ['first-brick', 'liked'], 'the catalogue hidden: « J\'aime » of its own');
  assert.deepEqual(ids(mainEntries(withBricks)), ['home', 'search', 'discover'], 'the tabs stay three');
  assert.equal(moreIsCurrent('/first-brick/more', withBricks, []), true);
  assert.equal(moreIsCurrent('/first-brick', MEMBER, []), false, 'no entry, no "Plus" marked');
  // The guide's tabs (21/10/2026): its title, in "Plus".
  assert.deepEqual(routeTitle('/guide'), { kind: 'text', key: 'member.nav.guide' });
  assert.deepEqual(routeTitle('/guide/watch'), { kind: 'text', key: 'member.nav.guide' });
  assert.equal(moreIsCurrent('/guide/watch', MEMBER, []), true);
});

test('"Réglages": for everyone, after the member\'s pages and before "Administration"; marked on every page it leads to', () => {
  assert.deepEqual(settingsEntries().map((e) => [e.id, e.href, e.label, e.icon]), [['settings', '/settings', 'prefs.navLabel', 'settings']]);
  const [settings] = settingsEntries();
  for (const path of ['/settings', '/settings/theme', '/settings/apps', '/home-layout']) assert.equal(isCurrent(settings!, path), true, path);
  assert.equal(isCurrent(settings!, '/'), false);
  for (const r of [MEMBER, HIDDEN]) assert.equal(moreIsCurrent('/settings/apps', r, []), true);
  assert.equal(String(prefsHrefs.apps), '/settings/apps');
  assert.deepEqual(routeTitle('/settings/apps'), { kind: 'text', key: 'prefs.apps.title' });
});

test('account actions: the donations, the guide, a report, the links under the account menu\'s old rule; "Réglages" and the apps left it', () => {
  assert.deepEqual(accountActions(MEMBER, true), ['feedback', 'donate', 'report', 'community', 'signOut', 'signOutEverywhere']);
  assert.deepEqual(accountActions({ ...MEMBER, guide: true }, true), ['feedback', 'donate', 'guide', 'report', 'community', 'signOut', 'signOutEverywhere']);
  // ViewLok's own guide (21/10/2026): there with the catalogue out of reach too.
  assert.deepEqual(accountActions({ ...UNAVAILABLE, guide: true }, true), ['feedback', 'donate', 'guide', 'signOut', 'signOutEverywhere']);
  // The donations whatever JellyCrowd says (27/10/2026).
  assert.deepEqual(accountActions(HIDDEN, true), ['feedback', 'donate', 'signOut', 'signOutEverywhere']);
  // A brick that writes « Donner mon avis » itself (bricks/types.ts, feedback): a problem is one of its kinds, no second entry.
  assert.deepEqual(accountActions({ ...MEMBER, feedback: true }, true), ['feedback', 'donate', 'community', 'signOut', 'signOutEverywhere']);
  // A child account files no report: its parents do (decided 03/10/2026).
  assert.deepEqual(accountActions({ ...MEMBER, child: true }, true), ['community', 'signOut', 'signOutEverywhere']);
  // Signed in with a Jellyfin account: nothing else to close.
  assert.deepEqual(accountActions(HIDDEN, false), ['feedback', 'donate', 'signOut']);
});

test('current entry: its own address, or the addresses under a section', () => {
  const [home, search, discover] = mainEntries(MEMBER);
  assert.equal(isCurrent(home!, '/'), true);
  assert.equal(isCurrent(home!, '/item/x'), false);
  assert.equal(isCurrent(search!, '/search'), true);
  assert.equal(isCurrent(discover!, '/discover'), true);
  assert.equal(isCurrent(discover!, '/discover/movie/603'), true);
  assert.equal(isCurrent(discover!, '/discovery'), false);
  const admin = adminEntries(ADMIN)[0]!;
  assert.equal(isCurrent(admin, '/admin/requests'), true);
  assert.equal(isCurrent(admin, '/administration'), false);
  assert.equal(isCurrent(secondaryEntries(MEMBER)[0]!, '/my-media'), true);
  assert.equal(isCurrent(secondaryEntries(MEMBER)[0]!, '/requests'), true, '« Mes demandes » leads to « Mes médias »');
});

test('libraries: one link each, an icon by kind, the id encoded; Jellyfin\'s "Collections" to ViewLok\'s page of them', () => {
  const links = libraryLinks([
    { Id: 'lib-films', Name: 'Films', CollectionType: 'movies' },
    { Id: 'lib-series', Name: 'Séries', CollectionType: 'tvshows' },
    { Id: 'lib home', Name: 'Vidéos', CollectionType: 'homevideos' },
    { Id: 'lib-clips', Name: 'Clips', CollectionType: 'musicvideos' },
    { Id: 'lib-mixed', Name: null },
    { Id: 'lib-sets', Name: 'Collections', CollectionType: 'boxsets' },
  ]);
  assert.deepEqual(links.map((l) => [l.name, l.href, l.icon]), [
    ['Films', '/library/lib-films', 'film'],
    ['Séries', '/library/lib-series', 'tv'],
    ['Vidéos', '/library/lib%20home', 'videocam'],
    ['Clips', '/library/lib-clips', 'musical-notes'],
    ['', '/library/lib-mixed', 'albums'],
    ['Collections', '/collections', 'file-tray-stacked'],
  ]);
});

test('the phone\'s tabs (26/10/2026): ≡, then Accueil, Recherche, Mes médias, Découvrir', () => {
  assert.deepEqual(ids(phoneTabs(MEMBER)), ['home', 'search', 'myMedia', 'discover']);
  assert.deepEqual(ids(phoneTabs({ ...MEMBER, child: true })), ['home', 'search', 'myMedia']);
  assert.deepEqual(ids(phoneTabs(HIDDEN)), ['home', 'search']);
});

test('the ≡ is current on the pages its side panel leads to, not on the tabs\' own or a title\'s', () => {
  const libs = libraryLinks([{ Id: 'lib-films', Name: 'Films', CollectionType: 'movies' }]);
  for (const path of ['/library/lib-films', '/settings', '/settings/theme', '/settings/notifications', '/home-layout', '/guide']) {
    assert.equal(moreIsCurrent(path, MEMBER, libs), true, path);
  }
  assert.equal(moreIsCurrent('/admin/polls', ADMIN, libs), true);
  for (const path of ['/', '/search', '/discover', '/my-media', '/requests', '/discover/tv/1', '/item/movie-dune', '/library/other']) {
    assert.equal(moreIsCurrent(path, MEMBER, libs), false, path);
  }
  // A page whose entry this member does not get.
  assert.equal(moreIsCurrent('/my-media', HIDDEN, libs), false);
});

test('phone header: the brand at home, a section\'s name, nothing on a detail page; no way back on the tabs\' pages', () => {
  assert.deepEqual(routeTitle('/'), { kind: 'brand' });
  assert.deepEqual(routeTitle('/search'), { kind: 'text', key: 'nav.search' });
  assert.deepEqual(routeTitle('/discover'), { kind: 'text', key: 'catalog.nav.discover' });
  assert.deepEqual(routeTitle('/my-media'), { kind: 'text', key: 'member.nav.myMedia' });
  assert.deepEqual(routeTitle('/settings/notifications'), { kind: 'text', key: 'member.nav.notificationSettings' });
  assert.deepEqual(routeTitle('/settings'), { kind: 'text', key: 'prefs.title' });
  assert.deepEqual(routeTitle('/settings/theme'), { kind: 'text', key: 'prefs.theme.title' });
  assert.deepEqual(routeTitle('/admin/stats/abc'), { kind: 'text', key: 'admin.entry' });
  assert.deepEqual(routeTitle('/library/lib-films'), { kind: 'text', key: 'nav.library' });
  assert.deepEqual(routeTitle('/item/movie-dune'), { kind: 'none' });
  assert.deepEqual(routeTitle('/discover/movie/603'), { kind: 'none' });
  assert.equal(isTabRoot('/'), true);
  assert.equal(isTabRoot('/search'), true);
  assert.equal(isTabRoot('/discover'), true);
  assert.equal(isTabRoot('/discover/movie/603'), false);
  assert.equal(isTabRoot('/my-media'), true, 'a tab of the phone since 26/10/2026');
});

test('sidebar width: clamped and rounded, kept on the device, the default when nothing sensible is kept', () => {
  assert.equal(clampSidebarWidth(100), SIDEBAR_MIN);
  assert.equal(clampSidebarWidth(1000), SIDEBAR_MAX);
  assert.equal(clampSidebarWidth(250.6), 251);
  assert.equal(clampSidebarWidth(Number.NaN), SIDEBAR_DEFAULT);

  const store = memoryStore();
  assert.equal(readSidebarWidth(store), SIDEBAR_DEFAULT);
  writeSidebarWidth(store, 300.2);
  assert.equal(store.get(SIDEBAR_WIDTH_KEY), '300');
  assert.equal(readSidebarWidth(store), 300);
  writeSidebarWidth(store, 5000);
  assert.equal(readSidebarWidth(store), SIDEBAR_MAX);
  for (const raw of ['', 'wide', '  ', 'NaN']) assert.equal(readSidebarWidth(memoryStore({ [SIDEBAR_WIDTH_KEY]: raw })), SIDEBAR_DEFAULT, raw);
  assert.equal(readSidebarWidth(memoryStore({ [SIDEBAR_WIDTH_KEY]: '12' })), SIDEBAR_MIN);
});

test('sidebar libraries folded: kept on the device, shown unless said otherwise', () => {
  const store = memoryStore();
  assert.equal(readLibrariesFolded(store), false);
  writeLibrariesFolded(store, true);
  assert.equal(store.get(LIBRARIES_FOLDED_KEY), '1');
  assert.equal(readLibrariesFolded(store), true);
  writeLibrariesFolded(store, false);
  assert.equal(readLibrariesFolded(store), false);
  assert.equal(readLibrariesFolded(memoryStore({ [LIBRARIES_FOLDED_KEY]: 'yes' })), false);
});

test('sidebar width in a narrow window: at most 28 % of it, never under the minimum', () => {
  assert.equal(sidebarWidthIn(300, 1440), 300);
  assert.equal(sidebarWidthIn(420, 1000), 280);
  assert.equal(sidebarWidthIn(420, 600), SIDEBAR_MIN);
  assert.equal(sidebarWidthIn(232, 820), 230);
});

test('layout: the sidebar from the line on, and back to the tabs only well under it (no flicker)', () => {
  const from = SIDEBAR_FROM.pointer;
  assert.equal(sidebarLayout(null, from, from), true);
  assert.equal(sidebarLayout(null, from - 1, from), false);
  // Shown: a few points under the line keep it (a scrollbar that comes and goes).
  assert.equal(sidebarLayout(true, from - 10, from), true);
  assert.equal(sidebarLayout(true, from - LAYOUT_HYSTERESIS, from), true);
  assert.equal(sidebarLayout(true, from - LAYOUT_HYSTERESIS - 1, from), false);
  // Not shown: only from the line itself.
  assert.equal(sidebarLayout(false, from - 1, from), false);
  assert.equal(sidebarLayout(false, from, from), true);
  // A touch screen needs a tablet on its side.
  assert.ok(SIDEBAR_FROM.touch > SIDEBAR_FROM.pointer);
  assert.equal(sidebarLayout(null, 900, SIDEBAR_FROM.touch), false);
});
