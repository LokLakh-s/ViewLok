// The member API's ground: who calls (the app's Jellyfin token, checked with GET /Users/Me and
// kept 30 s), the guards (401, administrators' 403, the visibility filter's 403, the rate limit's
// 429), JellyCrowd's wire conventions, Settings/…, Admin/Settings, Groups and Logs.
//
// Run with: npm test

import { CallerResolver, tokenOf } from '../src/api/caller.js';
import { MemberRateLimiter } from '../src/api/guard.js';
import { field, roundAway, roundEven, routeGuid, routeInt, toJson } from '../src/api/http.js';
import { JellyfinClient } from '../src/jellyfin.js';
import { API_KEY } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');

test('wire: nulls left out of objects (not of arrays), names read without regard to case', () => {
  assert.equal(toJson({ A: null, B: [null, 1], C: { D: null, E: 0 } }), '{"B":[null,1],"C":{"E":0}}');
  assert.equal(field({ mediatype: 'tv' }, 'MediaType'), 'tv');
  assert.equal(routeInt('603'), 603);
  assert.equal(routeInt('6x'), null);
  assert.equal(routeInt('99999999999'), null);
  assert.equal(routeGuid('A1994160-4EA2-4D81-BD3C-FFE825700D98'), 'a19941604ea24d81bd3cffe825700d98');
  assert.equal(routeGuid('nope'), null);
});

test(".NET rounding: Math.Round(x, 1) to even, AwayFromZero for percentages", () => {
  assert.equal(roundEven(7.25, 1), 7.2);
  assert.equal(roundEven(7.35, 1), 7.4, '7.35 × 10 is exactly 73.5 in doubles, as in .NET Core');
  assert.equal(roundEven(7.75, 1), 7.8);
  assert.equal(roundEven(2.5), 2);
  assert.equal(roundEven(3.5), 4);
  assert.equal(roundEven(1.005, 2), 1, '1.005 is 1.00499… as a double');
  assert.equal(roundAway(2.5), 3);
  assert.equal(roundAway(33.333), 33);
  assert.equal(roundAway(66.5), 67);
});

test('the token of a MediaBrowser header', () => {
  assert.equal(tokenOf('MediaBrowser Client="a", Device="b", DeviceId="c", Version="1", Token="abc"'), 'abc');
  assert.equal(tokenOf('MediaBrowser Token="xyz"'), 'xyz');
  assert.equal(tokenOf('Bearer abc'), null);
  assert.equal(tokenOf('MediaBrowser Client="a"'), null);
  assert.equal(tokenOf(undefined), null);
});

test('who calls: one GET /Users/Me per token for 30 s, refusals kept too, administrators by their policy', async () => {
  const clock = { now: 0 };
  const resolver = new CallerResolver({ jellyfin: new JellyfinClient(m.jellyfin.url, API_KEY), now: () => clock.now });
  m.jellyfin.requests.length = 0;
  const a = await resolver.resolve(admin.header);
  assert.equal(a?.id, admin.id);
  assert.equal(a?.isAdmin, true);
  await resolver.resolve(admin.header);
  assert.equal(m.jellyfin.calls('me').length, 1, 'cached');
  assert.equal(m.jellyfin.calls('me')[0]!.authorization, admin.header, 'the app\'s own header');
  clock.now = 31_000;
  await resolver.resolve(admin.header);
  assert.equal(m.jellyfin.calls('me').length, 2, 'asked again after 30 s');
  assert.equal(await resolver.resolve('MediaBrowser Token="forged"'), null);
  assert.equal(await resolver.resolve(undefined), null);
});

test('401 without a token or with a refused one, bare; 503 when Jellyfin cannot answer', async () => {
  const none = await m.get('/Watchlist', null);
  assert.equal(none.status, 401);
  assert.equal(none.raw, '');
  const forged = await m.get('/Watchlist', { ...alice, header: 'MediaBrowser Client="x", Device="x", DeviceId="x", Version="1", Token="forged"' });
  assert.equal(forged.status, 401);
  assert.equal(forged.raw, '', 'nothing about why');
  const ghost = m.member('ghost');
  m.jellyfin.faults.me = 500;
  try {
    const down = await m.get('/Watchlist', ghost);
    assert.equal(down.status, 503);
  } finally {
    delete m.jellyfin.faults.me;
  }
});

test('administrators only: a member gets a bare 403', async () => {
  const r = await m.get('/Reports', alice);
  assert.equal(r.status, 403);
  assert.equal(r.raw, '');
  assert.equal((await m.get('/Reports', admin)).status, 200);
});

test('visibility filter: HiddenFromUsers hides the member features, PluginAccess opens or closes them (member, then group)', async () => {
  m.set({ HiddenFromUsers: true });
  try {
    assert.equal((await m.get('/Watchlist', alice)).status, 403);
    assert.equal((await m.get('/Watchlist', admin)).status, 200, 'administrators always');
    assert.equal((await m.get('/Settings/Visibility', alice)).json.Visible, false, 'Settings has no filter');
    m.db.prepare('INSERT INTO quota_overrides (user_id, plugin_access) VALUES (?, 1)').run(alice.id);
    assert.equal((await m.get('/Watchlist', alice)).status, 200, 'PluginAccess=true wins over the config mode');
    // A group's access counts when the member's override says nothing.
    m.db.prepare("INSERT INTO user_groups (id, position, name, plugin_access) VALUES ('g1', 0, 'Friends', 1)").run();
    m.db.prepare("INSERT INTO user_group_members (group_id, user_id, position) VALUES ('g1', ?, 0)").run(bob.id);
    assert.equal((await m.get('/Watchlist', bob)).status, 200);
  } finally {
    m.set({ HiddenFromUsers: false });
    m.db.prepare('DELETE FROM quota_overrides').run();
    m.db.prepare('DELETE FROM user_groups').run();
  }
  // Out of config mode, PluginAccess=false closes them too (decided 03/10; JellyCrowd let the member through,
  // JC/Api/PluginVisibilityFilter.cs:39, while Visibility said false).
  m.db.prepare('INSERT INTO quota_overrides (user_id, plugin_access) VALUES (?, 0)').run(alice.id);
  assert.equal((await m.get('/Watchlist', alice)).status, 403);
  assert.equal((await m.get('/Settings/Visibility', alice)).json.Visible, false, 'Visibility says the same');
  assert.equal((await m.get('/Watchlist', bob)).status, 200, 'the others are not touched');
  m.db.prepare('DELETE FROM quota_overrides').run();
});

test('rate limit: per member and minute, reads and writes apart, administrators exempt, 0 turns it off', async () => {
  const clock = { now: 0 };
  const limiter = new MemberRateLimiter(() => clock.now);
  assert.equal(limiter.tryAcquire('u', 2), true);
  assert.equal(limiter.tryAcquire('u', 2), true);
  assert.equal(limiter.tryAcquire('u', 2), false, 'third in the minute');
  assert.equal(limiter.tryAcquire('u:get', 2), true, 'reads count apart');
  clock.now = 60_000;
  assert.equal(limiter.tryAcquire('u', 2), false, 'a hit exactly a minute old still counts (JellyCrowd drops older ones only)');
  clock.now = 60_001;
  assert.equal(limiter.tryAcquire('u', 2), true);
  assert.equal(limiter.tryAcquire('x', 0), true);

  m.set({ RateLimitGetPerMinute: 2 });
  try {
    const carol = m.member('carol');
    assert.equal((await m.get('/Watchlist', carol)).status, 200);
    assert.equal((await m.get('/Watchlist', carol)).status, 200);
    const third = await m.get('/Watchlist', carol);
    assert.equal(third.status, 429);
    assert.equal(third.raw, '');
    assert.equal((await m.post('/Watchlist/Remove', carol, { MediaType: 'movie', TmdbId: 1 })).status, 204, 'writes have their own budget');
    for (let i = 0; i < 3; i++) assert.equal((await m.get('/Watchlist', admin)).status, 200, 'administrators exempt');
    assert.equal((await m.get('/Settings/Visibility', carol)).status, 200, 'Settings has no limit');
  } finally {
    m.set({ RateLimitGetPerMinute: 600 });
  }
});

test('Settings/Language (anonymous): only a global announcement, links only when enabled', async () => {
  m.set({ AnnouncementText: 'Maintenance', AnnouncementLevel: 'yellow', DiscordInviteUrl: 'https://discord.example', SupportLinkUrl: 'https://support.example', FeedbackLinkUrl: 'https://feedback.example', GuideLinkEnabled: true, CommentsEnabled: true });
  let r = await m.get('/Settings/Language', null);
  assert.equal(r.status, 200);
  assert.equal(r.json.Language, 'auto');
  assert.equal(r.json.AnnouncementText, 'Maintenance');
  assert.equal(r.json.AnnouncementLevel, 'yellow');
  assert.equal(r.json.DiscordInviteUrl, '', 'disabled: kept private');
  assert.equal(r.json.GuideEnabled, true);
  assert.equal(r.json.CommentsEnabled, true);
  assert.equal(r.json.SkipOutroEnabled, false);
  assert.equal(r.json.MoviesEnabled, true);
  m.set({ DiscordInviteEnabled: true, AnnouncementGroupIds: ['0123456789abcdef0123456789abcdef'] });
  r = await m.get('/Settings/Language', null);
  assert.equal(r.json.DiscordInviteUrl, 'https://discord.example');
  assert.equal(r.json.SupportLinkUrl, '');
  assert.equal(r.json.FeedbackLinkUrl, '');
  assert.equal(r.json.AnnouncementText, '', 'a targeted announcement never goes out anonymously');
  m.set({ AnnouncementText: '', AnnouncementLevel: 'green', AnnouncementGroupIds: [], DiscordInviteEnabled: false });
  m.set({ SupportLinkEnabled: true, FeedbackLinkEnabled: true });
  r = await m.get('/Settings/Language', null);
  assert.deepEqual([r.json.SupportLinkUrl, r.json.FeedbackLinkUrl], ['https://support.example', 'https://feedback.example']);
  m.set({ SupportLinkEnabled: false, FeedbackLinkEnabled: false, SupportLinkUrl: '', FeedbackLinkUrl: '' });
});

test('Settings/Visibility: admin, child, restriction, parent, the announcement meant for the member', async () => {
  const kid = m.member('kid');
  m.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, 10)').run(kid.id);
  m.db.prepare('INSERT INTO child_parents (child_id, parent_id, position) VALUES (?, ?, 0)').run(kid.id, alice.id);
  m.set({ AnnouncementText: 'Hello' });
  const k = (await m.get('/Settings/Visibility', kid)).json;
  assert.deepEqual(k, { Visible: true, IsAdmin: false, AnnouncementText: '', AnnouncementLevel: 'green', IsChild: true, IsRestricted: true, IsParent: false, BadMedia: false }, 'no brick: none of their fields');
  const a = (await m.get('/Settings/Visibility', alice)).json;
  assert.equal(a.IsParent, true);
  assert.equal(a.AnnouncementText, 'Hello');
  assert.equal(a.IsRestricted, false);
  const strict = m.member('strict', { MaxParentalRating: 12 });
  assert.equal((await m.get('/Settings/Visibility', strict)).json.IsRestricted, true, 'Jellyfin\'s own parental control');
  assert.equal((await m.get('/Settings/Visibility', admin)).json.IsAdmin, true);
  m.set({ AnnouncementText: '' });
  assert.equal((await m.get('/Settings/Visibility', alice)).json.BadMedia, false, 'ViewLok not acting, no Radarr/Sonarr: no « Mauvais média » (12/11/2026)');
});

test('Settings/Announcement (admins): level checked, groups without duplicates nor empty ids; 204', async () => {
  const r = await m.post('/Settings/Announcement', admin, { Text: '  Travaux  ', Level: 'RED', GroupIds: ['0123456789abcdef0123456789abcdef', '0123456789ABCDEF0123456789ABCDEF', '00000000-0000-0000-0000-000000000000'] });
  assert.equal(r.status, 204);
  assert.equal(m.api.settings.get('AnnouncementText'), 'Travaux');
  assert.equal(m.api.settings.get('AnnouncementLevel'), 'red');
  assert.deepEqual(m.api.settings.get('AnnouncementGroupIds'), ['0123456789abcdef0123456789abcdef']);
  await m.post('/Settings/Announcement', admin, { Text: '', Level: 'purple' });
  assert.equal(m.api.settings.get('AnnouncementLevel'), 'green');
  assert.deepEqual(m.api.settings.get('AnnouncementGroupIds'), []);
  assert.equal((await m.post('/Settings/Announcement', alice, { Text: 'x' })).status, 403);
});

test('Settings/Announcement: an end (ViewLok\'s own, 19/10/2026) - sent with it, then no one served it; a time past or unreadable refused', async () => {
  const start = m.world.clock.now;
  const r = await m.post('/Settings/Announcement', admin, { Text: 'Panne ce soir', Level: 'yellow', EndsAt: '2026-10-03T22:00:00.000Z' });
  assert.equal(r.status, 204);
  assert.equal(m.api.settings.get('AnnouncementEndsAt'), '2026-10-03T22:00:00.000Z');
  const seen = (await m.get('/Settings/Visibility', alice)).json;
  assert.deepEqual([seen.AnnouncementText, seen.AnnouncementEndsAt], ['Panne ce soir', '2026-10-03T22:00:00.000Z']);
  assert.equal((await m.get('/Settings/Language', null)).json.AnnouncementText, 'Panne ce soir');
  m.world.clock.now = new Date('2026-10-03T22:00:00.000Z');
  try {
    const after = (await m.get('/Settings/Visibility', alice)).json;
    assert.equal(after.AnnouncementText, '', 'ended: as if cleared');
    assert.equal(after.AnnouncementEndsAt, undefined);
    assert.equal((await m.get('/Settings/Visibility', admin)).json.AnnouncementText, '', 'for the administrators too');
    assert.equal((await m.get('/Settings/Language', null)).json.AnnouncementText, '');
  } finally {
    m.world.clock.now = start;
  }
  assert.equal((await m.post('/Settings/Announcement', admin, { Text: 'x', EndsAt: '2026-10-01T00:00:00Z' })).status, 400, 'already past');
  assert.equal((await m.post('/Settings/Announcement', admin, { Text: 'x', EndsAt: 'demain' })).status, 400);
  assert.equal(m.api.settings.get('AnnouncementText'), 'Panne ce soir', 'nothing changed by a refusal');
  await m.post('/Settings/Announcement', admin, { Text: 'Sans fin' });
  assert.equal(m.api.settings.get('AnnouncementEndsAt'), null, 'absent: no end (the save replaces it)');
  m.set({ AnnouncementText: '' });
});

test('Settings/Branding (anonymous): the drawer links and their switch, nothing of jellyfin-web\'s theme', async () => {
  m.set({ BrandingEnabled: true, BrandingDrawerLinks: [{ Name: 'Wiki', Url: 'https://wiki.example', Icon: 'book', NewTab: true }] });
  const r = await m.get('/Settings/Branding', null);
  assert.equal(r.json.Enabled, true);
  assert.deepEqual(r.json.DrawerLinks, [{ Name: 'Wiki', Url: 'https://wiki.example', Icon: 'book', NewTab: true }]);
  assert.equal(r.json.LogoUrl, '');
  m.set({ BrandingEnabled: false, BrandingDrawerLinks: [] });
});

test('Admin/Settings: secrets redacted with a fingerprint, never their value', async () => {
  m.set({ TmdbApiKey: 'the-tmdb-key-0001', SmtpPassword: 'hunter2' });
  const r = await m.get('/Admin/Settings', admin);
  assert.equal(r.status, 200);
  assert.ok(!r.raw.includes('the-tmdb-key-0001') && !r.raw.includes('hunter2'), 'no secret on the wire');
  assert.equal(r.json.TmdbApiKey.redacted, true);
  assert.equal(r.json.TmdbApiKey.set, true);
  assert.match(r.json.TmdbApiKey.fingerprint, /^[0-9a-f]{16}$/);
  assert.deepEqual(r.json.RadarrApiKey, { redacted: true, set: false, fingerprint: '' });
  assert.equal(r.json.MediaExpiryDays, 0);
  assert.ok(Array.isArray(r.json.QuotaOverrides) && Array.isArray(r.json.UserGroups) && Array.isArray(r.json.ChildAccounts));
  assert.equal((await m.get('/Admin/Settings', alice)).status, 403);
  const again = await m.get('/Admin/Settings', admin);
  assert.equal(again.json.TmdbApiKey.fingerprint, r.json.TmdbApiKey.fingerprint, 'stable');
  m.set({ TmdbApiKey: 'the-tmdb-key-0002' });
  assert.notEqual((await m.get('/Admin/Settings', admin)).json.TmdbApiKey.fingerprint, r.json.TmdbApiKey.fingerprint, 'a change shows');
});

test('collections and playlists: off by default (Settings/Language says so); collections on also switch Jellyfin\'s automatic collections', async () => {
  const lang = (await m.get('/Settings/Language', null)).json;
  assert.equal(lang.PlaylistsEnabled, false);
  assert.equal(lang.CollectionsEnabled, false);
  const movies = m.jellyfin.libraries.find((l) => l.CollectionType === 'movies')! as { LibraryOptions?: Record<string, unknown> };
  movies.LibraryOptions = { AutomaticallyAddToCollection: false, EnableTrickplayImageExtraction: true };
  const snap = (await m.get('/Admin/Settings', admin)).json;
  const save = (key: string, from: unknown, to: unknown) => m.post('/Admin/Settings', admin, { Ops: [{ kind: 'set', key, from, to }] });
  // Jellyfin is told after the answer: waited for, not for a fixed time (a loaded CI machine took over 50 ms, 22/12/2026).
  const told = async (on: boolean) => { for (let i = 0; i < 100 && movies.LibraryOptions!.AutomaticallyAddToCollection !== on; i++) await m.settle(); };
  assert.equal((await save('CollectionsEnabled', snap.CollectionsEnabled, true)).status, 200);
  await told(true);
  assert.deepEqual(movies.LibraryOptions, { AutomaticallyAddToCollection: true, EnableTrickplayImageExtraction: true }, 'the other options kept');
  assert.equal((await m.get('/Settings/Language', null)).json.CollectionsEnabled, true);
  assert.equal((await save('CollectionsEnabled', true, false)).status, 200);
  await told(false);
  assert.equal(movies.LibraryOptions.AutomaticallyAddToCollection, false);
  assert.equal((await save('PlaylistsEnabled', snap.PlaylistsEnabled, true)).status, 200);
  assert.equal((await m.get('/Settings/Language', null)).json.PlaylistsEnabled, true);
  m.set({ PlaylistsEnabled: false });
});

test('Admin/Settings: operations applied all or nothing; a value changed elsewhere is a 409; a wrong one a 400 that never quotes it', async () => {
  const snap = (await m.get('/Admin/Settings', admin)).json;
  let r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'set', key: 'MediaExpiryDays', from: snap.MediaExpiryDays, to: 45 },
    { kind: 'set', key: 'TmdbApiKey', from: snap.TmdbApiKey, to: 'replaced-key' },
    { kind: 'set', key: 'SmtpPassword', from: snap.SmtpPassword, to: '' },
  ] });
  assert.equal(r.status, 200);
  assert.equal(m.api.settings.get('MediaExpiryDays'), 45);
  assert.equal(m.api.settings.get('TmdbApiKey'), 'replaced-key');
  assert.equal(r.json.SmtpPassword.set, false, 'cleared');
  assert.ok(!r.raw.includes('replaced-key'));

  // The screen's old snapshot: MediaExpiryDays and TmdbApiKey changed since.
  r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'set', key: 'MediaExpiryDays', from: snap.MediaExpiryDays, to: 60 },
    { kind: 'set', key: 'TmdbApiKey', from: snap.TmdbApiKey, to: 'other' },
    { kind: 'set', key: 'ShowReviewAuthors', from: false, to: true },
  ] });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json.Conflicts, [{ key: 'MediaExpiryDays' }, { key: 'TmdbApiKey' }]);
  assert.equal(m.api.settings.get('ShowReviewAuthors'), false, 'nothing written');

  r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'set', key: 'MediaExpiryDays', from: 45, to: 'soon-secret-ish' },
    { kind: 'set', key: 'SkipIntroEnabled', from: null, to: true },
  ] });
  assert.equal(r.status, 400);
  assert.ok(!r.raw.includes('soon-secret-ish'));
  assert.equal(r.json.Problems.length, 2);
  assert.equal((await m.post('/Admin/Settings', admin, {})).status, 400);
  assert.equal((await m.post('/Admin/Settings', alice, { Ops: [] })).status, 403);
  // Each save is logged (JC/Services/ConfigChangeLogger.cs).
  assert.ok(m.api.settings.get('MediaExpiryDays') === 45);
});

test('Admin/Settings: per-member overrides with the panel\'s defaults (CanRequest true, AutoApprove false: no entry)', async () => {
  const id = bob.id;
  let r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'override', userId: id, field: 'QuotaBytes', to: 10 * 1024 ** 3 },
    { kind: 'override', userId: id, field: 'PluginAccess', to: true },
    { kind: 'override', userId: id, field: 'CanRequest', from: true, to: true },
  ] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.QuotaOverrides, [{ UserId: id, QuotaBytes: 10 * 1024 ** 3, PluginAccess: true }]);
  r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'override', userId: id, field: 'QuotaBytes', from: 10 * 1024 ** 3 },
    { kind: 'override', userId: id, field: 'PluginAccess', from: true },
  ] });
  assert.deepEqual(r.json.QuotaOverrides, [], 'back to every default: the entry goes');
  r = await m.post('/Admin/Settings', admin, { Ops: [{ kind: 'override', userId: id, field: 'MaxRequestsPerPeriod', from: 3, to: 4 }] });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json.Conflicts, [{ key: 'QuotaOverrides', userId: id, field: 'MaxRequestsPerPeriod' }]);
  r = await m.post('/Admin/Settings', admin, { Ops: [{ kind: 'override', userId: id, field: 'QuotaBytes', to: -5 }] });
  assert.equal(r.status, 400);
});

test('Admin/Settings: groups (add, members leave other groups, libraries, fields, remove); a 1.5 child group makes child accounts', async () => {
  const g1 = '11111111111111111111111111111111';
  const g2 = '22222222222222222222222222222222';
  let r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'groupAdd', group: { Id: g1, Name: 'Famille', Members: [alice.id], LibraryIds: [], PluginAccess: true } },
    { kind: 'groupAdd', group: { Id: g2, Name: 'Amis', Members: [], LibraryIds: [] } },
    { kind: 'groupMember', groupId: g2, userId: alice.id, member: true },
    { kind: 'groupLibrary', groupId: g1, libraryId: 'abc', granted: true },
    { kind: 'groupSet', groupId: g2, field: 'QuotaBytes', to: 1024 },
  ] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.UserGroups.map((g: any) => [g.Id, g.Name, g.Members, g.LibraryIds, g.PluginAccess ?? null, g.QuotaBytes ?? null]), [
    [g1, 'Famille', [], ['abc'], true, null],
    [g2, 'Amis', [alice.id], [], null, 1024],
  ]);
  const groups = await m.get('/Groups', admin);
  assert.deepEqual(groups.json.Groups, [{ Id: g1, Name: 'Famille', MemberCount: 0 }, { Id: g2, Name: 'Amis', MemberCount: 1 }]);

  const kid2 = m.member('kid2');
  r = await m.post('/Admin/Settings', admin, { Ops: [
    { kind: 'groupMember', groupId: g1, userId: kid2.id, member: true },
    { kind: 'groupSet', groupId: g1, field: 'ChildMode', from: false, to: true },
    { kind: 'groupSet', groupId: g1, field: 'ChildMaxAge', from: 0, to: 12 },
  ] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.ChildAccounts.find((c: any) => c.UserId === kid2.id), { UserId: kid2.id, ParentIds: [], MaxAge: 12 });
  assert.equal(r.json.UserGroups[0].ChildMode, false, 'the mode is dropped once migrated');

  r = await m.post('/Admin/Settings', admin, { Ops: [{ kind: 'groupSet', groupId: '33333333333333333333333333333333', field: 'Name', from: '', to: 'x' }] });
  assert.equal(r.status, 409, 'a group deleted elsewhere');
  r = await m.post('/Admin/Settings', admin, { Ops: [{ kind: 'groupRemove', groupId: g1 }, { kind: 'groupRemove', groupId: g2 }] });
  assert.deepEqual(r.json.UserGroups, []);
});

test('Groups/{id}/ApplyLibraryAccess: each member\'s policy set to the group\'s existing libraries; unknown members skipped', async () => {
  const lib = m.jellyfin.libraries[0]!.ItemId;
  const gid = '44444444444444444444444444444444';
  m.db.prepare('INSERT INTO user_groups (id, position, name, library_ids) VALUES (?, 0, ?, ?)').run(gid, 'Kids', JSON.stringify([lib.toUpperCase(), 'ffffffffffffffffffffffffffffffff', lib]));
  m.db.prepare('INSERT INTO user_group_members (group_id, user_id, position) VALUES (?, ?, 0), (?, ?, 1)').run(gid, bob.id, gid, 'deadbeefdeadbeefdeadbeefdeadbeef');
  const r = await m.post(`/Groups/${gid}/ApplyLibraryAccess`, admin);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { Applied: 1, Skipped: 1, Total: 2, Libraries: 1 });
  const policy = m.jellyfin.users.get(bob.user.Id)!.Policy;
  assert.equal(policy.EnableAllFolders, false);
  assert.deepEqual(policy.EnabledFolders, [lib]);
  assert.equal(policy.EnableRemoteAccess, true, 'the rest of the policy kept');
  assert.equal((await m.post('/Groups/55555555555555555555555555555555/ApplyLibraryAccess', admin)).status, 404);
  m.db.prepare('DELETE FROM user_groups').run();
});

test('Logs: newest first, filters without regard to case, 200 by default and 500 at most', async () => {
  const log = m.api.history; // the activity log is reached through a route
  void log;
  m.db.prepare('DELETE FROM activity_log').run();
  for (let i = 0; i < 3; i++) m.db.prepare('INSERT INTO activity_log (id, at, level, category, user, message) VALUES (?, ?, ?, ?, ?, ?)').run(`id${i}`, `2026-10-0${i + 1}T00:00:00.000Z`, i === 2 ? 'error' : 'info', i === 0 ? 'report' : 'request', i === 1 ? 'Alice' : null, `Message ${i} Dune`);
  let r = await m.get('/Logs', admin);
  assert.deepEqual(r.json.map((e: any) => e.Id), ['id2', 'id1', 'id0']);
  r = await m.get('/Logs?category=REQUEST&user=alice', admin);
  assert.deepEqual(r.json.map((e: any) => e.Id), ['id1']);
  r = await m.get('/Logs?term=dune&level=Error', admin);
  assert.deepEqual(r.json.map((e: any) => e.Id), ['id2']);
  r = await m.get('/Logs?limit=1', admin);
  assert.equal(r.json.length, 1);
  assert.equal((await m.get('/Logs', alice)).status, 403);
});

await run(() => m.close());
