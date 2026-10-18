// Extensions (lib/jellyfin/server/plugins.ts, 21/10/2026): the installed plugins and the catalogue as one list, as
// jellyfin-web 12.1's usePluginDetails; and the form's new cases for Lecture and Réseau (lib/jellyfin/server/form.ts).

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { draftOf, planForm, type FieldGroup } from '../src/lib/jellyfin/server/form';
import { compareVersions, pluginDetails, type PackageInfo, type PluginInfo } from '../src/lib/jellyfin/server/plugins';

const TMDB = 'b8715ed1-6c47-4528-9ad3-f72deb539cd4';
const plugins: PluginInfo[] = [
  { Id: TMDB, Name: 'TMDb', Version: '12.1.0.0', Status: 'Active', HasImage: true, CanUninstall: false },
  { Id: 'aaaa', Name: 'Open Subtitles', Version: '24.0.0.0', Status: 'Active', CanUninstall: true },
  { Id: 'bbbb', Name: 'Crowd', Version: '1.0.0.0', Status: 'Superseded', CanUninstall: true },
  { Id: 'bbbb', Name: 'Crowd', Version: '1.1.0.0', Status: 'Restart', CanUninstall: true },
  { Id: 'cccc', Name: 'Reports', Version: '19.0.0.0', Status: 'Disabled', CanUninstall: true },
];
const packages: PackageInfo[] = [
  { guid: 'aaaa', name: 'Open Subtitles', category: 'Subtitles', owner: 'jellyfin', versions: [
    { version: '24.0.0.0', repositoryName: 'Jellyfin Stable', repositoryUrl: 'https://repo.jellyfin.org/files/plugin/manifest.json' },
    { version: '25.0.0.0', changelog: 'Faster.', repositoryName: 'Jellyfin Stable', repositoryUrl: 'https://repo.jellyfin.org/files/plugin/manifest.json' },
  ] },
  { guid: 'dddd', name: 'Anime', category: 'anime', owner: 'someone', versions: [{ version: '2.0.0.0', repositoryUrl: 'https://example.org/manifest.json' }] },
  { guid: 'cccc', name: 'Reports', category: 'Administration', versions: [{ version: '19.0.0.0' }] },
];

test('versions compared part by part', () => {
  assert.ok(compareVersions('1.2.10.0', '1.2.9.0') > 0);
  assert.equal(compareVersions('1.0', '1.0.0.0'), 0);
});

test('installed and offered as one list, by name: state, update, category, bundled ones, settings page', () => {
  const list = pluginDetails(plugins, packages, [{ Name: 'OpenSubtitles', PluginId: 'aaaa' }]);
  assert.deepEqual(list.map((p) => p.name), ['Anime', 'Crowd', 'Open Subtitles', 'Reports', 'TMDb']);
  const subs = list.find((p) => p.name === 'Open Subtitles')!;
  assert.deepEqual([subs.status, subs.version?.version, subs.update?.version, subs.category, subs.settingsPage], ['Active', '24.0.0.0', '25.0.0.0', 'Subtitles', 'OpenSubtitles']);
  assert.deepEqual(subs.versions.map((v) => v.version), ['25.0.0.0', '24.0.0.0'], 'newest first');
  // Only in the catalogue: not installed, its newest version, its category whatever its case.
  const anime = list.find((p) => p.name === 'Anime')!;
  assert.deepEqual([anime.status, anime.enabled, anime.version?.version, anime.category], [null, false, '2.0.0.0', 'Anime']);
  // An update waiting for a restart: that one, not the version it replaces.
  const crowd = list.find((p) => p.name === 'Crowd')!;
  assert.deepEqual([crowd.status, crowd.version?.version, crowd.category], ['Restart', '1.1.0.0', 'Other']);
  // Bundled with Jellyfin: no repository lists it, jellyfin-web's category.
  const tmdb = list.find((p) => p.name === 'TMDb')!;
  assert.deepEqual([tmdb.category, tmdb.hasImage, tmdb.canUninstall, tmdb.versions.length], ['MoviesAndShows', true, false, 0]);
  assert.equal(list.find((p) => p.name === 'Reports')!.enabled, false);
});

test('the form: a list of numbers, an optional number, a field shown only', () => {
  const groups: FieldGroup[] = [{ id: 'g', fields: [
    { key: 'T.Widths', kind: 'list', separator: 'comma', numeric: true, label: 'server.trickplay.widths' },
    { key: 'Param', kind: 'number', min: 0, empty: null, label: 'server.transcoding.param' },
    { key: 'FFmpeg', kind: 'readonly', label: 'server.transcoding.ffmpeg' },
  ] }];
  const config = { T: { Widths: [320] }, Param: null, FFmpeg: '/usr/lib/jellyfin-ffmpeg/ffmpeg' };
  const draft = draftOf(groups, config);
  assert.deepEqual(draft, { 'T.Widths': '320', Param: '', FFmpeg: '/usr/lib/jellyfin-ffmpeg/ffmpeg' });
  assert.deepEqual(planForm(groups, config, { ...draft, 'T.Widths': '320, 640', Param: '1,5', FFmpeg: 'changed' }).changes, { 'T.Widths': [320, 640], Param: 1.5 });
  assert.deepEqual(planForm(groups, config, { ...draft, 'T.Widths': '320, big' }).errors, { 'T.Widths': true });
  assert.deepEqual(planForm(groups, { ...config, Param: 2 }, { ...draft, Param: '' }).changes, { Param: null }, 'blank: no value');
  // A field the configuration does not have, left as it shows: no change, no error.
  const more: FieldGroup[] = [{ id: 'm', fields: [{ key: 'Missing', kind: 'check', label: 'server.transcoding.nvdec' }, { key: 'Gone', kind: 'int', min: 1, label: 'server.trickplay.interval' }] }];
  const plan = planForm(more, {}, draftOf(more, {}));
  assert.deepEqual([plan.changes, plan.errors], [{}, {}]);
  assert.deepEqual(planForm(more, {}, { Missing: true, Gone: '' }).changes, { Missing: true });
});
