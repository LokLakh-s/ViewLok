// JellyCrowd's settings in the admin area: the read-modify-write merge, secrets kept out
// of the screens, each section's mapping and validation, and the calls (method, path,
// headers, bodies) - Jellyfin's plugin-configuration route as PluginsController.cs (12.1)
// declares it, and JellyCrowd's admin endpoints.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang, t, type Key } from '@/i18n';
import fr from '@/i18n/fr';
import en from '@/i18n/en';
import { JellyfinError, createJellyfinClient } from '@/lib/jellyfin/client';
import {
  applyLibraryAccess, brandingFileProblem, createRawHttp, diagnostics, exportBackup, logs, logsQuery, logUsers,
  scrubSecrets, servarrResources, testDownload, testNotification, uploadBrandingImage, virtualFolders, type SettingsTransport,
} from '@/lib/jellycrowd/admin/settings/api';
import { defaultConfiguration, LOKVIEW_ONLY_KEYS, SECRET_KEYS, type ConfigSnapshot, type PluginConfiguration } from '@/lib/jellycrowd/admin/settings/config';
import { EMERGENCY_KEYS, SETTINGS_TABS, STORAGE_FIELDS, TAB_FIELDS, tabKeys, TEST_CHANNELS, type FormTab } from '@/lib/jellycrowd/admin/settings/fields';
import {
  draftOf, formatNumber, formOps, GIB, initialDraft, parseDecimal, parseInteger, tickWithin, valueOf, type Draft, type FieldGroup, type FieldSpec,
} from '@/lib/jellycrowd/admin/settings/form';
import { applyOps, fingerprint, groupValue, overrideValue, redact, sameValue, touchedKeys, type SettingsOp } from '@/lib/jellycrowd/admin/settings/merge';
import {
  accessRemoved, applyBulk, groupDraftOf, groupOps, groupRecord, groupsRemovingAccess, newGroupDraft, newGroupId, rowOf, rowOps, setMember,
} from '@/lib/jellycrowd/admin/settings/users';
import { conflictNames } from '@/lib/jellycrowd/admin/settings/labels';
import { LIBRARIES, liveConfiguration, SECRETS } from '../e2e/jellycrowd-settings-fixtures';

const live = () => liveConfiguration() as unknown as PluginConfiguration;
const snap = () => redact(live());
const BOB = 'b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0';
const CHLOE = 'c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4';
const EMMA = 'e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5';
const DJAMEL = 'd1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1';
const FAMILLE = '91'.repeat(16);
const AMIS = '92'.repeat(16);

/** The keys whose values differ between two configurations. */
function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !sameValue(a[k], b[k])).sort();
}

// ---- the configuration's shape

test('config: the defaults have every property of the e2e fixture (PluginConfiguration.cs v1.5.0.0), and only those', () => {
  const fixture = Object.keys(liveConfiguration()).filter((k) => k !== 'LastReportReminderUtc').sort();
  assert.deepEqual(Object.keys(defaultConfiguration()).sort(), fixture);
  // 154 properties in PluginConfiguration.cs; LastReportReminderUtc (nullable, no default) aside.
  assert.equal(fixture.length, 153);
});

test('config: constructor defaults that matter (PluginConfiguration.cs:22-170)', () => {
  const d = defaultConfiguration();
  assert.equal(d.DefaultUserQuotaBytes, 50 * GIB);
  assert.equal(d.RequestPeriod, 'Week');
  assert.equal(d.SonarrLanguageProfileId, 1);
  assert.equal(d.SmtpPort, 587);
  assert.equal(d.LocalIntrosWebOnly, true);
  assert.equal(d.Language, 'auto');
  assert.equal(d.DownloadBackend, 'none');
});

// ---- redaction

test('redact: every secret becomes "set or not" plus a fingerprint; nothing else changes', () => {
  const s = redact(live());
  // JellyCrowd's configuration has JellyCrowd's secrets; ViewLok's own ones (the torrent client's password), only on its server.
  const lokviewOnly = (key: string) => (LOKVIEW_ONLY_KEYS as readonly string[]).includes(key);
  const own = redact({ ...live(), TorrentClientPassword: 'torrent-password-0004' } as PluginConfiguration);
  assert.deepEqual(own.TorrentClientPassword, { redacted: true, set: true, fingerprint: fingerprint('torrent-password-0004') });
  assert.equal(JSON.stringify(own).includes('torrent-password-0004'), false);
  for (const key of SECRET_KEYS.filter((k) => !lokviewOnly(k))) {
    const value = s[key];
    assert.equal(value.redacted, true, key);
    assert.equal(value.set, (live()[key] as string).length > 0, key);
  }
  const text = JSON.stringify(s);
  for (const secret of Object.values(SECRETS)) assert.equal(text.includes(secret), false, `${secret} leaked`);
  assert.equal(s.RadarrUrl, 'http://radarr:7878');
  assert.deepEqual(s.QuotaOverrides, live().QuotaOverrides);
});

test('fingerprint: stable, short, different for a different value', () => {
  assert.equal(fingerprint('abc'), fingerprint('abc'));
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
  assert.match(fingerprint('a secret value'), /^14:[0-9a-f]{8}$/);
});

// ---- the merge

test('applyOps: only the changed field differs from the live configuration; secrets go back as the server has them', () => {
  const base = snap();
  const result = applyOps(live(), [{ kind: 'set', key: 'RateLimitPerMinute', from: base.RateLimitPerMinute, to: 60 }]);
  assert.ok(result.ok);
  assert.deepEqual(changedKeys(live() as never, result.config), ['RateLimitPerMinute']);
  assert.equal(result.config.TmdbApiKey, SECRETS.TmdbApiKey);
  assert.equal(result.config.LastReportReminderUtc, '2026-09-30T08:00:00.0000000Z');
});

test('applyOps: a change made elsewhere to another setting is kept', () => {
  const base = snap();
  const server = live();
  server.CommentsEnabled = false; // changed elsewhere after the screen loaded
  const result = applyOps(server, [{ kind: 'set', key: 'RateLimitPerMinute', from: base.RateLimitPerMinute, to: 60 }]);
  assert.ok(result.ok);
  assert.equal(result.config.CommentsEnabled, false);
  assert.equal(result.config.RateLimitPerMinute, 60);
});

test('applyOps: the same setting changed elsewhere is a conflict, nothing applied', () => {
  const base = snap();
  const server = live();
  server.RateLimitPerMinute = 99;
  const result = applyOps(server, [
    { kind: 'set', key: 'RateLimitPerMinute', from: base.RateLimitPerMinute, to: 60 },
    { kind: 'set', key: 'CommentsEnabled', from: true, to: false },
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual(!result.ok && result.conflicts, [{ key: 'RateLimitPerMinute' }]);
});

test('applyOps: a secret replaced here, or changed elsewhere meanwhile (fingerprints)', () => {
  const base = snap();
  const ok = applyOps(live(), [{ kind: 'set', key: 'TmdbApiKey', from: base.TmdbApiKey, to: 'new-key' }]);
  assert.ok(ok.ok);
  assert.equal(ok.config.TmdbApiKey, 'new-key');
  const server = live();
  server.TmdbApiKey = 'rotated-elsewhere';
  const clash = applyOps(server, [{ kind: 'set', key: 'TmdbApiKey', from: base.TmdbApiKey, to: 'new-key' }]);
  assert.equal(clash.ok, false);
});

test('applyOps: the live object itself is never modified', () => {
  const server = live();
  const before = JSON.stringify(server);
  applyOps(server, [{ kind: 'set', key: 'RateLimitPerMinute', from: 120, to: 1 }, { kind: 'override', userId: BOB, field: 'QuotaBytes', from: undefined, to: GIB }]);
  assert.equal(JSON.stringify(server), before);
});

test('applyOps overrides: one field of one member; other fields and members untouched; minimal entries', () => {
  const server = live();
  // Bob's quota: his AutoApprove stays.
  let r = applyOps(server, [{ kind: 'override', userId: BOB, field: 'QuotaBytes', from: undefined, to: 100 * GIB }]);
  assert.ok(r.ok);
  assert.deepEqual((r.config.QuotaOverrides as unknown[])[0], { UserId: BOB, AutoApprove: true, QuotaBytes: 100 * GIB });
  assert.deepEqual((r.config.QuotaOverrides as unknown[]).slice(1), server.QuotaOverrides.slice(1));
  // Chloé back to the default cap: her entry has nothing left, so it goes.
  r = applyOps(server, [{ kind: 'override', userId: CHLOE, field: 'MaxRequestsPerPeriod', from: 3, to: undefined }]);
  assert.ok(r.ok);
  assert.equal((r.config.QuotaOverrides as { UserId: string }[]).some((o) => o.UserId === CHLOE), false);
  // A member without an entry gets one; "can request" true is the default, so no entry for it.
  const admin = 'a0'.repeat(16);
  r = applyOps(server, [{ kind: 'override', userId: admin, field: 'CanRequest', from: true, to: false }]);
  assert.ok(r.ok);
  assert.deepEqual((r.config.QuotaOverrides as unknown[]).at(-1), { UserId: admin, CanRequest: false });
  r = applyOps(server, [{ kind: 'override', userId: admin, field: 'CanRequest', from: true, to: true }]);
  assert.ok(r.ok);
  assert.equal((r.config.QuotaOverrides as unknown[]).length, 4);
});

test('applyOps overrides: the member’s field changed elsewhere is a conflict; dashed ids match', () => {
  const server = live();
  server.QuotaOverrides[3]!.QuotaBytes = 10 * GIB;
  const r = applyOps(server, [{ kind: 'override', userId: EMMA, field: 'QuotaBytes', from: 300 * GIB, to: 0 }]);
  assert.equal(r.ok, false);
  const dashed = `${BOB.slice(0, 8)}-${BOB.slice(8, 12)}-${BOB.slice(12, 16)}-${BOB.slice(16, 20)}-${BOB.slice(20)}`;
  const ok = applyOps(live(), [{ kind: 'override', userId: dashed, field: 'AutoApprove', from: true, to: false }]);
  assert.ok(ok.ok);
  assert.equal((ok.config.QuotaOverrides as { UserId: string }[]).some((o) => o.UserId === BOB), false);
});

test('applyOps groups: add, remove, a field, members (one group each) and libraries', () => {
  const server = live();
  const added = groupRecord({ ...newGroupDraft('77'.repeat(16)), name: ' Collègues ', members: [BOB], quota: '10' });
  const r = applyOps(server, [
    { kind: 'groupAdd', group: added },
    { kind: 'groupSet', groupId: FAMILLE, field: 'Name', from: 'Famille', to: 'La famille' },
    { kind: 'groupMember', groupId: FAMILLE, userId: EMMA, member: true },
    { kind: 'groupLibrary', groupId: AMIS, libraryId: LIBRARIES[2]!.ItemId, granted: true },
    { kind: 'groupLibrary', groupId: FAMILLE, libraryId: LIBRARIES[1]!.ItemId, granted: false },
  ]);
  assert.ok(r.ok);
  const groups = r.config.UserGroups as PluginConfiguration['UserGroups'];
  assert.deepEqual(groups.map((g) => g.Name), ['La famille', 'Amis', 'Collègues']);
  assert.deepEqual(groups[0]!.Members, [CHLOE, EMMA]);
  assert.deepEqual(groups[0]!.LibraryIds, [LIBRARIES[0]!.ItemId]);
  // Bob joined the new group, so he left "Amis".
  assert.deepEqual(groups[1]!.Members, [DJAMEL]);
  assert.deepEqual(groups[1]!.LibraryIds, [LIBRARIES[0]!.ItemId, LIBRARIES[2]!.ItemId]);
  assert.deepEqual(groups[2], { Id: '77'.repeat(16), Name: 'Collègues', Members: [BOB], LibraryIds: [], QuotaBytes: 10 * GIB });
  // The other fields of the groups are the server's.
  assert.equal(groups[0]!.ChildMaxAge, 12);
  assert.equal(groups[1]!.QuotaBytes, 250 * GIB);
  const removed = applyOps(server, [{ kind: 'groupRemove', groupId: AMIS }]);
  assert.ok(removed.ok);
  assert.deepEqual((removed.config.UserGroups as { Id: string }[]).map((g) => g.Id), [FAMILLE]);
});

test('applyOps groups: a group deleted elsewhere, or its field changed elsewhere, is a conflict', () => {
  const server = live();
  server.UserGroups = server.UserGroups.filter((g) => g.Id !== AMIS);
  assert.equal(applyOps(server, [{ kind: 'groupMember', groupId: AMIS, userId: EMMA, member: true }]).ok, false);
  const other = live();
  other.UserGroups[0]!.ChildMaxAge = 16;
  const r = applyOps(other, [{ kind: 'groupSet', groupId: FAMILLE, field: 'ChildMaxAge', from: 12, to: 10 }]);
  assert.deepEqual(!r.ok && r.conflicts, [{ key: 'UserGroups', groupId: FAMILLE, field: 'ChildMaxAge' }]);
});

test('touchedKeys: the settings a save writes', () => {
  assert.deepEqual(touchedKeys([
    { kind: 'set', key: 'Language', from: 'fr', to: 'en' },
    { kind: 'override', userId: BOB, field: 'QuotaBytes', from: undefined, to: 1 },
    { kind: 'groupRemove', groupId: AMIS },
  ]), ['Language', 'QuotaOverrides', 'UserGroups']);
});

test('overrideValue / groupValue: what a null means', () => {
  assert.equal(overrideValue({}, 'CanRequest'), true);
  assert.equal(overrideValue({ CanRequest: false }, 'CanRequest'), false);
  assert.equal(overrideValue({}, 'AutoApprove'), false);
  assert.equal(overrideValue({ QuotaBytes: 0 }, 'QuotaBytes'), 0);
  assert.equal(overrideValue({ QuotaBytes: null }, 'QuotaBytes'), undefined);
  assert.equal(groupValue({}, 'ChildMaxAge'), 0);
  assert.equal(groupValue({}, 'ChildMode'), false);
  assert.equal(groupValue({ PluginAccess: false }, 'PluginAccess'), false);
});

// ---- form mapping and validation

const field = (spec: FieldSpec) => [{ id: 'g', fields: [spec] }] as FieldGroup[];

test('form: numbers, GiB, selects and checks as JellyCrowd converts them (Web/admin.js cfgForm)', () => {
  setLang('fr');
  const s = snap();
  assert.equal(draftOf({ kind: 'gib', key: 'DefaultUserQuotaBytes' }, s), '200');
  assert.equal(draftOf({ kind: 'gib', key: 'EstimatedEpisodeSizeBytes' }, { ...s, EstimatedEpisodeSizeBytes: 1.5 * GIB } as ConfigSnapshot), '1,5');
  assert.deepEqual(valueOf({ kind: 'gib', key: 'AutoApproveMaxSizeBytes' }, '2,5'), { ok: true, value: Math.round(2.5 * GIB) });
  assert.deepEqual(valueOf({ kind: 'gib', key: 'AutoApproveMaxSizeBytes' }, '0.5'), { ok: true, value: Math.round(0.5 * GIB) });
  assert.equal(valueOf({ kind: 'gib', key: 'AutoApproveMaxSizeBytes' }, '-1').ok, false);
  assert.equal(valueOf({ kind: 'gib', key: 'AutoApproveMaxSizeBytes' }, '').ok, false);
  assert.deepEqual(valueOf({ kind: 'int', key: 'RateLimitPerMinute', min: 0 }, ' 60 '), { ok: true, value: 60 });
  assert.deepEqual(valueOf({ kind: 'int', key: 'RateLimitPerMinute', min: 0 }, '1.5'), { ok: false, error: 'settings.errors.integer' });
  assert.deepEqual(valueOf({ kind: 'int', key: 'SegmentMinSeasonCoveragePercent', min: 0, max: 100 }, '120'), { ok: false, error: 'settings.errors.range', params: { min: 0, max: 100 } });
  assert.deepEqual(valueOf({ kind: 'genres', key: 'AutoApproveGenres' }, ' Action, , Comedy ,'), { ok: true, value: ['Action', 'Comedy'] });
  assert.deepEqual(valueOf({ kind: 'text', key: 'LocalIntrosFolderName', trim: true, emptyAs: 'intros' }, '  '), { ok: true, value: 'intros' });
  assert.deepEqual(valueOf({ kind: 'text', key: 'SmtpHost' }, ' smtp '), { ok: true, value: ' smtp ' });
  assert.deepEqual(valueOf({ kind: 'servarr', key: 'RadarrQualityProfileId', service: 'radarr', resource: 'quality' }, '6'), { ok: true, value: 6 });
  assert.deepEqual(valueOf({ kind: 'servarr', key: 'RadarrRootFolderPath', service: 'radarr', resource: 'root' }, '/data/films-4k'), { ok: true, value: '/data/films-4k' });
  assert.deepEqual(valueOf({ kind: 'links', key: 'BrandingDrawerLinks' }, [
    { name: ' Wiki ', url: ' https://wiki ', icon: '', newTab: true }, { name: 'sans adresse', url: '', icon: '', newTab: false },
  ]), { ok: true, value: [{ Name: 'Wiki', Url: 'https://wiki', Icon: '', NewTab: true }] });
  assert.equal(parseDecimal('3,25'), 3.25);
  assert.equal(parseInteger('3,25'), null);
  assert.equal(formatNumber(0.1 + 0.2), '0,3');
});

test('formOps: only fields whose draft changed are written; an unchanged value is no operation', () => {
  const groups = TAB_FIELDS.general;
  const s = snap();
  const initial = initialDraft(groups, s);
  assert.deepEqual(formOps(groups, s, initial, initial).ops, []);
  const draft: Draft = { ...initial, RateLimitPerMinute: '60', CommentsEnabled: false, Language: 'fr' };
  const r = formOps(groups, s, initial, draft);
  assert.deepEqual(r.ops, [
    { kind: 'set', key: 'RateLimitPerMinute', from: 120, to: 60 },
    { kind: 'set', key: 'CommentsEnabled', from: true, to: false },
  ]);
  assert.deepEqual(r.changed, ['RateLimitPerMinute', 'CommentsEnabled']);
  // "120" typed again over "120": no operation.
  assert.deepEqual(formOps(groups, s, initial, { ...initial, RateLimitPerMinute: '0120' }).ops, []);
});

test('formOps: an invalid field blocks with its reason, and is not sent', () => {
  const groups = TAB_FIELDS.general;
  const s = snap();
  const initial = initialDraft(groups, s);
  const r = formOps(groups, s, initial, { ...initial, SegmentMinSeasonCoveragePercent: '150', RateLimitGetPerMinute: 'abc' });
  assert.deepEqual(r.ops, []);
  assert.deepEqual(Object.keys(r.errors).sort(), ['RateLimitGetPerMinute', 'SegmentMinSeasonCoveragePercent']);
});

test('formOps secrets: kept is nothing; replaced is the new value; an empty replacement is nothing; cleared is ""', () => {
  const groups = field({ kind: 'secret', key: 'TmdbApiKey' });
  const s = snap();
  const initial = initialDraft(groups, s);
  assert.deepEqual(initial.TmdbApiKey, { mode: 'keep' });
  assert.deepEqual(formOps(groups, s, initial, initial).ops, []);
  assert.deepEqual(formOps(groups, s, initial, { TmdbApiKey: { mode: 'replace', value: '  ' } }).ops, []);
  assert.deepEqual(formOps(groups, s, initial, { TmdbApiKey: { mode: 'replace', value: ' new-key ' } }).ops,
    [{ kind: 'set', key: 'TmdbApiKey', from: s.TmdbApiKey, to: 'new-key' }]);
  assert.deepEqual(formOps(groups, s, initial, { TmdbApiKey: { mode: 'clear' } }).ops, [{ kind: 'set', key: 'TmdbApiKey', from: s.TmdbApiKey, to: '' }]);
  // Clearing a secret that is not set changes nothing.
  const unset = field({ kind: 'secret', key: 'GotifyToken' });
  assert.deepEqual(formOps(unset, s, initialDraft(unset, s), { GotifyToken: { mode: 'clear' } }).ops, []);
  // A multi-line secret keeps its lines.
  const headers = field({ kind: 'secret', key: 'DownloadWebhookHeaders', multiline: true });
  assert.deepEqual(formOps(headers, s, initialDraft(headers, s), { DownloadWebhookHeaders: { mode: 'replace', value: 'A: 1\r\nB: 2\n' } }).ops[0],
    { kind: 'set', key: 'DownloadWebhookHeaders', from: s.DownloadWebhookHeaders, to: 'A: 1\nB: 2' });
});

test('tickWithin: one of the media types and one of the granularities stay ticked (Web/admin.js:923-933)', () => {
  const groups = TAB_FIELDS.requests;
  const d = initialDraft(groups, snap());
  const noMovies = tickWithin(groups, d, 'MoviesEnabled', false);
  assert.ok(noMovies);
  assert.equal(tickWithin(groups, noMovies, 'SeriesEnabled', false), null);
  const a = tickWithin(groups, d, 'AllowSeriesRequests', false)!;
  const b = tickWithin(groups, a, 'AllowSeasonRequests', false)!;
  assert.equal(tickWithin(groups, b, 'AllowEpisodeRequests', false), null);
  assert.equal(tickWithin(groups, b, 'AllowSeriesRequests', true)!.AllowSeriesRequests, true);
});

test('fields: every tab’s fields exist in the configuration, have a label (fr, en) and their hint', () => {
  const keys = new Set([...Object.keys(defaultConfiguration()), ...LOKVIEW_ONLY_KEYS]);
  const dicts = { fr: fr.settings, en: en.settings };
  for (const tab of SETTINGS_TABS.filter((x): x is FormTab => x !== 'diagnostics')) {
    for (const g of TAB_FIELDS[tab]) {
      if (g.heading) for (const d of Object.values(dicts)) assert.ok(t(g.heading), g.heading);
      for (const f of g.fields) {
        assert.ok(keys.has(f.key), `${tab}: ${f.key}`);
        for (const [lang, d] of Object.entries(dicts)) {
          assert.ok((d.fields as Record<string, string>)[f.key], `${lang} label ${f.key}`);
          if (f.hint) assert.ok((d.hints as Record<string, string>)[f.key], `${lang} hint ${f.key}`);
        }
      }
    }
  }
});

test('fields: the tabs follow JellyCrowd’s panel; no setting is in two tabs, config mode only in the emergency card', () => {
  assert.deepEqual([...SETTINGS_TABS], ['general', 'requests', 'notifications', 'download', 'appearance', 'diagnostics']);
  const seen = new Map<string, string>();
  for (const tab of ['general', 'requests', 'notifications', 'download', 'appearance'] as const) {
    for (const key of tabKeys(tab)) {
      assert.equal(seen.has(key), false, `${key} in ${seen.get(key)} and ${tab}`);
      seen.set(key, tab);
    }
  }
  assert.equal(seen.has('HiddenFromUsers'), false);
  assert.deepEqual([...EMERGENCY_KEYS], ['HiddenFromUsers']);
  // "Menu et intros" (02/10/2026): only what ViewLok uses; jellyfin-web's theme is not offered.
  assert.deepEqual(tabKeys('appearance'), [
    'BrandingDrawerLinks', 'DiscordInviteEnabled', 'DiscordInviteUrl', 'SupportLinkEnabled', 'SupportLinkUrl', 'FeedbackLinkEnabled', 'FeedbackLinkUrl',
    'GuideLinkEnabled',
    // The server's own intros (29/12/2026): their videos sent beside these switches, no folder, every app.
    'LocalIntrosEnabled', 'LocalIntrosOnMovies', 'LocalIntrosOnFirstEpisode', 'LocalIntrosRandomizeSingle', 'LocalIntrosNonSkippable',
  ]);
  for (const web of ['BrandingEnabled', 'BrandingLogoUrl', 'BrandingFaviconUrl', 'BrandingDefaultAvatarUrl', 'BrandingBackgroundUrl', 'BrandingBackgroundColor',
    'BrandingAccentColor', 'BrandingFontFamily', 'BrandingFontUrl', 'BrandingCustomCss', 'BrandingPresetCompactEpisodes', 'HideNativeDrawerForNonAdmins']) {
    assert.equal(seen.has(web), false, web);
  }
  // Secrets are always masked fields.
  for (const tab of ['general', 'notifications', 'download'] as const) {
    for (const g of TAB_FIELDS[tab]) for (const f of g.fields) if ((SECRET_KEYS as readonly string[]).includes(f.key)) assert.equal(f.kind, 'secret', f.key);
  }
  assert.deepEqual(TEST_CHANNELS.map((c) => c.channel), ['discord', 'email', 'telegram', 'ntfy', 'gotify', 'pushover', 'slack', 'webhook']);
  // Fields of the panel not offered: the hidden ones (C19) and the announcement (its own section).
  for (const hidden of ['StatsEnabled', 'IntroAnalyzeSeconds', 'OutroDarkFraction', 'LocalIntrosFolderName', 'LocalIntrosWebOnly', 'LocalIntrosForceCinemaMode', 'GuideLinkUrl', 'LastReportReminderUtc', 'AnnouncementText']) {
    assert.equal(seen.has(hidden), false, hidden);
  }
});

test('fields: each backend’s block shows only when chosen; the quotas and keeping times are in Utilisateurs › Stockage (09/12/2026)', () => {
  assert.equal(TAB_FIELDS.requests.some((g) => g.id === 'adaptive' || g.id === 'quotas'), false, 'the adaptive quota is gone');
  const storage = STORAGE_FIELDS.flatMap((g) => g.fields.map((f) => f.key));
  for (const key of ['StorageGuardEnabled', 'MediaExpiryDays', 'SeriesExpiryDays', 'ExpiryWarningDays', 'DefaultUserQuotaBytes']) assert.ok(storage.includes(key as never), key);
  const shown = (backend: string) => TAB_FIELDS.download.filter((g) => !g.when || g.when({ DownloadBackend: backend })).map((g) => g.id);
  assert.deepEqual(shown('none'), ['backend']);
  assert.deepEqual(shown('webhook'), ['backend', 'webhook']);
  assert.deepEqual(shown('servarr'), ['backend', 'radarr', 'sonarr', 'prowlarr', 'packs', 'stalled']);
  assert.deepEqual(shown('script'), ['backend', 'script']);
});

// ---- per user and groups

test('users: a row from an override, and the operations of a row edit', () => {
  setLang('fr');
  assert.deepEqual(rowOf(undefined), { quota: '', canRequest: true, autoApprove: false, cap: '', access: '' });
  assert.deepEqual(rowOf({ UserId: EMMA, QuotaBytes: 300 * GIB, PluginAccess: false }), { quota: '300', canRequest: true, autoApprove: false, cap: '', access: 'off' });
  assert.deepEqual(rowOf({ UserId: DJAMEL, QuotaBytes: 0 }).quota, '0');
  const base = { UserId: BOB, AutoApprove: true };
  const initial = rowOf(base);
  const r = rowOps(BOB, base, initial, { ...initial, quota: '12,5', autoApprove: false, access: 'on' });
  assert.deepEqual(r.ops, [
    { kind: 'override', userId: BOB, field: 'QuotaBytes', from: undefined, to: Math.round(12.5 * GIB) },
    { kind: 'override', userId: BOB, field: 'AutoApprove', from: true, to: false },
    { kind: 'override', userId: BOB, field: 'PluginAccess', from: undefined, to: true },
  ]);
  // Emptied: back to the default (null).
  assert.deepEqual(rowOps(EMMA, { UserId: EMMA, QuotaBytes: 300 * GIB }, { ...initial, quota: '300' }, { ...initial, quota: '' }).ops,
    [{ kind: 'override', userId: EMMA, field: 'QuotaBytes', from: 300 * GIB, to: undefined }]);
  const bad = rowOps(BOB, base, initial, { ...initial, quota: 'beaucoup', cap: '2.5' });
  assert.deepEqual(bad, { ops: [], errors: { quota: 'settings.errors.number', cap: 'settings.errors.integer' } });
});

test('users: the bulk edit fills the selected rows only (Web/admin.js:816-829); access cut is asked', () => {
  const rows = { [BOB]: rowOf(undefined), [EMMA]: rowOf(undefined), [CHLOE]: rowOf(undefined) };
  let next = applyBulk(rows, [BOB, EMMA], 'quota', '50');
  assert.equal(next[BOB]!.quota, '50');
  assert.equal(next[CHLOE]!.quota, '');
  next = applyBulk(next, [EMMA], 'canRequest', 'no');
  assert.equal(next[EMMA]!.canRequest, false);
  next = applyBulk(next, [BOB, CHLOE], 'access', 'off');
  assert.deepEqual(accessRemoved(rows, next), [BOB, CHLOE]);
  assert.deepEqual(accessRemoved(next, next), []);
});

test('groups: drafts, a new group as JellyCrowd stores it (buildGroupRecord), and the save’s operations', () => {
  setLang('fr');
  const groups = live().UserGroups;
  const initial = groups.map(groupDraftOf);
  assert.deepEqual(initial[0], {
    id: FAMILLE, isNew: false, name: 'Famille', quota: '', canRequest: 'no', autoApprove: '', cap: '', access: '', childMode: true, childMaxAge: '12',
    members: [CHLOE], libraryIds: [LIBRARIES[0]!.ItemId, LIBRARIES[1]!.ItemId],
  });
  assert.equal(initial[1]!.quota, '250');
  // Child mode off: its age goes back to 0, as JellyCrowd drops it.
  const drafts = [{ ...initial[0]!, childMode: false, members: [CHLOE, EMMA] }, { ...initial[1]!, cap: '', libraryIds: [] }];
  const r = groupOps(groups, initial, drafts);
  assert.deepEqual(r.ops, [
    { kind: 'groupSet', groupId: FAMILLE, field: 'ChildMode', from: true, to: undefined },
    { kind: 'groupSet', groupId: FAMILLE, field: 'ChildMaxAge', from: 12, to: 0 },
    { kind: 'groupMember', groupId: FAMILLE, userId: EMMA, member: true },
    { kind: 'groupSet', groupId: AMIS, field: 'MaxRequestsPerPeriod', from: 5, to: undefined },
    { kind: 'groupLibrary', groupId: AMIS, libraryId: LIBRARIES[0]!.ItemId, granted: false },
  ]);
  const created = { ...newGroupDraft('ab'.repeat(16)), name: 'Ados', childMode: true, childMaxAge: '16', canRequest: 'yes' as const };
  const withNew = groupOps(groups, initial, [...initial, created]);
  assert.deepEqual(withNew.ops, [{ kind: 'groupAdd', group: { Id: 'ab'.repeat(16), Name: 'Ados', Members: [], LibraryIds: [], CanRequest: true, ChildMode: true, ChildMaxAge: 16 } }]);
  assert.deepEqual(groupOps(groups, initial, [initial[1]!]).ops, [{ kind: 'groupRemove', groupId: FAMILLE }]);
  assert.deepEqual(groupOps(groups, initial, initial).ops, []);
  assert.deepEqual(groupOps(groups, initial, [{ ...initial[0]!, quota: 'x' }, initial[1]!]).errors, { [FAMILLE]: { quota: 'settings.errors.number' } });
});

test('groups: one group per member; access cut asked; new ids', () => {
  const initial = live().UserGroups.map(groupDraftOf);
  const moved = setMember(initial, FAMILLE, BOB, true);
  assert.deepEqual(moved[0]!.members, [CHLOE, BOB]);
  assert.deepEqual(moved[1]!.members, [DJAMEL]);
  assert.deepEqual(setMember(moved, FAMILLE, BOB, false)[0]!.members, [CHLOE]);
  assert.deepEqual(groupsRemovingAccess(initial, [{ ...initial[0]!, access: 'off' }, initial[1]!]).map((g) => g.id), [FAMILLE]);
  assert.match(newGroupId(), /^[0-9a-f]{32}$/);
});

test('conflictNames: settings by label, members and groups by name - never a value', () => {
  setLang('fr');
  assert.equal(conflictNames([{ key: 'RateLimitPerMinute' }, { key: 'TmdbApiKey' }]),
    `${t('settings.fields.RateLimitPerMinute' as Key)}, ${t('settings.fields.TmdbApiKey' as Key)}`);
  assert.equal(conflictNames([{ key: 'QuotaOverrides', userId: BOB, field: 'QuotaBytes' }], { member: () => 'Bob' }), 'Bob');
  assert.equal(conflictNames([{ key: 'UserGroups', groupId: AMIS }], { group: () => 'Amis' }), 'Amis');
});

// ---- the calls

interface Call { method: string; url: string; headers: Record<string, string>; body: unknown }

/** A fake server: a responder for the calls. */
function fakeServer(respond: (method: string, path: string, init: RequestInit | undefined) => Response | undefined = () => undefined) {
  const calls: Call[] = [];
  const state = { config: live() as unknown as Record<string, unknown> };
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace('https://tv.example', '').split('?')[0]!;
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    let body: unknown = init?.body;
    if (typeof body === 'string') body = JSON.parse(body);
    calls.push({ method: init?.method ?? 'GET', url, headers, body });
    const custom = respond(init?.method ?? 'GET', path, init);
    if (custom) return custom;
    return new Response('[]', { status: 200 });
  };
  const options = { baseUrl: 'https://tv.example', authorization: () => 'MediaBrowser Client="ViewLok", Token="tok"', fetchFn };
  const transport: SettingsTransport = { client: createJellyfinClient(options), raw: createRawHttp(options) };
  return { calls, state, transport };
}

const summary = (c: Call) => `${c.method} ${c.url.replace('https://tv.example', '')}`;

test('JellyCrowd’s admin endpoints: paths, methods, queries', async () => {
  const server = fakeServer((method, path) => {
    if (path.endsWith('/ApplyLibraryAccess')) return Response.json({ Applied: 2, Skipped: 0, Total: 2, Libraries: 1 });
    if (path === '/Library/VirtualFolders') return Response.json([...LIBRARIES, { Name: 'Sans id' }]);
    if (path === '/JellyCrowd/Logs') return Response.json([{ Id: '1', Timestamp: '2026-10-01T10:00:00Z', Level: 'info', Category: 'admin', User: 'Zoé', Message: 'm' }, { Id: '2', Timestamp: '', Level: 'info', Category: 'admin', User: 'alice', Message: 'x' }]);
    return undefined;
  });
  const result = await applyLibraryAccess(server.transport, AMIS);
  assert.deepEqual(result, { Applied: 2, Skipped: 0, Total: 2, Libraries: 1 });
  assert.deepEqual(await virtualFolders(server.transport), LIBRARIES.map((l) => ({ id: l.ItemId, name: l.Name })));
  await logs(server.transport, { term: ' dune ', category: 'request', level: '', user: 'Bob' });
  assert.deepEqual(await logUsers(server.transport), ['alice', 'Zoé']);
  assert.deepEqual(server.calls.map(summary), [
    `POST /JellyCrowd/Groups/${AMIS}/ApplyLibraryAccess`,
    'GET /Library/VirtualFolders',
    'GET /JellyCrowd/Logs?term=dune&category=request&user=Bob&limit=200',
    'GET /JellyCrowd/Logs?limit=500',
  ]);
  assert.equal(server.calls[0]!.body, undefined);
  assert.deepEqual(logsQuery({ term: '', category: '', level: 'error', user: '' }), { term: '', category: '', level: 'error', user: '', limit: 200 });
});

test('diagnostics: the server masked its secrets; what looks like one is masked too', async () => {
  const server = fakeServer((method, path) => (path === '/JellyCrowd/Diagnostics'
    ? Response.json([{ Name: 'Indexers', Status: 'warning', Detail: `failing at http://prowlarr:9696/api?apikey=${SECRETS.ProwlarrApiKey} and •••` }])
    : undefined));
  const rows = await diagnostics(server.transport);
  assert.equal(rows[0]!.Detail, 'failing at http://prowlarr:9696/api?apikey=••• and •••');
  assert.deepEqual(server.calls.map(summary), ['GET /JellyCrowd/Diagnostics'], 'never the configuration');
});

test('exportBackup: the file as the server writes it', async () => {
  const server = fakeServer((method, path) => (path === '/JellyCrowd/Diagnostics/Export' ? new Response('{\n  "requests": []\n}', { status: 200 }) : undefined));
  assert.deepEqual(await exportBackup(server.transport), { fileName: 'jellycrowd-backup.json', text: '{\n  "requests": []\n}' });
  assert.equal(server.calls[0]!.headers.authorization, 'MediaBrowser Client="ViewLok", Token="tok"');
});

test('tests: 204 is OK; a 400 gives ProblemDetails.detail, scrubbed; a 403 is the refusal', async () => {
  const server = fakeServer((method, path) => {
    if (path === '/JellyCrowd/Notifications/Test/discord') return new Response(null, { status: 204 });
    if (path === '/JellyCrowd/Notifications/Test/telegram') {
      return Response.json({ title: 'Bad Request', status: 400, detail: `401 (Unauthorized). POST https://api.telegram.org/bot•••/sendMessage?token=${SECRETS.TelegramBotToken}` }, { status: 400 });
    }
    if (path === '/JellyCrowd/Download/Test') return Response.json('No download backend is configured.', { status: 400 });
    if (path === '/JellyCrowd/Notifications/Test/slack') return new Response(null, { status: 403 });
    return undefined;
  });
  assert.deepEqual(await testNotification(server.transport, 'discord'), { ok: true });
  const telegram = await testNotification(server.transport, 'telegram');
  assert.deepEqual(telegram, { ok: false, detail: '401 (Unauthorized). POST https://api.telegram.org/bot•••/sendMessage?token=•••' }, 'the server masked its secrets, the app what looks like one');
  assert.deepEqual(await testDownload(server.transport), { ok: false, detail: 'No download backend is configured.' });
  await assert.rejects(testNotification(server.transport, 'slack'), (e) => e instanceof JellyfinError && e.status === 403);
  const posts = server.calls.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map(summary), [
    'POST /JellyCrowd/Notifications/Test/discord', 'POST /JellyCrowd/Notifications/Test/telegram', 'POST /JellyCrowd/Download/Test', 'POST /JellyCrowd/Notifications/Test/slack',
  ]);
  for (const p of posts) assert.equal(p.body, undefined);
});

test('servarrResources: the saved key taken by the server (Saved), or the typed one, in the body only', async () => {
  const server = fakeServer((method, path, init) => {
    if (path !== '/JellyCrowd/Download/Servarr/Resources') return undefined;
    const dto = JSON.parse(String(init!.body)) as { ApiKey?: string };
    return dto.ApiKey === 'wrong'
      ? Response.json({ detail: `Radarr answered 401 for key ${dto.ApiKey}` }, { status: 400 })
      : Response.json({ RootFolders: [{ Id: 1, Name: '/data/films' }], QualityProfiles: [{ Id: 4, Name: 'K.tv' }], LanguageProfiles: [] });
  });
  const ok = await servarrResources(server.transport, 'radarr', ' http://radarr:7878 ', { mode: 'keep' });
  assert.ok(ok.ok);
  const post = server.calls.find((c) => c.method === 'POST')!;
  assert.equal(summary(post), 'POST /JellyCrowd/Download/Servarr/Resources');
  assert.deepEqual(post.body, { Service: 'radarr', Url: 'http://radarr:7878', Saved: true });
  assert.equal(server.calls.length, 1, 'never the configuration');
  await servarrResources(server.transport, 'sonarr', 'http://sonarr:8989', { mode: 'replace', value: ' typed-key ' });
  assert.deepEqual(server.calls.filter((c) => c.method === 'POST')[1]!.body, { Service: 'sonarr', Url: 'http://sonarr:8989', ApiKey: 'typed-key' });
  const bad = await servarrResources(server.transport, 'radarr', 'http://radarr:7878', { mode: 'replace', value: 'wrong' });
  assert.deepEqual(bad, { ok: false, detail: 'Radarr answered 401 for key •••' });
  await servarrResources(server.transport, 'radarr', 'http://radarr:7878', { mode: 'clear' });
  assert.deepEqual(server.calls.filter((c) => c.method === 'POST')[3]!.body, { Service: 'radarr', Url: 'http://radarr:7878', ApiKey: '' }, 'a cleared key is none');
});

test('uploadBrandingImage: multipart "file" with the session’s header; the stored URL', async () => {
  const server = fakeServer((method, path) => (path === '/JellyCrowd/Branding/Upload' ? Response.json({ Url: 'JellyCrowd/Branding/Image/abc.png' }) : undefined));
  const url = await uploadBrandingImage(server.transport, new Blob(['png'], { type: 'image/png' }), 'logo.png');
  assert.equal(url, 'JellyCrowd/Branding/Image/abc.png');
  const call = server.calls[0]!;
  assert.equal(summary(call), 'POST /JellyCrowd/Branding/Upload');
  assert.ok(call.body instanceof FormData);
  assert.equal(((call.body as FormData).get('file') as File).name, 'logo.png');
  assert.equal(call.headers['content-type'], undefined, 'the browser sets the multipart boundary');
  assert.equal(brandingFileProblem('logo.PNG', 1000), null);
  assert.equal(brandingFileProblem('logo.bmp', 1000), 'type');
  assert.equal(brandingFileProblem('logo.png', 9 * 1024 * 1024), 'size');
});

test('scrubSecrets: known values, and what looks like a token', () => {
  assert.equal(scrubSecrets('key e2e-sonarr-api-key-0002 used', ['e2e-sonarr-api-key-0002']), 'key ••• used');
  assert.equal(scrubSecrets('https://discord.com/api/webhooks/1234/abcDEF_-x failed'), 'https://discord.com/api/webhooks/1234/••• failed');
  assert.equal(scrubSecrets('https://hooks.slack.com/services/T0/B0/xyz down'), 'https://hooks.slack.com/services/••• down');
  assert.equal(scrubSecrets('GET /api?apikey=abc123&x=1'), 'GET /api?apikey=•••&x=1');
  assert.equal(scrubSecrets('failing (http://p/api?apikey=k-3).', ['k-3']), 'failing (http://p/api?apikey=•••).');
  assert.equal(scrubSecrets('http://user:pass@host/'), 'http://•••@host/');
  assert.equal(scrubSecrets('bot 987654321:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123 refused'), 'bot ••• refused');
});
