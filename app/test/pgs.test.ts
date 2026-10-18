// PGS subtitles (lib/playback/pgs.ts), drawn by ViewLok rather than burned in by the server (23/10/2026): display sets
// and their times, epochs and palette-only updates, fragmented and cropped objects, the run-length pictures, the PNG
// images made of them, and where they go on screen. The tracks are made here (sup()), not taken from a film.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { pictureRect } from '../src/lib/playback/display';
import {
  base64, decodeRle, indexedPng, isPgsUrl, parsePgs, pgsDisplayAt, pgsImages, placePgs, zlibRuns, type PgsObject,
} from '../src/lib/playback/pgs';

// ------------------------------------------------------------------ a track, made

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u24 = (n: number) => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

/** A segment: "PG", its time (90 kHz), its type and size, then its data. */
const segment = (seconds: number, type: number, data: number[]) => [0x50, 0x47, ...u32(Math.round(seconds * 90_000)), ...u32(0), type, ...u16(data.length), ...data];

interface Place { id: number; x: number; y: number; crop?: [number, number, number, number] }
const pcs = (s: number, o: { epoch?: boolean; palette?: number; objects?: Place[]; width?: number; height?: number }) => segment(s, 0x16, [
  ...u16(o.width ?? 1920), ...u16(o.height ?? 1080), 0x10, ...u16(0), o.epoch ? 0x80 : 0x00, 0x00, o.palette ?? 0, (o.objects ?? []).length,
  ...(o.objects ?? []).flatMap((p) => [...u16(p.id), 0, p.crop ? 0x40 : 0, ...u16(p.x), ...u16(p.y), ...(p.crop ? p.crop.flatMap(u16) : [])]),
]);
const wds = (s: number) => segment(s, 0x17, [1, 0, ...u16(0), ...u16(0), ...u16(1920), ...u16(1080)]);
/** Entries as [index, Y, Cr, Cb, alpha]. */
const pds = (s: number, id: number, entries: number[][]) => segment(s, 0x14, [id, 0, ...entries.flat()]);
const end = (s: number) => segment(s, 0x80, []);

/** Rows of palette indexes, run-length coded as PGS does. */
function rle(rows: number[][]): number[] {
  const out: number[] = [];
  for (const row of rows) {
    let i = 0;
    while (i < row.length) {
      const c = row[i]!;
      let n = 1;
      while (i + n < row.length && row[i + n] === c && n < 16383) n++;
      if (c !== 0 && n < 3) out.push(...Array<number>(n).fill(c));
      else if (n < 64) out.push(...(c === 0 ? [0, n] : [0, 0x80 | n, c]));
      else out.push(...(c === 0 ? [0, 0x40 | (n >> 8), n & 0xff] : [0, 0xc0 | (n >> 8), n & 0xff, c]));
      i += n;
    }
    out.push(0, 0);
  }
  return out;
}

/** An object in one segment, or in fragments of `split` bytes. */
function ods(s: number, id: number, rows: number[][], split = 0): number[] {
  const data = rle(rows);
  const head = [...u24(data.length + 4), ...u16(rows[0]!.length), ...u16(rows.length)];
  if (!split) return segment(s, 0x15, [...u16(id), 0, 0xc0, ...head, ...data]);
  const parts: number[][] = [];
  for (let at = 0; at < data.length; at += split) parts.push(data.slice(at, at + split));
  return parts.flatMap((part, k) => segment(s, 0x15, [...u16(id), 0, (k === 0 ? 0x80 : 0) | (k === parts.length - 1 ? 0x40 : 0), ...(k === 0 ? head : []), ...part]));
}

const sup = (...segments: number[][]) => Uint8Array.from(segments.flat());

const WHITE = [1, 235, 128, 128, 255];
const CLEAR = [0, 16, 128, 128, 0];
/** A 4×2 picture: white letters on a transparent ground. */
const PICTURE = [[0, 1, 1, 0], [1, 0, 0, 1]];

// ------------------------------------------------------------------ reading

test('parsePgs: each set shows until the next, a set without objects clears; the plane, the colours', () => {
  const track = parsePgs(sup(
    pcs(10, { epoch: true, objects: [{ id: 0, x: 800, y: 950 }] }), wds(10), pds(10, 0, [CLEAR, WHITE]), ods(10, 0, PICTURE), end(10),
    pcs(12.5, {}), wds(12.5), end(12.5),
    pcs(20, { epoch: true, objects: [{ id: 1, x: 700, y: 950 }] }), wds(20), pds(20, 0, [CLEAR, WHITE]), ods(20, 1, PICTURE), end(20),
    pcs(23, { epoch: true, objects: [{ id: 2, x: 600, y: 900 }] }), wds(23), pds(23, 0, [CLEAR, WHITE]), ods(23, 2, PICTURE), end(23),
  ));
  assert.deepEqual([track.width, track.height], [1920, 1080]);
  assert.deepEqual(track.displays.map((d) => [d.start, d.end]), [[10, 12.5], [20, 23], [23, 33]]);
  const first = track.displays[0]!;
  assert.deepEqual([first.objects[0]!.x, first.objects[0]!.y, first.objects[0]!.object.width, first.objects[0]!.object.height], [800, 950, 4, 2]);
  // HD: BT.709, limited range. Y 235 is white, entry 0 fully transparent.
  assert.deepEqual([...first.palette.subarray(4, 8)], [255, 255, 255, 255]);
  assert.equal(first.palette[3], 0);
});

test('parsePgs: a palette-only set keeps the object with new colours; an epoch forgets the old ones; a broken tail stops the reading', () => {
  const half = [1, 235, 128, 128, 128];
  const track = parsePgs(sup(
    pcs(1, { epoch: true, objects: [{ id: 0, x: 0, y: 0 }] }), pds(1, 0, [WHITE]), ods(1, 0, PICTURE), end(1),
    // A fade: the same object, another palette, no ODS.
    pcs(2, { objects: [{ id: 0, x: 0, y: 0 }] }), pds(2, 0, [half]), end(2),
    // A new epoch naming object 0 without sending it: nothing to show.
    pcs(3, { epoch: true, objects: [{ id: 0, x: 0, y: 0 }] }), pds(3, 0, [WHITE]), end(3),
    [0x50, 0x47, 0, 0, 0],
  ));
  assert.equal(track.displays.length, 2);
  const [shown, faded] = track.displays as [NonNullable<(typeof track.displays)[0]>, NonNullable<(typeof track.displays)[0]>];
  assert.equal(faded.objects[0]!.object, shown.objects[0]!.object);
  assert.deepEqual([shown.palette[7], faded.palette[7]], [255, 128]);
  // The colours a set had stay its own.
  assert.notEqual(shown.palette, faded.palette);
  assert.deepEqual([shown.end, faded.end], [2, 3]);
  // Not a PGS track at all: nothing.
  assert.deepEqual(parsePgs(new TextEncoder().encode('WEBVTT\n\n')).displays, []);
});

test('parsePgs: an object in fragments, a cropped one; SD planes in BT.601', () => {
  const wide = [Array.from({ length: 200 }, (_, i) => (i % 3 === 0 ? 1 : 0)), Array<number>(200).fill(1)];
  const track = parsePgs(sup(
    pcs(5, { epoch: true, width: 720, height: 576, objects: [{ id: 3, x: 10, y: 20, crop: [1, 0, 2, 2] }] }),
    pds(5, 0, [CLEAR, [1, 81, 240, 90, 255]]), ods(5, 3, wide, 7), end(5),
  ));
  const d = track.displays[0]!;
  assert.deepEqual([d.objects[0]!.object.width, d.objects[0]!.object.height], [200, 2]);
  assert.deepEqual([...decodeRle(d.objects[0]!.object)], wide.flat());
  // BT.601 red (Y 81, Cr 240, Cb 90), rounded.
  assert.deepEqual([...d.palette.subarray(4, 7)], [254, 0, 0]);
  const [image] = pgsImages(d);
  assert.deepEqual([image!.x, image!.y, image!.width, image!.height], [10, 20, 2, 2]);
});

test('pgsDisplayAt: the set showing, none before, between or at its end', () => {
  const track = parsePgs(sup(
    pcs(10, { epoch: true, objects: [{ id: 0, x: 0, y: 0 }] }), pds(10, 0, [WHITE]), ods(10, 0, PICTURE), end(10),
    pcs(12, {}), end(12),
    pcs(30, { epoch: true, objects: [{ id: 0, x: 0, y: 0 }] }), pds(30, 0, [WHITE]), ods(30, 0, PICTURE), end(30),
    pcs(31, {}), end(31),
  ));
  assert.equal(pgsDisplayAt(track, 9.99), null);
  assert.equal(pgsDisplayAt(track, 10)?.start, 10);
  assert.equal(pgsDisplayAt(track, 11.9)?.start, 10);
  assert.equal(pgsDisplayAt(track, 12), null);
  assert.equal(pgsDisplayAt(track, 20), null);
  assert.equal(pgsDisplayAt(track, 30.5)?.start, 30);
  assert.equal(pgsDisplayAt(track, 40), null);
  assert.equal(pgsDisplayAt({ width: 0, height: 0, displays: [] }, 1), null);
});

test('decodeRle: single pixels, short and long runs, transparent runs, short lines filled with 0', () => {
  const rows = [[5, 5, 0, 0, 0, 7, ...Array<number>(70).fill(9), ...Array<number>(300).fill(0)], Array<number>(376).fill(2)];
  assert.deepEqual([...decodeRle({ width: 376, height: 2, data: Uint8Array.from(rle(rows)) })], rows.flat());
  // A line that stops early: the rest stays 0; a truncated end does not throw.
  const short: PgsObject = { width: 4, height: 2, data: Uint8Array.from([3, 0, 0, 4, 4, 4, 4, 0]) };
  assert.deepEqual([...decodeRle(short)], [3, 0, 0, 0, 4, 4, 4, 4]);
});

// ------------------------------------------------------------------ pictures

test('zlibRuns and indexedPng: what zlib reads back, a valid indexed PNG with its transparency', () => {
  const raw = Uint8Array.from([0, ...Array<number>(600).fill(0), 1, 2, 3, 3, 3, 3, 3, 4, ...Array<number>(259).fill(7), 9]);
  assert.deepEqual([...inflateSync(zlibRuns(raw))], [...raw]);
  assert.deepEqual([...inflateSync(zlibRuns(new Uint8Array(0)))], []);
  // Runs make it small.
  assert.ok(zlibRuns(new Uint8Array(100_000)).length < 1500);

  const palette = new Uint8Array(1024);
  palette.set([255, 255, 255, 255], 4);
  const png = indexedPng(4, 2, Uint8Array.from(PICTURE.flat()), palette);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks: Record<string, Uint8Array> = {};
  for (let at = 8; at < png.length;) {
    const length = new DataView(png.buffer, png.byteOffset).getUint32(at);
    chunks[String.fromCharCode(...png.subarray(at + 4, at + 8))] = png.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  assert.deepEqual(Object.keys(chunks), ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  assert.deepEqual([...chunks.IHDR!], [0, 0, 0, 4, 0, 0, 0, 2, 8, 3, 0, 0, 0]);
  // Two colours used: their RGB, their alpha.
  assert.deepEqual([...chunks.PLTE!], [0, 0, 0, 255, 255, 255]);
  assert.deepEqual([...chunks.tRNS!], [0, 255]);
  assert.deepEqual([...inflateSync(chunks.IDAT!)], [0, 0, 1, 1, 0, 0, 1, 0, 0, 1]);
});

test('base64: as Node writes it; isPgsUrl: Jellyfin\'s PGS address only', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 255]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + 13) & 0xff);
    assert.equal(base64(bytes), Buffer.from(bytes).toString('base64'));
  }
  assert.equal(isPgsUrl('https://tv.example/Videos/a/a/Subtitles/6/0/Stream.pgssub?ApiKey=t'), true);
  assert.equal(isPgsUrl('/Videos/a/a/Subtitles/6/0/Stream.pgssub'), true);
  assert.equal(isPgsUrl('/Videos/a/a/Subtitles/1/0/Stream.vtt?ApiKey=t'), false);
});

// ------------------------------------------------------------------ on screen

test('placePgs: the plane scaled and centred on the picture; a film without its bands keeps its subtitles under it', () => {
  const plane = { width: 1920, height: 1080 };
  const image = { uri: '', x: 600, y: 950, width: 720, height: 60 };
  const screen = { width: 1440, height: 810 };
  // The whole picture on a screen of the same shape: three quarters of everything.
  assert.deepEqual(placePgs([image], plane, pictureRect('contain', plane, screen), screen), [{ x: 450, y: 712.5, width: 540, height: 45 }]);
  // A 1920×800 encode (its bands cut off): the plane as wide as the picture, centred on it, the line in the band below.
  const scope = pictureRect('contain', { width: 1920, height: 800 }, screen);
  assert.deepEqual(scope, { x: 0, y: 105, width: 1440, height: 600 });
  assert.deepEqual(placePgs([image], plane, scope, screen), [{ x: 450, y: 712.5, width: 540, height: 45 }]);
  // A 4:3 picture cut from a 16:9 disc: as tall as the picture, wider than it.
  const square = pictureRect('contain', { width: 1440, height: 1080 }, screen);
  assert.deepEqual(placePgs([image], plane, square, screen)[0], { x: 450, y: 712.5, width: 540, height: 45 });
  // A phone held upright: small, and never out of the screen.
  const phone = { width: 390, height: 844 };
  const low = { ...image, y: 1070 };
  const [p] = placePgs([low], plane, pictureRect('contain', plane, phone), phone);
  assert.ok(p!.y + p!.height <= 844 && p!.width < 150);
  const [edge] = placePgs([{ ...image, x: 1900, width: 200 }], plane, pictureRect('cover', plane, phone), phone);
  assert.ok(edge!.x + edge!.width <= 390 + 1e-9 && edge!.x >= 0);
  assert.deepEqual(placePgs([image], { width: 0, height: 0 }, scope, screen), []);
});

test('pictureRect: whole and centred, filling and cropped, stretched', () => {
  const screen = { width: 1000, height: 1000 };
  assert.deepEqual(pictureRect('contain', { width: 2, height: 1 }, screen), { x: 0, y: 250, width: 1000, height: 500 });
  assert.deepEqual(pictureRect('cover', { width: 2, height: 1 }, screen), { x: -500, y: 0, width: 2000, height: 1000 });
  assert.deepEqual(pictureRect('fill', { width: 2, height: 1 }, screen), { x: 0, y: 0, width: 1000, height: 1000 });
  assert.deepEqual(pictureRect('contain', { width: 0, height: 0 }, screen), { x: 0, y: 0, width: 1000, height: 1000 });
});
