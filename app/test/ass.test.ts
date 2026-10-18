// ASS and SSA subtitles (lib/playback/ass.ts), read for "Mon style partout" (21/10/2026): their lines and timings,
// italics kept, the file's styles, places, drawings, karaoke effects and repeated layers left out; as WebVTT for the web.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assText, assToVtt, isAssUrl, parseAss, parseAssTime } from '../src/lib/playback/ass';
import { parseVtt, plainText } from '../src/lib/playback/vtt';

const FILE = `﻿[Script Info]
Title: Test
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1
Style: Thoughts,Comic Sans MS,52,&H0000FFFF,&H000000FF,&H00000000,&H00000000,0,-1,0,0,100,100,0,0,1,2,2,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:05.00,0:00:07.50,Default,,0,0,0,,{\\an8\\fs80\\c&H0000FF&}Hello, world!\\NSecond line
Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,It's {\\i1}really{\\i0} you
Dialogue: 1,0:00:01.00,0:00:03.00,Default,,0,0,0,,It's {\\i1}really{\\i0} you
Comment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,A comment
Dialogue: 0,0:00:08.00,0:00:09.00,Thoughts,,0,0,0,,I wonder…
Dialogue: 0,0:00:10.00,0:00:11.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100 0 100{\\p0}
Dialogue: 0,0:00:12.00,0:00:13.00,Default,,0,0,0,fx,{\\k20}Ka{\\k30}ra
Dialogue: 0,0:00:14.00,0:00:15.00,Default,,0,0,0,,Fish & chips <3\\hnow
Dialogue: 0,0:00:16.00,0:00:15.00,Default,,0,0,0,,Ends before it starts
`;

test('times: hours, minutes, seconds and hundredths', () => {
  assert.equal(parseAssTime('0:00:01.50'), 1.5);
  assert.equal(parseAssTime('1:02:03.04'), 3723.04);
  assert.ok(Number.isNaN(parseAssTime('nope')));
});

test('the lines in time order: styles, places and drawings left out, italics kept, a layer repeated kept once', () => {
  assert.deepEqual(parseAss(FILE), [
    { start: 1, end: 3, text: 'It\'s <i>really</i> you' },
    { start: 5, end: 7.5, text: 'Hello, world!\nSecond line' },
    { start: 8, end: 9, text: '<i>I wonder…</i>' },
    { start: 14, end: 15, text: 'Fish &amp; chips &lt;3 now' },
  ]);
});

test('a line\'s own italics, \\r back to its style, nothing but tags: empty', () => {
  assert.equal(assText('{\\i1}a{\\r}b', false), '<i>a</i>b');
  assert.equal(assText('{\\i0}a{\\rThoughts}b', true), 'a<i>b</i>');
  assert.equal(assText('{\\pos(10,10)}', false), '');
  assert.equal(assText('{\\i1} {\\i0}x', false), 'x');
});

test('SSA: "Marked" for the layer, its own Format line', () => {
  const ssa = '[Events]\nFormat: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: Marked=0,0:00:01.00,0:00:02.00,Default,,0000,0000,0000,,Bonjour, toi\n';
  assert.deepEqual(parseAss(ssa), [{ start: 1, end: 2, text: 'Bonjour, toi' }]);
});

test('as WebVTT: what the web\'s <track> reads, the same lines back', () => {
  const vtt = assToVtt(FILE);
  assert.ok(vtt.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nIt\'s <i>really</i> you\n'));
  assert.deepEqual(parseVtt(vtt).map((c) => [c.start, c.end, c.text]), parseAss(FILE).map((c) => [c.start, c.end, plainText(c.text)]));
});

test('the address says the format Jellyfin serves', () => {
  assert.equal(isAssUrl('https://jellyfin.example/Videos/a/b/Subtitles/3/0/Stream.ass?ApiKey=x'), true);
  assert.equal(isAssUrl('https://jellyfin.example/Videos/a/b/Subtitles/3/0/Stream.SSA'), true);
  assert.equal(isAssUrl('https://jellyfin.example/Videos/a/b/Subtitles/3/0/Stream.vtt?ApiKey=x'), false);
});
