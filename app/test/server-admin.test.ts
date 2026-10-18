import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { setLang } from '@/i18n';
import { ADMIN_MENU, adminPageHref, adminPageOf, adminTabsOf, allAdminPages } from '@/lib/adminMenu';
import { activeSessions, displayPlayMethod, nowPlaying, relativeTime, storagePercent, storageTotal, streamLine } from '@/lib/jellyfin/server/dashboard';
import { applyChanges, draftOf, getPath, planForm, setPath, type FieldGroup } from '@/lib/jellyfin/server/form';
import { byCategory, INTERVALS, newTrigger, triggerText } from '@/lib/jellyfin/server/tasks';
import type { Session } from '@/lib/jellyfin/server/types';
import { deviceCounts, deviceIcon, deviceKind, deviceMembers, filterDevices, inactiveToRemove, isInactive } from '@/lib/jellyfin/server/devices';
import type { DeviceInfo } from '@/lib/jellyfin/server/api';

setLang('fr');

const GROUPS: FieldGroup[] = [{
  id: 'g',
  fields: [
    { key: 'ServerName', kind: 'text', label: 'server.general.serverName' },
    { key: 'QuickConnectAvailable', kind: 'check', label: 'server.general.quickConnectEnable' },
    { key: 'LibraryScanFanoutConcurrency', kind: 'int', min: 0, empty: 0, label: 'server.general.scanTasks' },
    { key: 'RemoteClientBitrateLimit', kind: 'number', min: 0, empty: 0, scale: 1e6, label: 'server.general.scanTasks' },
    { key: 'TrickplayOptions.Interval', kind: 'int', min: 1, label: 'server.general.scanTasks' },
    { key: 'CorsHosts', kind: 'list', separator: 'comma', label: 'server.general.scanTasks' },
    { key: 'HardwareDecodingCodecs', kind: 'flags', choices: [{ value: 'h264', text: 'H264' }, { value: 'hevc', text: 'HEVC' }], label: 'server.general.scanTasks' },
    { key: 'CachePath', kind: 'path', label: 'server.general.cachePath' },
  ],
}];

const config = () => ({
  ServerName: 'tv', QuickConnectAvailable: true, LibraryScanFanoutConcurrency: 0, RemoteClientBitrateLimit: 12_500_000,
  TrickplayOptions: { Interval: 10000, WidthResolutions: [320] }, CorsHosts: ['*'], HardwareDecodingCodecs: ['h264'], CachePath: null,
  // Fields no page shows ride along untouched.
  PluginRepositories: [{ Name: 'Jellyfin', Url: 'https://repo.jellyfin.org/manifest.json' }],
});

test('a form shows the configuration as typed: blanks for the default, decimals in French, lists as text', () => {
  const d = draftOf(GROUPS, config(), true);
  assert.equal(d.LibraryScanFanoutConcurrency, '', '0 is "automatic": blank, as jellyfin-web');
  assert.equal(d.RemoteClientBitrateLimit, '12,5', 'bit/s shown as Mbit/s');
  assert.equal(d['TrickplayOptions.Interval'], '10000');
  assert.equal(d.CorsHosts, '*');
  assert.equal(d.CachePath, '');
});

test('a draft saved untouched changes nothing; a change is only what was changed', () => {
  const c = config();
  assert.deepEqual(planForm(GROUPS, c, draftOf(GROUPS, c, true)), { changes: {}, errors: {}, count: 0 });
  const d = draftOf(GROUPS, c, true);
  Object.assign(d, { ServerName: 'Films', RemoteClientBitrateLimit: '8', 'TrickplayOptions.Interval': '5000', CorsHosts: 'a.fr, b.fr,', HardwareDecodingCodecs: ['h264', 'hevc'] });
  const plan = planForm(GROUPS, c, d);
  assert.deepEqual(plan.changes, {
    ServerName: 'Films', RemoteClientBitrateLimit: 8_000_000, 'TrickplayOptions.Interval': 5000, CorsHosts: ['a.fr', 'b.fr'], HardwareDecodingCodecs: ['h264', 'hevc'],
  });
  assert.equal(plan.count, 5);
});

test('what is wrong: not a whole number, under the minimum; a blank without a default', () => {
  const d = draftOf(GROUPS, config(), true);
  Object.assign(d, { LibraryScanFanoutConcurrency: '1.5', RemoteClientBitrateLimit: '-1', 'TrickplayOptions.Interval': '' });
  assert.deepEqual(planForm(GROUPS, config(), d).errors, { LibraryScanFanoutConcurrency: true, RemoteClientBitrateLimit: true, 'TrickplayOptions.Interval': true });
});

test('a save puts the changes over the configuration read again, nested paths included', () => {
  const latest = { ...config(), ServerName: 'renamed elsewhere', LogFileRetentionDays: 7 };
  const next = applyChanges(latest, { 'TrickplayOptions.Interval': 5000, QuickConnectAvailable: false });
  assert.equal(next.ServerName, 'renamed elsewhere', 'a setting changed elsewhere is kept');
  assert.equal(next.LogFileRetentionDays, 7);
  assert.deepEqual(next.TrickplayOptions, { Interval: 5000, WidthResolutions: [320] });
  assert.equal(next.QuickConnectAvailable, false);
  assert.equal((latest.TrickplayOptions as { Interval: number }).Interval, 10000, 'the configuration read is not changed');
  assert.equal(getPath(setPath({}, 'a.b.c', 1), 'a.b.c'), 1);
});

const session = (o: Partial<Session> = {}): Session => ({ Id: 's', UserId: 'u', LastActivityDate: new Date(1_000_000).toISOString(), ...o });

test('sessions: the active ones (95 s), how they play, what plays', () => {
  const now = 1_000_000 + 30_000;
  assert.equal(activeSessions([session(), session({ LastActivityDate: new Date(1_000_000 - 70_000).toISOString() }), session({ UserId: null })], now).length, 1);
  const item = { Id: 'e', Type: 'Episode', Name: 'Pilote', SeriesName: 'Lost', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 100 } as const;
  assert.deepEqual(nowPlaying(item), { top: 'Lost', bottom: '1×01 · Pilote' });
  assert.equal(displayPlayMethod(session({ NowPlayingItem: item, PlayState: { PlayMethod: 'DirectPlay' } })), 'DirectPlay');
  assert.equal(displayPlayMethod(session({ NowPlayingItem: item, PlayState: { PlayMethod: 'Transcode' }, TranscodingInfo: { IsVideoDirect: true, IsAudioDirect: true, VideoCodec: 'h264' } })), 'Remux');
  assert.equal(displayPlayMethod(session({ NowPlayingItem: item, PlayState: { PlayMethod: 'Transcode' }, TranscodingInfo: { IsVideoDirect: true, IsAudioDirect: false } })), 'DirectStream');
  const tr = session({ NowPlayingItem: item, PlayState: { PlayMethod: 'Transcode' }, TranscodingInfo: { Bitrate: 8_200_000, Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac', Width: 1920, Height: 1080 } });
  assert.equal(displayPlayMethod(tr), 'Transcode');
  assert.equal(streamLine(tr), '8.2 Mbps TS H264 AAC 1920×1080');
  assert.equal(displayPlayMethod(session()), null, 'nothing playing');
});

test('a time from now: Intl\'s words, or the app\'s own without Intl.RelativeTimeFormat (Hermes, the Android app)', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
  assert.equal(relativeTime(at(-300), now), 'il y a 5\u00a0min');
  assert.equal(relativeTime(null, now), '');
  const intl = Intl as { RelativeTimeFormat?: unknown };
  const saved = intl.RelativeTimeFormat;
  intl.RelativeTimeFormat = undefined;
  try {
    assert.equal(relativeTime(at(0), now), 'maintenant');
    assert.equal(relativeTime(at(-300), now), 'il y a 5\u00a0min');
    assert.equal(relativeTime(at(7200), now), 'dans 2\u00a0h');
    assert.equal(relativeTime(at(-3 * 86_400), now), 'il y a 3\u00a0j');
    assert.equal(relativeTime(at(-1 * 365 * 86_400), now), 'il y a 1\u00a0an');
    assert.equal(relativeTime(at(-3 * 365 * 86_400), now), 'il y a 3\u00a0ans');
    setLang('en');
    assert.equal(relativeTime(at(-86_400), now), '1 day ago');
    assert.equal(relativeTime(at(3 * 86_400), now), 'in 3 days');
  } finally {
    setLang('fr');
    intl.RelativeTimeFormat = saved;
  }
});

test('a disk: its total and used share; unknown when the server does not say', () => {
  assert.equal(storageTotal({ Path: '/', UsedSpace: 30, FreeSpace: 70 }), 100);
  assert.equal(storagePercent({ Path: '/', UsedSpace: 30, FreeSpace: 70 }), 30);
  assert.equal(storageTotal({ Path: '/', UsedSpace: -1 }), -1);
  assert.equal(storagePercent({ Path: '/' }), 0);
});

test('tasks: triggers in words, a new trigger, grouped by category', () => {
  assert.equal(triggerText({ Type: 'DailyTrigger', TimeOfDayTicks: 3 * 3600 * 1e7 }), 'Tous les jours à 03:00');
  assert.equal(triggerText({ Type: 'WeeklyTrigger', DayOfWeek: 'Sunday', TimeOfDayTicks: 0 }), 'Le dimanche à 00:00');
  assert.equal(triggerText({ Type: 'IntervalTrigger', IntervalTicks: INTERVALS[0]! }), 'Toutes les 15 minutes');
  assert.equal(triggerText({ Type: 'IntervalTrigger', IntervalTicks: INTERVALS[3]! }), 'Toutes les heures');
  assert.equal(triggerText({ Type: 'IntervalTrigger', IntervalTicks: INTERVALS[7]! }), 'Toutes les 6 heures');
  assert.equal(triggerText({ Type: 'StartupTrigger' }), 'Au démarrage du serveur');
  assert.deepEqual(newTrigger('WeeklyTrigger', 0, 'Monday', 0, '1,5'), { Type: 'WeeklyTrigger', TimeOfDayTicks: 0, DayOfWeek: 'Monday', MaxRuntimeTicks: 1.5 * 3600 * 1e7 });
  assert.deepEqual(newTrigger('IntervalTrigger', 0, 'Monday', INTERVALS[1]!, ''), { Type: 'IntervalTrigger', IntervalTicks: INTERVALS[1] });
  assert.equal(newTrigger('StartupTrigger', 0, 'Monday', 0, '-2'), null, 'a time limit must be positive');
  const groups = byCategory([{ Id: '1', Name: 'B', Category: 'Library' }, { Id: '2', Name: 'A', Category: 'Library' }, { Id: '3', Name: 'C', Category: 'Application' }]);
  assert.deepEqual(groups.map((g) => [g.category, g.tasks.map((x) => x.Name)]), [['Application', ['C']], ['Library', ['A', 'B']]]);
});

test('the menu: the page an address belongs to, the longest first', () => {
  assert.equal(adminPageOf('/admin/requests'), 'requests');
  assert.equal(adminPageOf('/admin/users/abc'), 'users');
  assert.equal(adminPageOf('/admin/server'), 'server');
  assert.equal(adminPageOf('/admin/server-logs/log_1.log'), 'logs', 'not "server": a tab of Journaux since 20/10/2026');
  assert.equal(adminPageOf('/admin/tasks/xyz'), 'tasks');
  assert.equal(adminPageOf('/admin'), null);
});

test('the menu regrouped (20/10/2026): four groups; every page has a place; the tabs an entry gathers', () => {
  assert.deepEqual(ADMIN_MENU.map((g) => g.group), ['daily', 'members', 'followUp', 'config']);
  // Lecture and Extensions added on 21/10/2026 (jellyfin-web's last pages); Réseau and Sauvegardes are tabs. The core's:
  // a brick's join (addAdminPages).
  assert.equal(ADMIN_MENU.flatMap((g) => g.pages).length, 17);
  assert.equal(adminPageOf('/admin/networking'), 'general');
  assert.equal(adminPageOf('/admin/playback/trickplay'), 'playback');
  assert.equal(adminPageOf('/admin/plugins/abc'), 'plugins');
  assert.equal(adminTabsOf('/admin/backups')?.current, 'backups');
  assert.equal(adminTabsOf('/admin/plugins/abc'), null, 'a plugin\'s own page: none');
  for (const page of allAdminPages()) assert.notEqual(adminPageOf(String(adminPageHref(page))), null, `${page} belongs somewhere`);
  assert.equal(adminPageOf('/admin/kids'), 'users');
  assert.equal(adminPageOf('/admin/quotas'), 'users');
  assert.equal(adminPageOf('/admin/activity'), 'logs');
  assert.equal(adminPageOf('/admin/libraries/nfo'), 'libraries');
  assert.deepEqual(adminTabsOf('/admin/kids'), { page: 'users', label: 'admin.tabs.usersLabel', tabs: adminTabsOf('/admin/users')!.tabs, current: 'kids' });
  assert.equal(adminTabsOf('/admin/activity')?.current, 'jellyfin');
  assert.equal(adminTabsOf('/admin/libraries/display')?.current, 'display');
  assert.equal(adminTabsOf('/admin/server-logs/log_1.log'), null, 'a page under a tab shows none');
  assert.equal(adminTabsOf('/admin/libraries/abc'), null, 'a library\'s own page: none');
  // Téléchargements (ViewLok's torrents at the torrent client, 29/10/2026): a tab of Demandes, the menu unchanged.
  assert.equal(adminTabsOf('/admin/requests')?.current, 'requests');
  assert.equal(adminTabsOf('/admin/requests/torrents')?.current, 'torrents');
  assert.equal(adminPageOf('/admin/requests/torrents'), 'requests');
});

test('Appareils (20/10/2026): kinds and icons from the app names the server keeps, the 30-day inactive, the filters', () => {
  const now = Date.parse('2026-10-20T12:00:00Z');
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const dev = (Id: string, AppName: string, Name: string, days: number, LastUserId = 'aa-bb', LastUserName = 'Bob'): DeviceInfo =>
    ({ Id, AppName, Name, DateLastActivity: ago(days), LastUserId, LastUserName });
  const list = [
    dev('site', brand.name, 'Chrome (Android)', 1),
    dev('phone', brand.name, 'Pixel 9 Pro XL (Android)', 2),
    dev('gw', `${brand.name} server`, `${brand.name} server`, 0),
    dev('web', 'Jellyfin Web', 'Firefox', 45, 'cc', 'Chloé'),
    dev('tv', 'Jellyfin Android TV', 'Freebox Player POP', 3),
    dev('ipad', 'Jellyfin iPadOS', 'iPad', 31, 'cc', 'Chloé'),
    dev('ha', 'Home Assistant', 'Maison', 5),
  ];
  assert.deepEqual(list.map(deviceKind), ['lokview', 'lokview', 'lokview', 'browser', 'jellyfin', 'jellyfin', 'other']);
  assert.deepEqual(list.map(deviceIcon), ['globe-outline', 'phone-portrait-outline', 'server-outline', 'globe-outline', 'tv-outline', 'tablet-portrait-outline', 'home-outline']);
  assert.equal(isInactive(dev('x', brand.name, 'x', 29.9), now), false);
  assert.equal(isInactive({ DateLastActivity: null }, now), true);
  assert.deepEqual(deviceCounts(list, now), { all: 7, lokview: 3, jellyfin: 2, browser: 1, other: 1, inactive: 2 });
  assert.deepEqual(filterDevices(list, { filter: 'inactive', member: null, query: '' }, now).map((d) => d.Id), ['web', 'ipad']);
  assert.deepEqual(filterDevices(list, { filter: 'all', member: 'CC', query: 'ipad' }, now).map((d) => d.Id), ['ipad']);
  assert.deepEqual(deviceMembers(list), [{ id: 'aabb', name: 'Bob' }, { id: 'cc', name: 'Chloé' }]);
  // Never this device, even unused for a month.
  assert.deepEqual(inactiveToRemove(list, now, 'ipad').map((d) => d.Id), ['web']);
});
