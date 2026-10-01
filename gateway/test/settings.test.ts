// ViewLok's settings: JellyCrowd's "LV" settings with JellyCrowd's defaults, checked on
// write, secrets never shown.
//
// Run with: npm test

import { openDb } from '../src/db.js';
import { DEFINITIONS, defaultSettings, SECRET_KEYS, SettingsError, SettingsStore } from '../src/settings.js';
import { assert, run, test } from './helpers/harness.js';

const GiB = 1024 ** 3;
const store = () => new SettingsStore(openDb(':memory:'), () => new Date('2026-10-02T00:00:00Z'));

test('every LV setting of the survey, once each (123 = 167 - 21 JC - 20 without object - 3 data lists), plus the 3 of step 2, the 2 of step 3, the 2 of step 4 and the 2 of the deletions and the 2 of the keeping time, less the 4 of the webhook and script backends, the 4 of the packs, plus the 2 of the feedback link and the one of the tips; the bricks define their own', () => {
  const keys = DEFINITIONS.map((d) => d.key);
  assert.equal(new Set(keys).size, keys.length, 'no key twice');
  assert.equal(keys.length, 149, 'and 4 of the storage (09/12/2026) and of the series (11/12/2026)');
  assert.deepEqual([defaultSettings().MediaKeepMinDays, defaultSettings().MediaKeepMaxDays], [30, 365], 'unused since 11/12/2026, kept for an older app');
  assert.deepEqual([defaultSettings().MediaExpiryDays, defaultSettings().SeriesExpiryDays], [0, 0], 'nothing lapses until an administrator says so (15/12/2026)');
  for (const k of ['DownloadWebhookUrl', 'DownloadWebhookHeaders', 'ScriptPath', 'ScriptArguments']) assert.ok(!keys.includes(k), `${k}: not ported (decided 02/10)`);
  for (const k of ['RadarrChildRootFolderPath', 'SonarrChildRootFolderPath']) assert.equal(defaultSettings()[k], '', `${k} (step 4): empty, the usual folder`);
  for (const k of ['HiddenFromUsers', 'BrandingEnabled', 'BrandingDrawerLinks']) assert.ok(keys.includes(k), `${k} (step 2)`);
  for (const k of ['DeletionTaskIntervalMinutes', 'ChildLibraryId']) assert.ok(keys.includes(k), `${k} (step 3)`);
  assert.equal(defaultSettings().DeletionTaskIntervalMinutes, 60, "JellyCrowd's hourly trigger");
  assert.deepEqual(defaultSettings().UnownedCleanupLibraryIds, [], 'the unowned cleanup: off until the changeover');
  assert.equal(defaultSettings().ExpiryWarningDays, 7, 'the notice before a lapse (decided 03/10)');
  assert.equal(defaultSettings().DownloadsPerDay, 10, 'ten files a day (decided 20/10)');
  assert.equal(defaultSettings().DownloadSpeedMBps, 10, '10 MB/s (decided 20/10)');
  assert.deepEqual([defaultSettings().PlaylistsEnabled, defaultSettings().CollectionsEnabled], [false, false], 'playlists and collections: off (decided 21/10)');
  assert.deepEqual([defaultSettings().FeedbackLinkEnabled, defaultSettings().FeedbackLinkUrl], [false, ''], 'the feedback link (09/12/2026): none, a brick\'s form if any');
  assert.deepEqual([defaultSettings().PackFallbackEnabled, defaultSettings().TorrentClientUrl], [true, ''], 'the packs (28/10/2026): on, inert until the torrent client is set');
  assert.deepEqual([defaultSettings().SubtitleTranslationEnabled, defaultSettings().OllamaUrl, defaultSettings().OllamaModel],
    [false, '', 'qwen3.5:4b'], 'subtitles translated live (17/11/2026): off, no Ollama server');
});

test("JellyCrowd's defaults (PluginConfiguration.cs:24-173)", () => {
  const d = defaultSettings();
  assert.equal(d.DefaultUserQuotaBytes, 50 * GiB);
  assert.equal(d.EstimatedMovieSizeBytes, 5 * GiB);
  assert.equal(d.EstimatedEpisodeSizeBytes, 1 * GiB);
  assert.equal(d.RequireApproval, true);
  assert.equal(d.RequestPeriod, 'Week');
  assert.equal(d.MediaExpiryDays, 0, 'never (JellyCrowd: 90)');
  assert.equal(d.ChildMediaExpiryDays, 0);
  assert.equal(d.DeletionRetentionHours, 24);
  assert.equal(d.RemoveEmptySeries, false, 'JellyCrowd: true; nothing of an existing library goes by itself (15/12/2026)');
  assert.equal(d.PartialAvailabilityGraceHours, 48);
  assert.equal(d.AutoNextSeasonEpisodesLeft, 2);
  assert.equal(d.RateLimitPerMinute, 120);
  assert.equal(d.RateLimitGetPerMinute, 600);
  assert.equal(d.Language, 'auto');
  assert.equal(d.AnnouncementLevel, 'green');
  assert.equal(d.DownloadBackend, 'none');
  assert.equal(d.SonarrLanguageProfileId, 1);
  assert.equal(d.SmtpPort, 587);
  assert.equal(d.EmailNotifyCreated, true);
  assert.equal(d.EmailNotifyApproved, false);
  assert.equal(d.DiscordColorAvailable, '#10B981');
  assert.equal(d.StatsEnabled, true);
  assert.equal(d.LocalIntrosFolderName, 'intros');
  assert.equal(d.LastReportReminderUtc, null);
  assert.deepEqual(d.AutoApproveGenres, []);
  // JellyCrowd's own (segments) and those without object are not ViewLok settings.
  for (const k of ['SkipIntroEnabled', 'SegmentHwAccel', 'BrandingLogoUrl', 'GuideLinkUrl', 'LocalIntrosWebOnly', 'QuotaOverrides']) {
    assert.ok(!(k in d), `${k} is not a ViewLok setting`);
  }
  // Step 2: config mode and the drawer links, with JellyCrowd's defaults (PluginConfiguration.cs:42, 83, 648).
  assert.equal(d.HiddenFromUsers, false);
  assert.equal(d.BrandingEnabled, false);
  assert.deepEqual(d.BrandingDrawerLinks, []);
});

test('drawer links: stored as posted, each field in its type', () => {
  const s = store();
  s.update({ BrandingDrawerLinks: [{ Name: 'Wiki', Url: 'https://wiki.example', Icon: 'book', NewTab: true }, { Name: 'Aide', Url: 'https://aide.example' }] });
  assert.deepEqual(s.get('BrandingDrawerLinks'), [
    { Name: 'Wiki', Url: 'https://wiki.example', Icon: 'book', NewTab: true },
    { Name: 'Aide', Url: 'https://aide.example', Icon: '', NewTab: false },
  ]);
  assert.throws(() => s.update({ BrandingDrawerLinks: [{ Name: 1 }] }), SettingsError);
  assert.throws(() => s.update({ BrandingDrawerLinks: 'x' }), SettingsError);
});

test('admin view: each secret redacted with a fingerprint that tells a change, never the value', () => {
  const s = store();
  const fp = (v: string) => `fp-${v.length}`;
  assert.deepEqual(s.adminView(fp).TmdbApiKey, { redacted: true, set: false, fingerprint: '' });
  s.update({ TmdbApiKey: 'abcdef' });
  assert.deepEqual(s.adminView(fp).TmdbApiKey, { redacted: true, set: true, fingerprint: 'fp-6' });
  assert.equal(s.adminView(fp).MediaExpiryDays, 0);
});

test('a write keeps the other settings and reports what changed', () => {
  const s = store();
  assert.deepEqual(s.update({ MediaExpiryDays: 60, RequireApproval: true }), ['MediaExpiryDays']);
  assert.equal(s.get('MediaExpiryDays'), 60);
  assert.equal(s.get('RequireApproval'), true);
  assert.equal(s.all().DeletionRetentionHours, 24);
  assert.deepEqual(s.update({ MediaExpiryDays: 60 }), [], 'same value: no change');
});

test('wrong values are refused, all or nothing, without echoing them', () => {
  const s = store();
  try {
    s.update({ MediaExpiryDays: 7, RequireApproval: 'yes', AutoNextSeasonEpisodesLeft: 11, TmdbApiKey: 42, Nope: 1, DefaultUserQuotaBytes: -1 });
    assert.fail('should throw');
  } catch (err) {
    assert.ok(err instanceof SettingsError);
    assert.equal(err.problems.length, 5);
    assert.ok(!err.message.includes('42'), 'a value is never echoed');
  }
  assert.equal(s.get('MediaExpiryDays'), 0, 'nothing written');
  assert.throws(() => s.update({ RequestPeriod: 'Year' }), SettingsError);
  assert.throws(() => s.update({ DownloadBackend: 'torrent' }), SettingsError);
});

test('announcement: level lowercased, anything unknown stored as green; groups without duplicates nor empty ids', () => {
  const s = store();
  s.update({ AnnouncementLevel: 'RED' });
  assert.equal(s.get('AnnouncementLevel'), 'red');
  s.update({ AnnouncementLevel: 'purple' });
  assert.equal(s.get('AnnouncementLevel'), 'green');
  s.update({ AnnouncementGroupIds: ['A1994160-4EA2-4D81-BD3C-FFE825700D98', 'a19941604ea24d81bd3cffe825700d98', '00000000-0000-0000-0000-000000000000'] });
  assert.deepEqual(s.get('AnnouncementGroupIds'), ['a19941604ea24d81bd3cffe825700d98']);
  assert.throws(() => s.update({ AnnouncementGroupIds: ['not-a-guid'] }), SettingsError);
});

test('secrets: stored, never shown, cleared with ""', () => {
  const s = store();
  assert.deepEqual([...SECRET_KEYS].sort(), [
    'DiscordWebhookUrl', 'GotifyToken', 'NotifyWebhookUrl', 'NtfyToken', 'NtfyTopic',
    'ProwlarrApiKey', 'PushoverToken', 'PushoverUser', 'RadarrApiKey', 'SlackWebhookUrl', 'SmtpPassword', 'SonarrApiKey', 'TelegramBotToken', 'TmdbApiKey',
    'TorrentClientPassword',
  ]);
  s.update({ TmdbApiKey: 'tmdb-secret-value', SonarrApiKey: 'sonarr-secret-value' });
  assert.equal(s.get('TmdbApiKey'), 'tmdb-secret-value', 'the server reads it');
  const view = s.publicView();
  assert.deepEqual(view.TmdbApiKey, { secret: true, set: true });
  assert.deepEqual(view.RadarrApiKey, { secret: true, set: false });
  assert.ok(!JSON.stringify(view).includes('secret-value'));
  assert.equal(view.SonarrUrl, '', 'other settings shown as they are');
  s.update({ TmdbApiKey: '' });
  assert.deepEqual(s.publicView().TmdbApiKey, { secret: true, set: false });
});

test('internal state (LastReportReminderUtc) is not a setting one can write, except internally', () => {
  const s = store();
  assert.throws(() => s.update({ LastReportReminderUtc: '2026-10-01T00:00:00Z' }), SettingsError);
  s.update({ LastReportReminderUtc: '2026-10-01T00:00:00Z' }, { internal: true });
  assert.equal(s.get('LastReportReminderUtc'), '2026-10-01T00:00:00.000Z');
});

await run();
