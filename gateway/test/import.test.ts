// The JellyCrowd import: its files as JellyCrowd writes them (1.5 and 1.6; envelope or bare
// array; a corrupt file read from its .bak; .NET times), its configuration as XML or JSON,
// a dry run that writes nothing, a second run that adds nothing, unknown users counted, and
// a report without any value.
//
// Run with: npm test

import { spawnSync } from 'node:child_process';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LATEST_VERSION, openDb, schemaVersion, type Db } from '../src/db.js';
import { readJellyCrowdConfig } from '../src/jellycrowd-import/config.js';
import { runImport } from '../src/jellycrowd-import/import.js';
import { date } from '../src/jellycrowd-import/values.js';
import { parseXml, XmlError } from '../src/jellycrowd-import/xml.js';
import { SeriesMappingStore } from '../src/servarr/series-mapping.js';
import { SettingsStore } from '../src/settings.js';
import { assert, run, test } from './helpers/harness.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const G = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const N = (n: number) => G(n).replace(/-/g, '');
const U1 = G(101); // members
const U2 = G(102);
const U3 = G(103); // a member Jellyfin no longer has
const SECRET = 'tmdb-key-must-never-show';
const NAME = 'Name-Must-Never-Show';

const envelope = (items: unknown[]) => JSON.stringify({ SchemaVersion: 1, Items: items });

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'jc-data-'));
  const w = (file: string, text: string) => writeFileSync(join(dir, file), text);
  w('requests.json', envelope([
    // Available without AvailableAt: stamped at load, as JellyCrowd does.
    { Id: G(1), UserId: U1, TmdbId: 603, MediaType: 'movie', Title: 'Matrix', Status: 3, RequestedAt: '2026-09-01T10:00:00.1234567Z', JellyfinItemId: N(900), DecidedBy: G(0), DecidedAt: '2026-09-01T11:00:00Z' },
    // Pending held for quota, a desired date without zone designator.
    { Id: G(2), UserId: U2, TmdbId: 1399, MediaType: 'tv', Title: 'GoT', Season: 2, Status: 0, HeldForQuota: true, RequestedAt: '2026-09-02T10:00:00Z', DesiredAt: '2026-12-25T00:00:00', EstimatedEpisodes: 10 },
    { Id: G(3), UserId: U3, TmdbId: 1, MediaType: 'tv', Title: 'Gone', Season: 1, Episode: 2, Status: 1, RequestedAt: '2026-09-03T10:00:00Z', NotFoundNotifiedAt: '2026-09-20T00:00:00Z', PresentEpisodes: 0 },
    { Id: G(4), UserId: U1, TmdbId: 5, MediaType: 'book', Title: 'x', Status: 0, RequestedAt: '2026-09-03T10:00:00Z' },
    { Id: G(5), TmdbId: 5, MediaType: 'movie', Title: 'x', Status: 0, RequestedAt: '2026-09-03T10:00:00Z' },
    { Id: G(6), UserId: U1, TmdbId: 6, MediaType: 'movie', Title: 'x', Status: 9, RequestedAt: '2026-09-03T10:00:00Z' },
  ]));
  // A bare array: JellyCrowd's format before versioning.
  w('watchlist.json', JSON.stringify([
    { Id: G(10), UserId: U1, TmdbId: 1399, MediaType: 'tv', Title: 'GoT', AddedAt: '2026-09-01T00:00:00Z' },
    { Id: G(11), UserId: U1, TmdbId: 1399, MediaType: 'tv', Title: 'GoT again', AddedAt: '2026-09-02T00:00:00Z' },
  ]));
  // Corrupt: read from its .bak.
  w('notifications.json', '{"SchemaVersion":1,"Items":[{"Id":');
  w('notifications.json.bak', envelope([{ Id: G(20), UserId: U1, Event: 'Available', Title: 'Matrix', Message: 'm', CreatedAt: '2026-09-01T00:00:00Z', Read: true }]));
  w('user-prefs.json', envelope([
    { UserId: U1, Enabled: true, Email: `${NAME}@example.org`, NotifyDecisions: true, HistoryHidden: true },
    { UserId: U2, Enabled: false, AutoRequestNextSeason: true, LanguagePreference: 'dubbed', SubtitleLanguages: ['fr', 'en'] },
  ]));
  w('comments.json', envelope([{ Id: G(30), MediaType: 'movie', TmdbId: 603, Title: 'Matrix', UserId: U1, UserName: NAME, Text: 't', Rating: 8, CreatedAt: '2026-09-01T00:00:00Z', Hidden: false }]));
  w('reports.json', envelope([
    { Id: G(40), MediaType: '', TmdbId: 0, Title: '', UserId: U2, UserName: NAME, Message: 'general', Type: 'account', CreatedAt: '2026-09-01T00:00:00Z', Resolved: true, AdminResponse: 'ok' },
    // JellyCrowd 1.11: filed from an episode's page.
    { Id: G(41), MediaType: 'tv', TmdbId: 70523, Title: 'Dark', Season: 2, Episode: 5, ItemId: G(42), UserId: U2, UserName: NAME, Message: 'Décalé', Type: 'subtitles', CreatedAt: '2026-10-16T00:00:00Z', Resolved: false, AdminResponse: '' },
  ]));
  w('polls.json', envelope([{
    Id: G(50), Question: 'q?', Options: [{ Id: G(51), Text: 'yes' }, { Id: G(52), Text: 'no' }], MultiChoice: false, ShowResults: true,
    CreatedAt: '2026-09-01T00:00:00Z', Closed: false, GroupIds: [], Votes: [{ UserId: U1, UserName: NAME, OptionIds: [G(51)], VotedAt: '2026-09-02T00:00:00Z' }],
  }]));
  w('activity.json', envelope([{ Id: G(60), Timestamp: '2026-09-01T00:00:00Z', Level: 'info', Category: 'request', User: NAME, Message: 'm' }]));
  w('user-activity.json', JSON.stringify([{ UserId: U1, LastSeenUtc: '2026-09-01T00:00:00Z', Days: [{ Date: '2026-09-01', Minutes: 42.5 }], Tier: 2 }]));
  w('playback-history.json', envelope([{ Id: G(70), UserId: U3, UserName: NAME, ItemId: N(901), ItemName: 'Ep', ItemType: 'Episode', SeriesName: 'S', SeriesId: N(902), Season: 1, Episode: 2, Client: 'Kodi', LibraryName: 'Shows', PlayedAtUtc: '2026-09-01T20:00:00Z', Minutes: 41.33 }]));
  w('auto-requests.json', envelope([{ UserId: U2, TmdbId: 1399, Season: 3, AtUtc: '2026-09-05T00:00:00Z' }]));
  w('hidden-resume.json', envelope([{ UserId: U1, ItemId: G(80), SeriesId: G(81), Title: 'S', HiddenAtUtc: '2026-09-06T00:00:00Z' }]));
  // JellyCrowd 1.8: "Monster: The Lizzie Borden Story" is season 4 of "Monster" on TVDB; a mapping without a season is not one.
  w('series-mappings.json', envelope([
    { TmdbId: 299939, TvdbId: 389492, TvdbTitle: 'Monster (2022)', Seasons: [{ TmdbSeason: 1, SonarrSeason: 4 }], CreatedAt: '2026-10-06T21:00:00Z' },
    { TmdbId: 1, TvdbId: 2, TvdbTitle: 'Empty', Seasons: [], CreatedAt: '2026-10-06T21:00:00Z' },
  ]));
  return dir;
}

// JellyCrowd 1.5's XML (no 1.6 fields), with a "child mode" group.
const XML = `<?xml version="1.0" encoding="utf-8"?>
<PluginConfiguration xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <TmdbApiKey>${SECRET}</TmdbApiKey>
  <DefaultUserQuotaBytes>32212254720</DefaultUserQuotaBytes>
  <RequireApproval>false</RequireApproval>
  <RequestPeriod>Month</RequestPeriod>
  <AnnouncementText>Maintenance &amp; travaux &lt;ce soir&gt;</AnnouncementText>
  <AnnouncementLevel>yellow</AnnouncementLevel>
  <AnnouncementGroupIds><guid>${G(200)}</guid></AnnouncementGroupIds>
  <AutoApproveGenres><string>Animation</string></AutoApproveGenres>
  <LastReportReminderUtc xsi:nil="true" />
  <HiddenFromUsers>false</HiddenFromUsers>
  <SkipIntroEnabled>true</SkipIntroEnabled>
  <BrandingEnabled>true</BrandingEnabled>
  <SomethingFromTheFuture>1</SomethingFromTheFuture>
  <DownloadBackend>servarr</DownloadBackend>
  <SonarrApiKey>sonarr-key-must-never-show</SonarrApiKey>
  <QuotaOverrides>
    <UserQuotaOverride>
      <UserId>${U1}</UserId>
      <QuotaBytes>0</QuotaBytes>
      <CanRequest xsi:nil="true" />
      <AutoApprove>true</AutoApprove>
      <MaxRequestsPerPeriod xsi:nil="true" />
      <PluginAccess>true</PluginAccess>
    </UserQuotaOverride>
    <UserQuotaOverride>
      <UserId>${U2}</UserId>
      <QuotaBytes xsi:nil="true" />
      <CanRequest>false</CanRequest>
      <AutoApprove xsi:nil="true" />
      <MaxRequestsPerPeriod>3</MaxRequestsPerPeriod>
      <PluginAccess xsi:nil="true" />
    </UserQuotaOverride>
  </QuotaOverrides>
  <UserGroups>
    <UserGroup>
      <Id>${G(200)}</Id>
      <Name>Kids</Name>
      <Members><guid>${U2}</guid><guid>${U3}</guid></Members>
      <QuotaBytes>1000</QuotaBytes>
      <CanRequest xsi:nil="true" />
      <AutoApprove xsi:nil="true" />
      <MaxRequestsPerPeriod xsi:nil="true" />
      <PluginAccess xsi:nil="true" />
      <LibraryIds><string>${N(300)}</string></LibraryIds>
      <ChildMode>true</ChildMode>
      <ChildMaxAge>10</ChildMaxAge>
    </UserGroup>
  </UserGroups>
</PluginConfiguration>`;

// JellyCrowd 1.6's JSON (GET /Plugins/{id}/Configuration), child accounts included.
const JSON_CONFIG = JSON.stringify({
  TmdbApiKey: SECRET, RequestPeriod: 'Day', LanguagePreferencesEnabled: true, DubbedLanguage: 'fr', RadarrProfileDubbed: 7,
  ChildAccounts: [{ UserId: U3, ParentIds: [U1, U3], MaxAge: 12 }], QuotaOverrides: [], UserGroups: [], LastReportReminderUtc: '2026-09-30T08:00:00Z',
});

const count = (db: Db, table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const known = new Set([N(101), N(102)]);
const now = () => new Date('2026-10-02T09:00:00.000Z');

test('XML: entities, nil, self-closing elements; malformed input refused', () => {
  const doc = parseXml('<?xml version="1.0"?><!-- c --><a x="1 &amp; 2"><b>t&#233;&#x20AC;</b><c xsi:nil="true" /><![CDATA[<raw>]]></a>');
  assert.equal(doc.name, 'a');
  assert.equal(doc.attributes.x, '1 & 2');
  assert.equal(doc.children[0]!.text, 'té€');
  assert.equal(doc.text, '<raw>');
  for (const bad of ['<a><b></a>', '<a>', 'text', '<a/><b/>', '<!DOCTYPE x><a/>', '<a>&nope;</a>']) assert.throws(() => parseXml(bad), XmlError, bad);
});

test('.NET times: 7 fractional digits, and no zone designator read as UTC', () => {
  assert.equal(date('2026-09-01T10:00:00.1234567Z'), '2026-09-01T10:00:00.123Z');
  assert.equal(date('2026-12-25T00:00:00'), '2026-12-25T00:00:00.000Z');
  assert.equal(date('2026-12-25T00:00:00+02:00'), '2026-12-24T22:00:00.000Z');
  assert.equal(date(''), null);
  assert.equal(date('soon'), null);
});

test('configuration: 1.5 XML (child groups become child accounts) and 1.6 JSON', () => {
  const x = readJellyCrowdConfig(XML);
  assert.equal(x.format, 'xml');
  assert.equal(x.settings.DefaultUserQuotaBytes, 32212254720);
  assert.equal(x.settings.RequireApproval, false);
  assert.equal(x.settings.RequestPeriod, 'Month');
  assert.equal(x.settings.AnnouncementText, 'Maintenance & travaux <ce soir>');
  assert.deepEqual(x.settings.AnnouncementGroupIds, [N(200)]);
  assert.deepEqual(x.settings.AutoApproveGenres, ['Animation']);
  assert.equal(x.settings.LastReportReminderUtc, null);
  // Since step 2, HiddenFromUsers and BrandingEnabled are ViewLok settings; the segments stay behind.
  assert.equal(x.settings.HiddenFromUsers, false);
  assert.equal(x.settings.BrandingEnabled, true);
  assert.ok(!('SkipIntroEnabled' in x.settings));
  assert.equal(x.counts.notCarried, 1);
  assert.equal(x.counts.unknown, 1);
  assert.equal(x.counts.pluginAccessSet, 1);
  assert.deepEqual(x.quotaOverrides[0], { userId: N(101), quotaBytes: 0, canRequest: null, autoApprove: true, maxRequestsPerPeriod: null, pluginAccess: true });
  assert.deepEqual(x.quotaOverrides[1], { userId: N(102), quotaBytes: null, canRequest: false, autoApprove: null, maxRequestsPerPeriod: 3, pluginAccess: null });
  assert.equal(x.groups[0]!.pluginAccess, null);
  assert.deepEqual(x.groups[0]!.libraryIds, [N(300)]);
  assert.deepEqual(x.children.map((c) => [c.userId, c.maxAge, c.parentIds.length]), [[N(102), 10, 0], [N(103), 10, 0]]);
  assert.equal(x.counts.childGroupMembersMigrated, 2);

  const j = readJellyCrowdConfig(JSON_CONFIG);
  assert.equal(j.format, 'json');
  assert.equal(j.settings.RequestPeriod, 'Day');
  assert.equal(j.settings.RadarrProfileDubbed, 7);
  assert.equal(j.settings.LastReportReminderUtc, '2026-09-30T08:00:00.000Z');
  assert.deepEqual(j.children, [{ userId: N(103), parentIds: [N(101)], maxAge: 12 }], 'a child is never their own parent');
  assert.equal(readJellyCrowdConfig(JSON.stringify({ RequestPeriod: 2 })).settings.RequestPeriod, 'Month');
});

test('dry run: exact counts, nothing written', () => {
  const db = openDb(':memory:');
  const report = runImport({ db, dataDir: dataDir(), config: XML, knownUsers: known, dryRun: true, now });
  assert.equal(report.dryRun, true);
  assert.equal(report.stores['requests.json']!.inserted, 3);
  assert.deepEqual(report.stores['requests.json']!.invalid, { 'media type neither movie nor tv': 1, 'no user': 1, 'unknown status': 1 });
  assert.equal(report.stores['requests.json']!.notes['AvailableAt filled in'], 1);
  assert.equal(report.stores['watchlist.json']!.status, 'ok');
  assert.equal(report.stores['watchlist.json']!.schemaVersion, null, 'a bare array');
  assert.equal(report.stores['watchlist.json']!.alreadyPresent, 1, 'one entry per member and title');
  assert.equal(report.stores['notifications.json']!.status, 'backup');
  assert.equal(report.stores['notifications.json']!.inserted, 1);
  assert.equal(report.stores['user-prefs.json']!.notes['without the 1.6 fields'], 1);
  assert.equal(report.stores.ChildAccounts!.inserted, 2);
  assert.equal(report.settings.secretsSet, 2);
  assert.equal(report.users.unknown, 1);
  assert.deepEqual(report.users.rowsOfUnknown, { 'requests.json': 1, 'playback-history.json': 1, UserGroups: 1, ChildAccounts: 1 });
  assert.equal(report.stores['playback-history.json']!.inserted, 0, 'the plays of a user Jellyfin no longer has are left out (decided 03/10)');
  assert.equal(report.stores['playback-history.json']!.notes['plays of a user gone, left out'], 1);
  for (const t of ['requests', 'watchlist', 'notifications', 'settings', 'child_accounts', 'import_runs']) assert.equal(count(db, t), 0, `${t} untouched`);
  const text = JSON.stringify(report);
  for (const secret of [SECRET, 'sonarr-key-must-never-show', NAME, 'Matrix', 'travaux']) assert.ok(!text.includes(secret), `${secret} not in the report`);
});

test('real run: the rows as ViewLok stores them; a second run adds nothing', () => {
  const db = openDb(':memory:');
  const dir = dataDir();
  const first = runImport({ db, dataDir: dir, config: XML, knownUsers: known, dryRun: false, now });
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(N(1)) as Record<string, unknown>;
  assert.equal(r.status, 'Available');
  assert.equal(r.available_at, '2026-10-02T09:00:00.000Z', 'stamped at import, as JellyCrowd at load');
  assert.equal(r.requested_at, '2026-09-01T10:00:00.123Z');
  assert.equal(r.decided_by, '00000000000000000000000000000000', 'an empty DecidedBy is kept');
  assert.equal(r.jellyfin_item_id, N(900));
  const held = db.prepare('SELECT * FROM requests WHERE id = ?').get(N(2)) as Record<string, unknown>;
  assert.deepEqual([held.status, held.held_for_quota, held.desired_at, held.season, held.estimated_episodes], ['Pending', 1, '2026-12-25T00:00:00.000Z', 2, 10]);
  const prefs = db.prepare('SELECT * FROM member_prefs WHERE user_id = ?').get(N(102)) as Record<string, unknown>;
  assert.deepEqual([prefs.enabled, prefs.auto_request_next_season, prefs.language_preference, prefs.subtitle_languages], [0, 1, 'dubbed', '["fr","en"]']);
  const prefs1 = db.prepare('SELECT * FROM member_prefs WHERE user_id = ?').get(N(101)) as Record<string, unknown>;
  assert.deepEqual([prefs1.enabled, prefs1.language_preference, prefs1.subtitle_languages, prefs1.history_hidden], [1, '', '[]', 1], '1.5 record: 1.6 fields at their defaults');
  assert.equal(count(db, 'poll_options'), 2);
  assert.equal((db.prepare('SELECT option_ids FROM poll_votes').get() as { option_ids: string }).option_ids, JSON.stringify([N(51)]));
  assert.deepEqual(db.prepare('SELECT tier FROM adaptive_quota').get(), { tier: 'Ceiling' });
  assert.deepEqual(db.prepare('SELECT day, minutes FROM adaptive_daily_watch').get(), { day: '2026-09-01', minutes: 42.5 });
  assert.deepEqual(db.prepare('SELECT media_type, tmdb_id, type, season, episode, item_id FROM reports ORDER BY created_at').all(), [
    { media_type: '', tmdb_id: 0, type: 'account', season: null, episode: null, item_id: '' },
    { media_type: 'tv', tmdb_id: 70523, type: 'subtitles', season: 2, episode: 5, item_id: N(42) },
  ], 'a report of JellyCrowd 1.11 keeps its season, episode and item; an older one has none');
  assert.deepEqual(db.prepare('SELECT item_id, series_id FROM hidden_resume').get(), { item_id: N(80), series_id: N(81) });
  assert.deepEqual(new SeriesMappingStore(db).all(), [
    { tmdbId: 299939, tvdbId: 389492, tvdbTitle: 'Monster (2022)', seasons: [{ tmdbSeason: 1, sonarrSeason: 4 }], createdAt: '2026-10-06T21:00:00.000Z' },
  ]);
  assert.deepEqual(first.stores['series-mappings.json']!.invalid, { 'no season': 1 });
  assert.equal(count(db, 'user_group_members'), 2);
  assert.deepEqual(db.prepare('SELECT quota_bytes, can_request, auto_approve, max_requests_per_period, plugin_access FROM quota_overrides ORDER BY user_id').all(), [
    { quota_bytes: 0, can_request: null, auto_approve: 1, max_requests_per_period: null, plugin_access: 1 },
    { quota_bytes: null, can_request: 0, auto_approve: null, max_requests_per_period: 3, plugin_access: null },
  ], 'PluginAccess carried since step 2');
  assert.deepEqual(db.prepare('SELECT plugin_access FROM user_groups').all(), [{ plugin_access: null }]);
  assert.equal(first.settings.hiddenFromUsers, false);
  const settings = new SettingsStore(db);
  assert.equal(settings.get('TmdbApiKey'), SECRET, 'the secret is kept for the server');
  assert.deepEqual(settings.publicView().TmdbApiKey, { secret: true, set: true });
  assert.equal(settings.get('RequestPeriod'), 'Month');
  assert.equal(count(db, 'import_runs'), 1);

  const before = Object.fromEntries(['requests', 'watchlist', 'settings', 'polls', 'poll_votes', 'child_accounts', 'playback_history'].map((t) => [t, count(db, t)]));
  const second = runImport({ db, dataDir: dir, config: XML, knownUsers: known, dryRun: false, now });
  for (const [name, s] of Object.entries(second.stores)) {
    assert.equal(s.inserted, 0, `${name}: nothing new`);
    assert.equal(s.alreadyPresent, first.stores[name]!.inserted + first.stores[name]!.alreadyPresent, `${name}: all already there`);
  }
  assert.equal(second.settings.inserted, 0);
  for (const [t, n] of Object.entries(before)) assert.equal(count(db, t), n, `${t}: no duplicate`);
});

test('a setting changed in ViewLok since is not overwritten by a later run', () => {
  const db = openDb(':memory:');
  runImport({ db, dataDir: null, config: XML, knownUsers: null, dryRun: false, now });
  new SettingsStore(db).update({ RequestPeriod: 'Week' });
  const report = runImport({ db, dataDir: null, config: JSON_CONFIG, knownUsers: null, dryRun: false, now });
  assert.equal(new SettingsStore(db).get('RequestPeriod'), 'Week');
  assert.equal(report.users.checked, false);
  assert.equal(report.stores.ChildAccounts!.alreadyPresent, 1, 'the child account came from the 1.5 group');
  assert.equal(report.settings.inserted, 3, 'the 1.6 settings 1.5 lacked');
});

test('step 2 settings: drawer links from the XML, HiddenFromUsers true flagged (a configuration taken after the sleep)', () => {
  const xml = XML.replace('<HiddenFromUsers>false</HiddenFromUsers>', `<HiddenFromUsers>true</HiddenFromUsers>
  <BrandingDrawerLinks>
    <DrawerLink><Name>Wiki</Name><Url>https://wiki.example</Url><Icon>book</Icon><NewTab>true</NewTab></DrawerLink>
    <DrawerLink><Name>Aide</Name><Url>https://aide.example</Url><Icon /><NewTab>false</NewTab></DrawerLink>
  </BrandingDrawerLinks>`);
  const config = readJellyCrowdConfig(xml);
  assert.deepEqual(config.settings.BrandingDrawerLinks, [
    { Name: 'Wiki', Url: 'https://wiki.example', Icon: 'book', NewTab: true },
    { Name: 'Aide', Url: 'https://aide.example', Icon: '', NewTab: false },
  ]);
  const db = openDb(':memory:');
  const report = runImport({ db, dataDir: null, config: xml, knownUsers: null, dryRun: true, now });
  assert.equal(report.settings.hiddenFromUsers, true);
});

test('skip, unreadable configuration (without quoting it)', () => {
  const db = openDb(':memory:');
  const report = runImport({ db, dataDir: dataDir(), config: null, knownUsers: null, dryRun: false, skip: ['notifications.json', 'activity.json'], now });
  assert.equal(report.stores['notifications.json']!.status, 'skipped');
  assert.equal(count(db, 'notifications'), 0);
  assert.equal(count(db, 'activity_log'), 0);
  assert.throws(() => runImport({ db, dataDir: null, config: `{"TmdbApiKey":"${SECRET}"`, knownUsers: null, dryRun: false, now }), (e: Error) => !e.message.includes(SECRET));
});

test('command line: a dry run leaves the database file as it was', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jc-cli-'));
  const dbFile = join(dir, 'lokview.db');
  openDb(dbFile).close();
  const configFile = join(dir, 'config.xml');
  writeFileSync(configFile, XML);
  const usersFile = join(dir, 'users.json');
  writeFileSync(usersFile, JSON.stringify([{ Id: U1, Name: 'a' }, { Id: U2, Name: 'b' }]));
  const before = statSync(dbFile);
  const out = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/import-jellycrowd.ts', '--data', dataDir(), '--config', configFile, '--db', dbFile, '--users', usersFile, '--dry-run'], { cwd: root, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /dry run: nothing written/);
  assert.match(out.stdout, /users: \d+ referenced, 1 no longer in Jellyfin/);
  assert.ok(!out.stdout.includes(SECRET) && !out.stdout.includes(NAME));
  const after = statSync(dbFile);
  assert.equal(after.mtimeMs, before.mtimeMs);
  const db = openDb(dbFile);
  assert.equal(count(db, 'requests'), 0);
  assert.equal(schemaVersion(db), LATEST_VERSION);
  db.close();
  const real = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/import-jellycrowd.ts', '--data', dataDir(), '--db', dbFile, '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(real.status, 0, real.stderr);
  assert.equal(JSON.parse(real.stdout).stores['requests.json'].inserted, 3);
  const bad = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/import-jellycrowd.ts', '--db', dbFile], { cwd: root, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /give --data, --config, or both/);
});

await run();
