// The rest of jellyfin-web's player (asked 20/10/2026): the pictures over the position bar (lib/playback/trickplay.ts),
// « Statistiques de lecture » (lib/playback/stats.ts) and the play queue (lib/playback/queue.ts).

import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import type { BaseItem, MediaSourceInfo } from '@/lib/jellyfin/types';
import { bitrateText, playbackStats, reasonText, sessionFor } from '@/lib/playback/stats';
import { trickplayPlan, trickplaySpot, trickplayTilePath, trickplayTiles } from '@/lib/playback/trickplay';
import { fromHere, makeQueue, QUEUE_MAX, queueNeighbours, readQueue, shuffled } from '@/lib/playback/queue';
import { playerHref } from '@/lib/routes';
import { memoryStore } from '@/lib/storage';

beforeEach(() => setLang('fr'));

const info = (width: number, height: number) => ({ Width: width, Height: height, TileWidth: 10, TileHeight: 10, ThumbnailCount: 793, Interval: 10000, Bandwidth: 6662 });
const film = { Id: 'film1', Trickplay: { '7a48e197cf020c8e17628a05adc3bf33': { 320: info(320, 180), 160: info(160, 90) } } } as unknown as BaseItem;

test('trickplay: the source\'s pictures (dashes and case aside), the widest within the limit, none without them', () => {
  const plan = trickplayPlan(film, '7A48E197-CF02-0C8E-1762-8A05ADC3BF33');
  assert.deepEqual(plan, { itemId: 'film1', mediaSourceId: '7a48e197cf020c8e17628a05adc3bf33', width: 320, height: 180, columns: 10, rows: 10, count: 793, intervalMs: 10000 });
  assert.equal(trickplayPlan(film, 'another source')?.width, 320, 'a source without its own: the first one\'s');
  assert.equal(trickplayPlan(film, null, 200)?.width, 160);
  assert.equal(trickplayPlan(film, null, 100)?.width, 160, 'none narrow enough: the narrowest');
  assert.equal(trickplayPlan({ Id: 'x' }, null), null);
  assert.equal(trickplayPlan({ Id: 'x', Trickplay: { s: { 320: { ...info(320, 180), ThumbnailCount: 0 } } } } as unknown as BaseItem, null), null);
  assert.equal(trickplayPlan(null, null), null);
});

test('trickplay: which tile and where in it, as jellyfin-web; the last picture past the end', () => {
  const plan = trickplayPlan(film, null)!;
  assert.deepEqual(trickplaySpot(plan, 0), { tile: 0, x: 0, y: 0 });
  assert.deepEqual(trickplaySpot(plan, 9.9), { tile: 0, x: 0, y: 0 });
  assert.deepEqual(trickplaySpot(plan, 10), { tile: 0, x: 320, y: 0 });
  // Picture 123: tile 1, its 23rd (row 2, column 3).
  assert.deepEqual(trickplaySpot(plan, 1230), { tile: 1, x: 960, y: 360 });
  assert.deepEqual(trickplaySpot(plan, 1e9), { tile: 7, x: 640, y: 1620 }, 'picture 792');
  assert.deepEqual(trickplaySpot(plan, -5), { tile: 0, x: 0, y: 0 });
  assert.equal(trickplayTiles(plan), 8);
  assert.equal(trickplayTilePath(plan, 3), '/Videos/film1/Trickplay/320/3.jpg?mediaSourceId=7a48e197cf020c8e17628a05adc3bf33');
});

const source = {
  Id: 's1', Container: 'mkv', Bitrate: 12_400_000, Size: 4_200_000_000,
  MediaStreams: [
    { Index: 0, Type: 'Video', Codec: 'hevc', Profile: 'Main 10', Width: 3840, Height: 2160, VideoRangeType: 'HDR10', ReferenceFrameRate: 23.976, BitRate: 11_000_000 },
    { Index: 1, Type: 'Audio', Codec: 'eac3', ChannelLayout: '5.1', SampleRate: 48000, BitRate: 640_000, Language: 'fre' },
    { Index: 2, Type: 'Audio', Codec: 'aac', Channels: 2, Language: 'eng' },
    { Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsExternal: true },
  ],
} as unknown as MediaSourceInfo;

test('stats: how it plays, what the server converts and why, what the file is', () => {
  const sections = playbackStats({
    method: 'Transcode', delivery: 'hls', source, audio: 1, subtitle: 3,
    session: { TranscodingInfo: { VideoCodec: 'h264', AudioCodec: 'aac', IsVideoDirect: false, IsAudioDirect: false, Width: 1920, Height: 1080, AudioChannels: 2,
      Container: 'ts', Bitrate: 8_400_000, CompletionPercentage: 37.25, Framerate: 48, TranscodeReasons: ['VideoCodecNotSupported', 'SomethingNew'] } },
    player: { width: 1440, height: 810 }, picture: { width: 1920, height: 1080 }, frames: { dropped: 3, total: 12345 }, ahead: 24.4,
  });
  assert.deepEqual(sections.map((s) => s.key), ['playback', 'conversion', 'original']);
  const rows = (key: string) => Object.fromEntries(sections.find((s) => s.key === key)!.rows.map((r) => [r.label, r.value]));
  const nb = (s: string) => s.replace(/[  ]/g, ' ');
  const playback = rows('playback');
  assert.equal(playback['Méthode'], 'Conversion');
  assert.equal(playback['Arrivée'], 'Flux HLS');
  assert.equal(nb(playback['Taille du lecteur']!), '1 440 × 810');
  assert.equal(nb(playback['Images perdues']!), '3 sur 12 345');
  assert.equal(playback['Déjà chargé'], '24 s');
  const conversion = sections.find((s) => s.key === 'conversion')!;
  assert.equal(conversion.title, 'Conversion par le serveur');
  assert.deepEqual(conversion.rows.map((r) => [r.label, nb(r.value)]), [
    ['Vidéo', 'H264 · 1 920 × 1 080'], ['Audio', 'AAC · 2 canaux'], ['Conteneur', 'ts'], ['Débit', '8,4 Mb/s'], ['Avancement', '37,3 % · 48 im/s'],
    ['Raison', 'Format vidéo non lu par cet appareil'], ['Raison', 'SomethingNew'],
  ]);
  const original = rows('original');
  assert.equal(nb(original['Fichier']!), 'mkv · 4,2 Go · 12,4 Mb/s');
  assert.equal(nb(original['Vidéo']!), 'HEVC · Main 10 · 3 840 × 2 160 · HDR10 · 23,976 im/s · 11 Mb/s');
  assert.equal(original['Audio'], 'EAC3 · 5.1 · 48 kHz · 640 kb/s · fre', 'the track playing');
  assert.equal(original['Sous-titres'], 'SUBRIP · fre · à part');
});

test('stats: played as it is, no conversion section; before PlaybackInfo, the method unknown', () => {
  const direct = playbackStats({ method: 'DirectPlay', delivery: 'file', source, audio: 2, subtitle: -1, session: { TranscodingInfo: null } });
  assert.deepEqual(direct.map((s) => s.key), ['playback', 'original']);
  assert.equal(direct[0]!.rows[0]!.value, 'Lecture directe');
  // Only a change of container: "Préparation", the streams "tel quel".
  const remux = playbackStats({ method: 'DirectStream', delivery: 'hls', source: null, audio: null, subtitle: -1,
    session: { TranscodingInfo: { VideoCodec: 'hevc', AudioCodec: 'aac', IsVideoDirect: true, IsAudioDirect: true, Container: 'mp4' } } });
  assert.equal(remux[1]!.title, 'Préparation par le serveur');
  assert.deepEqual(remux[1]!.rows.slice(0, 2).map((r) => r.value), ['HEVC (tel quel)', 'AAC (tel quel)']);
  assert.equal(playbackStats({ method: null, delivery: null, source: null, audio: null, subtitle: -1, session: null })[0]!.rows[0]!.value, 'Inconnue');
  assert.equal(bitrateText(640_000), '640 kb/s');
  assert.equal(reasonText('AudioIsExternal'), 'Piste audio dans un fichier à part');
});

test('stats: this device\'s session, the one playing the video first', () => {
  const sessions = [
    { Id: 'a', DeviceId: 'other', NowPlayingItem: { Id: 'film1' } },
    { Id: 'b', DeviceId: 'me', NowPlayingItem: { Id: 'old' } },
    { Id: 'c', DeviceId: 'me', NowPlayingItem: { Id: 'FILM1' } },
  ];
  assert.equal(sessionFor(sessions, 'me', 'film1')?.Id, 'c');
  assert.equal(sessionFor(sessions, 'me', 'none')?.Id, 'b');
  assert.equal(sessionFor(sessions, 'nobody', 'film1'), null);
});

test('the play queue: kept in the tab under its key, the videos of a list from one on, shuffled, its neighbours', () => {
  const store = memoryStore();
  const key = makeQueue(['a', 'b', 'c'], store, () => 0.5);
  assert.deepEqual(readQueue(key, store), ['a', 'b', 'c']);
  assert.equal(readQueue('other', store), null, 'another tab\'s or an old one');
  assert.equal(readQueue(makeQueue(Array.from({ length: QUEUE_MAX + 20 }, (_, i) => `v${i}`), store), store)?.length, QUEUE_MAX);
  store.set('lokview.queue', '{nope');
  assert.equal(readQueue(key, store), null);

  const video = (Id: string): BaseItem => ({ Id, MediaType: 'Video', IsFolder: false });
  const list = [video('a'), { Id: 's', IsFolder: true, Type: 'Series' }, video('b'), video('c')];
  assert.deepEqual(fromHere(list, 'a'), ['a', 'b', 'c'], 'a series left out');
  assert.deepEqual(fromHere(list, 'b'), ['b', 'c']);
  assert.equal(fromHere(list, 'x'), null);

  assert.deepEqual(shuffled(['a', 'b', 'c', 'd'], () => 0), ['b', 'c', 'd', 'a']);
  assert.deepEqual([...shuffled(['a', 'b', 'c', 'd'])].sort(), ['a', 'b', 'c', 'd']);

  assert.deepEqual(queueNeighbours(['a', 'b', 'a'], 2, 'a'), { next: null, previous: { id: 'b', at: 1 } }, 'twice in it: by its place');
  assert.deepEqual(queueNeighbours(['a', 'b', 'a'], 0, 'a'), { next: { id: 'b', at: 1 }, previous: null });
  assert.equal(queueNeighbours(['a', 'b'], 1, 'a'), null);
  assert.equal(playerHref('a', 300, { key: 'k1', at: 2 }), '/player/a?startTicks=300&queue=k1&at=2');
  assert.equal(playerHref('a', undefined, { key: 'k1', at: 0 }), '/player/a?queue=k1&at=0');
  assert.equal(playerHref('a'), '/player/a');
});
