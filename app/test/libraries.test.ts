import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionSections, orderedPlugins, type AvailableOptions } from '@/lib/jellyfin/server/libraries';
import { delimitersIn, delimitersOut, imageOptionsOf, moved, newLibraryOptions, pluginLists, withPluginLists } from '@/lib/jellyfin/server/libraryOptions';
import { applyChanges, draftOf, planForm } from '@/lib/jellyfin/server/form';

const available: AvailableOptions = {
  MetadataSavers: [{ Name: 'Nfo', DefaultEnabled: false }],
  MetadataReaders: [{ Name: 'Nfo', DefaultEnabled: true }, { Name: 'Other', DefaultEnabled: true }],
  SubtitleFetchers: [{ Name: 'Open Subtitles', DefaultEnabled: true }, { Name: 'Podnapisi', DefaultEnabled: true }],
  LyricFetchers: [],
  MediaSegmentProviders: [{ Name: 'Chapters', DefaultEnabled: true }],
  TypeOptions: [{
    Type: 'Movie',
    MetadataFetchers: [{ Name: 'TMDb', DefaultEnabled: true }, { Name: 'OMDb', DefaultEnabled: false }],
    ImageFetchers: [{ Name: 'TMDb', DefaultEnabled: true }],
    SimilarItemProviders: [],
    SupportedImageTypes: ['Primary', 'Backdrop'],
    DefaultImageOptions: [{ Type: 'Backdrop', Limit: 1, MinWidth: 1280 }],
  }],
};

test('what a kind of library shows, as jellyfin-web\'s editor (setContentType)', () => {
  assert.equal(optionSections('tvshows').series, true);
  assert.equal(optionSections('movies').series, false);
  assert.equal(optionSections('music').chapters, false);
  assert.equal(optionSections('').chapters, true, 'mixed: chapters too');
  assert.equal(optionSections('books').embeddedTitles, false);
  assert.equal(optionSections('movies').collections, true);
});

test('plugins in the library\'s order, those not in it first (jellyfin-web\'s indexOf)', () => {
  const plugins = [{ Name: 'A' }, { Name: 'B' }, { Name: 'C' }];
  assert.deepEqual(orderedPlugins(plugins, ['C', 'A']).map((p) => p.Name), ['B', 'C', 'A']);
  assert.deepEqual(orderedPlugins(plugins, undefined).map((p) => p.Name), ['A', 'B', 'C']);
});

test('a new library: the editor\'s ticked boxes, the server\'s default plugins', () => {
  const o = newLibraryOptions(available);
  assert.equal(o.Enabled, true);
  assert.equal(o.SaveSubtitlesWithMedia, true);
  assert.deepEqual(o.MetadataSavers, []);
  const lists = pluginLists(o, available);
  assert.deepEqual(lists.map((l) => l.id), ['readers', 'savers', 'metadata:Movie', 'images:Movie', 'subtitles', 'segments']);
  assert.deepEqual(lists.find((l) => l.id === 'metadata:Movie')!.items, [{ name: 'TMDb', enabled: true }, { name: 'OMDb', enabled: false }]);
});

test('the lists written back: ticked and order per type, disabled fetchers, image options; other types kept', () => {
  const options = { ...newLibraryOptions(available), TypeOptions: [{ Type: 'Series', MetadataFetchers: ['X'] }] };
  let lists = pluginLists(options, available);
  const meta = lists.find((l) => l.id === 'metadata:Movie')!;
  lists = lists.map((l) => (l.id === meta.id ? moved({ ...l, items: l.items.map((i) => ({ ...i, enabled: true })) }, 1, -1) : l));
  lists = lists.map((l) => (l.id === 'subtitles' ? { ...l, items: l.items.map((i) => (i.name === 'Podnapisi' ? { ...i, enabled: false } : i)) } : l));
  const images = { ...imageOptionsOf(options, available), Movie: [{ Type: 'Backdrop', Limit: 4, MinWidth: 1920 }] };
  const out = withPluginLists(options, lists, images, available);
  assert.deepEqual(out.DisabledSubtitleFetchers, ['Podnapisi']);
  assert.deepEqual(out.SubtitleFetcherOrder, ['Open Subtitles', 'Podnapisi']);
  assert.deepEqual(out.TypeOptions, [
    { Type: 'Series', MetadataFetchers: ['X'] },
    { Type: 'Movie', MetadataFetchers: ['OMDb', 'TMDb'], MetadataFetcherOrder: ['OMDb', 'TMDb'], ImageFetchers: ['TMDb'], ImageFetcherOrder: ['TMDb'],
      SimilarItemProviders: [], SimilarItemProviderOrder: [], ImageOptions: [{ Type: 'Backdrop', Limit: 4, MinWidth: 1920 }] },
  ]);
});

test('tag delimiters: typed as one text, kept as single characters', () => {
  const o = delimitersIn({ CustomTagDelimiters: ['/', '|', ';'] });
  assert.equal(o.CustomTagDelimiters, '/|;');
  assert.deepEqual(delimitersOut({ CustomTagDelimiters: '/;' }).CustomTagDelimiters, ['/', ';']);
});

test('a "yes or no" shown as two choices (the date added)', () => {
  const groups = [{ id: 'g', fields: [{ key: 'metadata.UseFileCreationTimeForDateAdded', kind: 'select' as const, bool: true, label: 'server.libraries.display.dateAdded' as const }] }];
  const config = { metadata: { UseFileCreationTimeForDateAdded: false } };
  const d = draftOf(groups, config);
  assert.equal(d['metadata.UseFileCreationTimeForDateAdded'], 'false');
  d['metadata.UseFileCreationTimeForDateAdded'] = 'true';
  const plan = planForm(groups, config, d);
  assert.deepEqual(plan.changes, { 'metadata.UseFileCreationTimeForDateAdded': true });
  assert.deepEqual(applyChanges(config, plan.changes), { metadata: { UseFileCreationTimeForDateAdded: true } });
});
