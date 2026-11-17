// Subtitles, ViewLok's own (asked 02/10/2026): what a track's text says (subtitles/detect.ts), read once per track
// and kept (Subtitles/Insights), and the subtitle providers searched and added for every member (Subtitles/Search,
// Subtitles/Download), on items the member sees, ten additions a day.
//
// Run with: npm test

import { cueTexts, detectLanguage, looksHearingImpaired } from '../src/subtitles/detect.js';
import { DOWNLOADS_PER_DAY } from '../src/subtitles/service.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const srt = (lines: string[]) => lines.map((l, i) => `${i + 1}\n00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:${String(i % 60).padStart(2, '0')},900\n${l}`).join('\n\n');
const FRENCH = srt(Array.from({ length: 30 }, (_, i) => (i % 2 ? "Je ne sais pas ce que tu veux, c'est pour toi." : 'Non, mais elle est avec nous et ça va bien.')));
const ENGLISH = srt(Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? '[DOOR CREAKS]\nI don\'t know what you mean.' : i % 3 === 1 ? 'JOHN: This is for you, not for me.' : 'Yes, we have to go now.')));
const RUSSIAN = srt(Array.from({ length: 10 }, () => 'Я не знаю, что ты хочешь сказать.'));

test('the language: the frequent words of a language, clearly ahead; a script; null when too little', () => {
  assert.equal(detectLanguage(cueTexts(FRENCH)), 'fre');
  assert.equal(detectLanguage(cueTexts(ENGLISH)), 'eng');
  assert.equal(detectLanguage(cueTexts(RUSSIAN)), 'rus');
  assert.equal(detectLanguage(cueTexts(srt(['Bonjour.', 'Merci.']))), null, 'too little to tell');
  assert.deepEqual(cueTexts('1\n00:00:01,000 --> 00:00:02,000\n<i>Salut</i> {\\an8}toi\n\n2\n00:00:03,000 --> 00:00:04,000\n- Oui'), ['Salut toi', '- Oui']);
});

test('for the deaf: enough cues describe sounds or name the speaker; ordinary dialogue is not', () => {
  assert.equal(looksHearingImpaired(cueTexts(ENGLISH)), true);
  assert.equal(looksHearingImpaired(cueTexts(FRENCH)), false);
  assert.equal(looksHearingImpaired(cueTexts(srt(['(RIRES)', 'Oui.', 'Non.', '(SOUPIRE)', 'Bon.', '[MUSIQUE]', 'Bien.', '(PORTE)', 'Va.', '[CRI]']))), true);
});

const m = await startMembers();
const alice = m.member('alice');
const [movies, shows] = m.jellyfin.libraries;
const limited = m.member('limited', { EnableAllFolders: false, EnabledFolders: [shows!.ItemId] });
const film = 'a'.repeat(32);
m.jellyfin.addItem({
  Id: film, Type: 'Movie', Name: 'Up', LibraryId: movies!.ItemId,
  MediaSources: [{ Id: film, MediaStreams: [
    { Index: 0, Type: 'Video' },
    { Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: null, IsTextSubtitleStream: true },
    { Index: 2, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', Title: null, IsTextSubtitleStream: true },
    { Index: 3, Type: 'Subtitle', Codec: 'PGSSUB', Language: 'fre', IsTextSubtitleStream: false },
  ] }],
});
m.jellyfin.ancestry[film] = [{ Id: movies!.ItemId, Type: 'CollectionFolder', Name: 'Movies' }];
m.jellyfin.subtitleTexts[`${film}|1`] = FRENCH;
m.jellyfin.subtitleTexts[`${film}|2`] = ENGLISH;
const reads = () => m.jellyfin.requests.filter((r) => r.route === 'subtitleText').length;

test('Subtitles/Insights: each text track read once - the language when the file says none, SDH from the text; kept', async () => {
  const r = await m.get(`/Subtitles/Insights/${film}?mediaSourceId=${film}`, alice);
  assert.equal(r.status, 200, r.raw);
  // Nulls are left out of the answers, as everywhere in this API.
  assert.deepEqual(r.json.Tracks, [{ Index: 1, Language: 'fre', HearingImpaired: false }, { Index: 2, HearingImpaired: true }],
    'the image track (PGS) is not read; the English one keeps its own language');
  assert.equal(reads(), 2);
  await m.get(`/Subtitles/Insights/${film}?mediaSourceId=${film}`, alice);
  assert.equal(reads(), 2, 'kept: not read again');
  assert.equal((await m.get(`/Subtitles/Insights/${film}?mediaSourceId=${film}`, limited)).status, 404, 'an item the member does not see');
});

test('Subtitles/Insights: a second version (Jellyfin lists only the first) is read for the member who sees it', async () => {
  const second = 'b'.repeat(32);
  m.jellyfin.addItem({
    Id: second, Type: 'Movie', Name: 'Up', LibraryId: movies!.ItemId, PrimaryVersionId: film,
    MediaSources: [{ Id: second, MediaStreams: [{ Index: 0, Type: 'Video' }, { Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: null, IsTextSubtitleStream: true }] }],
  });
  m.jellyfin.ancestry[second] = [{ Id: movies!.ItemId, Type: 'CollectionFolder', Name: 'Movies' }];
  m.jellyfin.subtitleTexts[`${second}|1`] = FRENCH;
  const r = await m.get(`/Subtitles/Insights/${second}?mediaSourceId=${second}`, alice);
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual(r.json.Tracks, [{ Index: 1, Language: 'fre', HearingImpaired: false }]);
  assert.equal((await m.get(`/Subtitles/Insights/${second}?mediaSourceId=${second}`, limited)).status, 404, 'an item the member does not see');
});

test('Subtitles/Search and Download: for a movie or an episode the member sees; added through the gateway, ten a day', async () => {
  m.jellyfin.remoteSubtitles.push({ Id: 'os-1', Name: 'Up.2009.FRENCH.srt', ThreeLetterISOLanguageName: 'fre', Format: 'srt', ProviderName: 'Open Subtitles', DownloadCount: 1200, CommunityRating: 8.5, HearingImpaired: false, IsHashMatch: true });
  assert.equal((await m.get(`/Subtitles/Search/${film}?language=fr`, alice)).status, 400);
  const s = await m.get(`/Subtitles/Search/${film}?language=fre`, alice);
  assert.equal(s.status, 200, s.raw);
  assert.deepEqual(s.json[0], {
    Id: 'os-1', Name: 'Up.2009.FRENCH.srt', Language: 'fre', Format: 'srt', Provider: 'Open Subtitles', Downloads: 1200,
    Rating: 8.5, HearingImpaired: false, Forced: false, MachineTranslated: false, HashMatch: true,
  });
  assert.equal((await m.get(`/Subtitles/Search/${film}?language=fre`, limited)).status, 404);
  const d = await m.post(`/Subtitles/Download/${film}`, alice, { SubtitleId: 'os-1' });
  assert.equal(d.status, 204, d.raw);
  assert.deepEqual(m.jellyfin.downloadedSubtitles.at(-1), { itemId: film, subtitleId: 'os-1' });
  assert.ok((await m.get('/Logs?category=subtitles', m.member('boss', { IsAdministrator: true }))).json.some((e: any) => e.Message === 'Subtitles added: Up'));
  const before = reads();
  await m.get(`/Subtitles/Insights/${film}?mediaSourceId=${film}`, alice);
  assert.equal(reads(), before + 2, 'an addition shifts the indexes: the tracks are read again');
  for (let i = 1; i < DOWNLOADS_PER_DAY; i++) assert.equal((await m.post(`/Subtitles/Download/${film}`, alice, { SubtitleId: 'os-1' })).status, 204);
  assert.equal((await m.post(`/Subtitles/Download/${film}`, alice, { SubtitleId: 'os-1' })).status, 429, 'the eleventh of the day');
});

await run(() => m.close());
