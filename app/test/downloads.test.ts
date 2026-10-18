// « Télécharger » (lib/downloads.ts, 20/10/2026): which items have the button, and the link's full address on
// ViewLok's server as the site and the native app reach it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadable, downloadUrl } from '@/lib/downloads';

test('a film, an episode or a video that is there; not a series, a season, a missing episode, music', () => {
  assert.ok(downloadable({ Type: 'Movie', MediaType: 'Video', IsFolder: false, LocationType: 'FileSystem' }));
  assert.ok(downloadable({ Type: 'Episode', MediaType: 'Video', IsFolder: false }));
  assert.ok(downloadable({ Type: 'Video', MediaType: 'Video', IsFolder: false }));
  assert.ok(!downloadable({ Type: 'Episode', MediaType: 'Video', IsFolder: false, LocationType: 'Virtual' }), 'a missing episode');
  assert.ok(!downloadable({ Type: 'Series', IsFolder: true }));
  assert.ok(!downloadable({ Type: 'Season', IsFolder: true }));
  assert.ok(!downloadable({ Type: 'Audio', MediaType: 'Audio', IsFolder: false }));
  assert.ok(!downloadable({ Type: 'TvChannel', MediaType: 'Video', IsFolder: false }));
});

test("the link: the site's own address before the gateway's path, the native app's full address as it is", () => {
  assert.equal(downloadUrl('Downloads/File/abc', '/lokview-api', 'https://jellyfin.example'), 'https://jellyfin.example/lokview-api/Downloads/File/abc');
  assert.equal(downloadUrl('/Downloads/File/abc', 'https://app.example/lokview-api/', ''), 'https://app.example/lokview-api/Downloads/File/abc');
});
