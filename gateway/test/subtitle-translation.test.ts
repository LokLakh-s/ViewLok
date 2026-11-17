// Subtitles translated live by the local LLM (asked 17/11/2026, docs/SOUS-TITRES-AUTO.md): the pure part
// (subtitles/translate.ts), then the translation through the member API, with a fake Ollama and the fake Jellyfin:
// where the member watches first, the file deposited and called "(auto)", joined, retried, resumed, replaced.
//
// Run with: npm test

import { JellyfinClient } from '../src/jellyfin.js';
import { OllamaError, type ChatFn } from '../src/subtitles/ollama.js';
import { batchAt, chooseSource, cueText, formatSrtTime, hasFrenchSubtitles, parseSrt, readAnswer, toSrt, translationPrompt, wrap } from '../src/subtitles/translate.js';
import { SubtitleTranslator } from '../src/subtitles/translator.js';
import { API_KEY } from './helpers/fake-jellyfin.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

test('a SubRip text read as cues: tags dropped, italics noted, ASS overrides and entities; broken blocks left out', () => {
  const cues = parseSrt([
    '﻿1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\n<i>there</i>',
    '2\n00:00:03,000 --> 00:00:04,000\n{\\an8}Tom &amp; Jerry',
    '3\nnot a time\nText',
    '4\n00:00:05,000 --> 00:00:04,000\nBackwards',
    '5\n00:00:06,000 --> 00:00:07,000 X1:10\n<b>Bold</b> <font color="red">red</font>',
  ].join('\r\n\r\n'));
  assert.deepEqual(cues, [
    { start: 1, end: 2.5, text: 'Hello there', italic: true },
    { start: 3, end: 4, text: 'Tom & Jerry', italic: false },
    { start: 6, end: 7, text: 'Bold red', italic: false },
  ]);
  assert.equal(formatSrtTime(3723.5), '01:02:03,500');
});

test('the source: a text track, not forced, in a known language other than French; English first, then not for the deaf', () => {
  const streams = [
    { Index: 0, Type: 'Video' },
    { Index: 1, Type: 'Subtitle', Language: 'spa', IsTextSubtitleStream: true },
    { Index: 2, Type: 'Subtitle', Language: 'eng', IsTextSubtitleStream: true, IsHearingImpaired: true },
    { Index: 3, Type: 'Subtitle', Language: 'eng', IsTextSubtitleStream: true },
    { Index: 4, Type: 'Subtitle', Language: 'eng', IsTextSubtitleStream: true, IsForced: true },
    { Index: 5, Type: 'Subtitle', Language: 'ger', IsTextSubtitleStream: false },
  ];
  const none = new Map();
  assert.deepEqual(chooseSource(streams, none), { index: 3, language: 'eng' });
  assert.deepEqual(chooseSource(streams.filter((s) => s.Index !== 3), none), { index: 2, language: 'eng' }, 'for the deaf rather than another language');
  assert.equal(chooseSource([streams[4]!, streams[5]!], none), null, 'neither a forced track nor pictures');
  const unnamed = [{ Index: 1, Type: 'Subtitle', Language: 'und', IsTextSubtitleStream: true }];
  assert.equal(chooseSource(unnamed, none), null, 'a language nobody knows');
  assert.deepEqual(chooseSource(unnamed, new Map([[1, { language: 'ita', hearingImpaired: false }]])), { index: 1, language: 'ita' }, 'as ViewLok read it');
  const readFrench = new Map([[1, { language: 'fre', hearingImpaired: false }]]);
  assert.equal(chooseSource(unnamed, readFrench), null, 'French is not translated into French');
  assert.equal(hasFrenchSubtitles(streams, none), false);
  assert.equal(hasFrenchSubtitles([...streams, { Index: 6, Type: 'Subtitle', Language: 'fre', IsTextSubtitleStream: false }], none), true, 'pictures count');
  assert.equal(hasFrenchSubtitles(unnamed, readFrench), true, 'as ViewLok read it');
});

test('the next batch: from the cue watched, those not translated that follow; then from the start; none when all are', () => {
  const cues = Array.from({ length: 10 }, (_, i) => ({ start: i * 10, end: i * 10 + 5, text: `c${i}`, italic: false }));
  const tr: (string | null)[] = cues.map(() => null);
  assert.deepEqual(batchAt(cues, tr, 42, 3), [4, 5, 6], 'the cue that ends after 42 s first');
  tr[5] = 'x';
  assert.deepEqual(batchAt(cues, tr, 42, 3), [4], 'up to one already translated');
  for (let i = 4; i < 10; i++) tr[i] = 'x';
  assert.deepEqual(batchAt(cues, tr, 42, 3), [0, 1, 2], 'the end done: from the start');
  for (let i = 0; i < 4; i++) tr[i] = 'x';
  assert.deepEqual(batchAt(cues, tr, 0, 3), []);
});

test('the model asked by id, with the cues before as context; its answer matched back by id; wrapped, in italics again', () => {
  const cues = parseSrt('1\n00:00:01,000 --> 00:00:02,000\nOne\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\n\n3\n00:00:05,000 --> 00:00:06,000\n<i>Three</i>');
  const p = translationPrompt(cues, ['Un', null, null], [1, 2], 'eng');
  assert.match(p.user, /"traduction":"Un"/, 'the cue before, with its translation');
  assert.deepEqual(JSON.parse(p.user.split('\n\n').at(-1)!), [{ id: 1, texte: 'Two' }, { id: 2, texte: 'Three' }]);
  assert.deepEqual([...readAnswer('{"fr":[{"id":2,"fr":" Trois "},{"id":1,"fr":""},{"id":9,"fr":"x"},{"id":2,"fr":"autre"}]}', [1, 2])], [[2, 'Trois']],
    'empty answers, ids not asked and second answers left out');
  assert.equal(readAnswer('not JSON', [1]).size, 0);
  const long = wrap('Et si tu penses que je vais te pousser dans ce foutu fauteuil roulant');
  assert.equal(long.split('\n').length, 2);
  assert.ok(long.split('\n').every((l) => l.length <= 42), long);
  assert.equal(wrap('Court.'), 'Court.');
  assert.equal(cueText('Trois', true), '<i>Trois</i>');
  const srt = toSrt(cues, ['Un', 'Deux', null]);
  assert.equal(srt, '1\n00:00:01,000 --> 00:00:02,000\nUn\n\n2\n00:00:03,000 --> 00:00:04,000\nDeux\n\n3\n00:00:05,000 --> 00:00:06,000\n<i>Three</i>\n',
    'a cue never translated keeps its text');
  assert.deepEqual(parseSrt(srt).map((c) => c.text), ['Un', 'Deux', 'Three'], 'read back');
});

// ------------------------------------------------------------ through the member API

type Mode = 'ok' | 'drop-once' | 'drop-always' | 'fail';
let mode: Mode = 'ok';
let gate: Promise<void> | null = null;
const dropped = new Set<string>();
const calls: { item: string; ids: number[]; model: string; url: string }[] = [];
// Answers "FR <text>" for each cue asked; the item is told by the cues' text ("<item>:<n>").
const chat: ChatFn = async (o) => {
  const items = JSON.parse(o.user.split('\n\n').at(-1)!) as { id: number; texte: string }[];
  calls.push({ item: items[0]!.texte.split(':')[0]!, ids: items.map((i) => i.id), model: o.model, url: o.url });
  if (gate) await gate;
  if (mode === 'fail') throw new OllamaError('ECONNREFUSED');
  const keep = items.filter((i) => {
    if (i.id !== 2 || mode === 'ok') return true;
    if (mode === 'drop-always') return false;
    if (dropped.has(i.texte)) return true;
    dropped.add(i.texte);
    return false;
  });
  return { content: JSON.stringify({ fr: keep.map((i) => ({ id: i.id, fr: `FR ${i.texte}` })) }), outTokens: 10 * keep.length, seconds: 0.5 };
};

const m = await startMembers({}, { chat, translatorSleep: async () => {} });
const alice = m.member('alice');
const bob = m.member('bob');
const [movies, shows] = m.jellyfin.libraries;
const limited = m.member('limited', { EnableAllFolders: false, EnabledFolders: [shows!.ItemId] });

const srtOf = (name: string, n: number) => Array.from({ length: n }, (_, i) =>
  `${i + 1}\n${formatSrtTime(i * 5)} --> ${formatSrtTime(i * 5 + 4)}\n${i === 3 ? `<i>${name}:${i}</i>` : `${name}:${i}`}`).join('\n\n');
const film = (letter: string, name: string, streams: Record<string, unknown>[], text?: string) => {
  const id = letter.repeat(32);
  m.jellyfin.addItem({ Id: id, Type: 'Movie', Name: name, LibraryId: movies!.ItemId, MediaSources: [{ Id: id, MediaStreams: [{ Index: 0, Type: 'Video' }, ...streams] }] });
  m.jellyfin.ancestry[id] = [{ Id: movies!.ItemId, Type: 'CollectionFolder', Name: 'Movies' }];
  if (text !== undefined) m.jellyfin.subtitleTexts[`${id}|1`] = text;
  return id;
};
const english = [{ Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: 'eng', IsTextSubtitleStream: true }];
const next = film('b', 'Next Exit', english, srtOf('next', 40));
const amelie = film('c', 'Amélie', [{ Index: 1, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsTextSubtitleStream: true }]);
const silent = film('d', 'Silent', [{ Index: 1, Type: 'Subtitle', Codec: 'PGSSUB', Language: 'eng', IsTextSubtitleStream: false }]);
const toast = film('e', 'Toast', english, srtOf('toast', 5));
const once = film('f', 'Once', english, srtOf('once', 4));
const always = film('a', 'Always', english, srtOf('always', 4));
const down = film('9', 'Down', english, srtOf('down', 3));
const empty = film('8', 'Empty', english, 'nothing here');

const until = async (check: () => unknown, what: string) => {
  for (let i = 0; i < 300; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out: ${what}`);
};
const state = async (id: string, who = alice) => (await m.get(`/Subtitles/Translation/${id}?mediaSourceId=${id}`, who)).json;
const start = (id: string, position = 0, who = alice) => m.post(`/Subtitles/Translation/${id}`, who, { MediaSourceId: id, Position: position });
const cues = (id: string, since = 0, position = 0, who = alice) => m.get(`/Subtitles/Translation/${id}/Cues?since=${since}&position=${position}`, who);
const row = (id: string) => m.db.prepare('SELECT status, path, error FROM subtitle_translations WHERE item_id = ?').get(id) as { status: string; path: string | null; error: string | null } | undefined;
const uploads = (id: string) => m.jellyfin.uploadedSubtitles.filter((u) => u.itemId === id);

test('off until an administrator turns it on', async () => {
  const s = await m.get(`/Subtitles/Translation/${next}?mediaSourceId=${next}`, alice);
  assert.equal(s.status, 200, s.raw);
  assert.deepEqual(s.json, { Possible: false, Reason: 'off' });
  assert.equal((await start(next)).status, 503);
  m.set({ SubtitleTranslationEnabled: true, OllamaUrl: 'http://ollama:11434' });
});

test('what a video can: from English; not with French subtitles; not without text subtitles; not when the member does not see it', async () => {
  assert.deepEqual(await state(next), { Possible: true, SourceLanguage: 'eng' });
  assert.deepEqual(await state(amelie), { Possible: false, Reason: 'french' });
  assert.deepEqual(await state(silent), { Possible: false, Reason: 'source' });
  assert.equal((await m.get(`/Subtitles/Translation/${next}?mediaSourceId=${next}`, limited)).status, 404);
  assert.equal((await start(amelie)).status, 409);
  assert.equal((await start(silent)).status, 409);
  assert.equal((await start(next, 0, limited)).status, 404);
  assert.equal((await cues(next)).status, 404, 'nothing translated yet');
});

test('translated where the member watches first, a small batch first; the file deposited in Jellyfin, called "(auto)"', async () => {
  const r = await start(next, 61);
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.json.Status, 'running');
  await until(() => uploads(next).length === 1, 'the file deposited');
  const asked = calls.filter((c) => c.item === 'next');
  assert.deepEqual(asked.map((c) => [c.ids[0], c.ids.length]), [[12, 8], [20, 20], [0, 12]],
    'the cue at 61 s first (8), then on to the end, then the start');
  assert.deepEqual([asked[0]!.model, asked[0]!.url], ['qwen3.5:4b', 'http://ollama:11434']);
  const up = uploads(next)[0]!;
  assert.deepEqual([up.language, up.format], ['fre', 'srt']);
  assert.match(up.text, /^1\n00:00:00,000 --> 00:00:04,000\nFR next:0\n/);
  assert.match(up.text, /\n<i>FR next:3<\/i>\n/, 'italics put back');
  await until(() => row(next)?.path, 'its path kept');
  const c = await cues(next);
  assert.equal(c.json.Status, 'done');
  assert.deepEqual([c.json.Seq, c.json.Cues.length, c.json.Progress], [40, 40, 1]);
  assert.deepEqual(c.json.Cues[0], { Start: 60, End: 64, Text: 'FR next:12' }, 'in the order translated');
  assert.equal((await cues(next, 38)).json.Cues.length, 2, 'since a Seq: what came after');
  const insights = await m.get(`/Subtitles/Insights/${next}?mediaSourceId=${next}`, alice);
  assert.deepEqual(insights.json.Tracks, [{ Index: 1, HearingImpaired: false }, { Index: 2, HearingImpaired: false, MachineTranslated: true }]);
  assert.deepEqual(await state(next, bob), { Possible: false, Reason: 'french', Status: 'done', Progress: 1 }, 'a French track now');
  assert.ok(m.logs.some((l) => l.includes('subtitle translation done')));
});

test('a second member joins the translation under way: one file', async () => {
  let open!: () => void;
  gate = new Promise((resolve) => { open = resolve; });
  const a = await start(toast, 0, alice);
  await until(() => calls.some((c) => c.item === 'toast'), 'the first batch asked');
  const b = await start(toast, 0, bob);
  assert.deepEqual([a.json.Status, b.json.Status], ['running', 'running']);
  gate = null;
  open();
  await until(() => row(toast)?.path, 'deposited');
  assert.equal(uploads(toast).length, 1);
  assert.equal(calls.filter((c) => c.item === 'toast').length, 1, 'five cues: one batch');
});

test('a cue the model leaves out is asked again alone; left out twice, it keeps its language', async () => {
  mode = 'drop-once';
  await start(once);
  await until(() => row(once)?.path, 'deposited');
  assert.deepEqual(calls.filter((c) => c.item === 'once').map((c) => c.ids), [[0, 1, 2, 3], [2]]);
  assert.match(uploads(once)[0]!.text, /FR once:2/);
  mode = 'drop-always';
  await start(always);
  await until(() => row(always)?.path, 'deposited');
  assert.match(uploads(always)[0]!.text, /\nalways:2\n/, 'in its own language');
  mode = 'ok';
});

test('the LLM unreachable: tried again a minute later; a source without cues: given up', async () => {
  mode = 'fail';
  assert.equal((await start(down)).status, 200);
  await until(() => m.logs.some((l) => l.includes('tried again in a minute')), 'the failure logged');
  assert.equal((await state(down)).Status, 'running');
  mode = 'ok';
  m.world.clock.now = new Date(m.world.clock.now.getTime() + 61_000);
  await cues(down);
  await until(() => row(down)?.path, 'deposited at last');
  await start(empty);
  await until(() => row(empty)?.status === 'failed', 'given up');
  assert.equal((await state(empty)).Status, 'failed');
});

test('a translation under way at a restart carries on where it was', async () => {
  const id = '7'.repeat(32);
  film('7', 'Resumed', english, srtOf('resumed', 3));
  m.db.prepare(`INSERT INTO subtitle_translations (item_id, language, media_source_id, source_index, source_language, model, status, cues, translated,
    done_order, created_by, created_at) VALUES (?, 'fre', ?, 1, 'eng', 'qwen3.5:4b', 'running', ?, ?, ?, ?, ?)`)
    .run(id, id, JSON.stringify(parseSrt(srtOf('resumed', 3))), JSON.stringify(['FR before', null, null]), JSON.stringify([0]), alice.id, new Date().toISOString());
  const again = new SubtitleTranslator({
    db: m.db, jellyfin: new JellyfinClient(m.jellyfin.url, API_KEY), settings: m.api.settings, log: m.app.log, chat,
    readings: async () => new Map(), changed: () => {}, now: () => m.world.clock.now.getTime(), sleep: async () => {},
  });
  again.resume();
  await until(() => row(id)?.path, 'deposited');
  again.stop();
  assert.deepEqual(calls.filter((c) => c.item === 'resumed').map((c) => c.ids), [[1, 2]], 'only what was left');
  assert.match(uploads(id)[0]!.text, /FR before\n[\s\S]*FR resumed:1/);
});

test('an auto track goes when French subtitles come; one whose file went is marked so', async () => {
  const item = m.jellyfin.items.find((i) => i.Id === next)!;
  item.MediaSources![0]!.MediaStreams!.push({ Index: 3, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsExternal: true, IsTextSubtitleStream: true, Path: '/media/next.fr.srt' });
  await m.api.translator.sweep(next);
  assert.deepEqual(m.jellyfin.deletedSubtitles.at(-1), { itemId: next, index: 2 });
  assert.equal(row(next)?.status, 'replaced');
  const t = m.jellyfin.items.find((i) => i.Id === toast)!;
  t.MediaSources![0]!.MediaStreams = t.MediaSources![0]!.MediaStreams!.filter((s) => s.Type !== 'Subtitle' || s.Language !== 'fre');
  await m.api.translator.sweep();
  assert.equal(row(toast)?.status, 'replaced', 'its file gone');
  assert.equal(m.jellyfin.deletedSubtitles.length, 1, 'nothing else removed');
});

await run(() => m.close());
