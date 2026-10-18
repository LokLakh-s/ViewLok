import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang } from '@/i18n';
import { shownStreams, sourceFacts, streamFacts } from '@/lib/mediaInfo';

setLang('fr');

const source = { Id: 's', Container: 'mkv', Path: '/media/films/X.mkv', Size: 1_500_000_000, Formats: [], Timestamp: undefined, MediaStreams: [] };

test('sourceFacts: container, size; the path for an administrator only (jellyfin-web)', () => {
  assert.deepEqual(sourceFacts(source, false), [['Conteneur', 'mkv'], ['Taille', sourceFacts(source, false)[1]![1]]]);
  assert.match(sourceFacts(source, false)[1]![1], /Gio|Mio/);
  assert.deepEqual(sourceFacts(source, true).map(([l]) => l), ['Conteneur', 'Chemin', 'Taille']);
});

test('streamFacts: a video\'s facts as jellyfin-web lists them; audio and subtitles say default, forced, external', () => {
  const video = { Index: 0, Type: 'Video', Codec: 'hevc', Profile: 'Main 10', Level: 150, Width: 2160, Height: 1080, IsInterlaced: false,
    ReferenceFrameRate: 25, BitDepth: 10, VideoRange: 'SDR', Language: 'und' };
  assert.deepEqual(streamFacts(video, source).map(([l, v]) => `${l}=${v}`), [
    'Codec=HEVC', 'Profil=Main 10', 'Niveau=150', 'Résolution=2160x1080', 'Entrelacé=Non', 'Images par seconde=25',
    'Profondeur de bit=10 bit', 'Plage vidéo=SDR',
  ]);
  const audio = { Index: 1, Type: 'Audio', Codec: 'eac3', Language: 'fre', Channels: 6, ChannelLayout: '5.1', BitRate: 640_000, IsDefault: true };
  assert.deepEqual(streamFacts(audio, source).map(([l, v]) => `${l}=${v}`), [
    'Langue=fre', 'Codec=EAC3', 'Agencement=5.1', 'Canaux=6 ch', 'Débit=640 kbps', 'Par défaut=Oui', 'Forcé=Non', 'Externe=Non',
  ]);
});

test('shownStreams: video, audio, subtitles in that order, each by its index; data streams left out', () => {
  const streams = [
    { Index: 3, Type: 'Subtitle' }, { Index: 2, Type: 'Audio' }, { Index: 4, Type: 'Data' }, { Index: 0, Type: 'Video' }, { Index: 1, Type: 'Audio' },
  ];
  assert.deepEqual(shownStreams(streams).map((s) => `${s.Type}${s.Index}`), ['Video0', 'Audio1', 'Audio2', 'Subtitle3']);
});
