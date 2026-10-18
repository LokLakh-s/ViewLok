// WebVTT as Jellyfin serves it (lib/playback/vtt.ts): the native player's subtitles.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueTextAt, parseTime, parseVtt, plainText } from '@/lib/playback/vtt';

const VTT = `WEBVTT

NOTE made by Jellyfin

1
00:00:01.000 --> 00:00:03.500 line:85%
Bonjour <i>toi</i> &amp; moi

00:00:03.000 --> 00:00:05.000
<v Marc>Deux</v>
lignes

01:00:00,250 --> 01:00:02,000
SRT-style

00:00:09.000 --> 00:00:08.000
backwards
`;

test('times: hours optional, a dot or a comma, milliseconds padded', () => {
  assert.equal(parseTime('00:00:01.000'), 1);
  assert.equal(parseTime('01:02:03.5'), 3723.5);
  assert.equal(parseTime('02:03,250'), 123.25);
  assert.ok(Number.isNaN(parseTime('nope')));
});

test('the cues: their times and text, tags and entities out; a cue ending before it starts left out', () => {
  const cues = parseVtt(VTT);
  assert.deepEqual(cues, [
    { start: 1, end: 3.5, text: 'Bonjour toi & moi' },
    { start: 3, end: 5, text: 'Deux\nlignes' },
    { start: 3600.25, end: 3602, text: 'SRT-style' },
  ]);
  assert.equal(plainText('<c.yellow>Jaune</c>'), 'Jaune');
});

test('what shows at a time: the cues covering it, one per line; an offset shows them later', () => {
  const cues = parseVtt(VTT);
  assert.equal(cueTextAt(cues, 0.5), '');
  assert.equal(cueTextAt(cues, 3.2), 'Bonjour toi & moi\nDeux\nlignes');
  assert.equal(cueTextAt(cues, 3.5), 'Deux\nlignes', 'a cue ends at its end');
  assert.equal(cueTextAt(cues, 1.5, 1), '', 'one second later: not yet');
  assert.equal(cueTextAt(cues, 2.5, 1), 'Bonjour toi & moi');
});
