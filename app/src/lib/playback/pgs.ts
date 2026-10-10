// PGS (Blu-ray's Presentation Graphic Stream, "PGSSUB"): the picture subtitles of many films, read here so that the
// device draws them over the video, rather than Jellyfin burning them into a picture it must then convert (asked
// 23/10/2026: as little work as possible for the server). Jellyfin serves the track as the file has it
// (…/Subtitles/{index}/0/Stream.pgssub: the .sup format, each segment after "PG" and its times in 90 kHz).
//
// A track is a run of display sets: a presentation (PCS: which objects go where, with which palette), windows (WDS),
// palettes (PDS: colours as Y, Cr, Cb and alpha), objects (ODS: run-length coded pictures, possibly in fragments) and an
// end (END). A set without objects clears the screen. Palettes and objects live on through an epoch (a set marked
// "epoch start" begins one), so a set may only change a palette (a fade) or move an object. What is read: each set's
// time, objects and palette; a picture is decoded only when it shows (pgsImages), as an indexed PNG image, which both
// the web page and the Android app draw (an <img>, an <Image>).

/** A picture, its fragments joined: run-length coded palette indexes. */
export interface PgsObject {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface PgsPlaced {
  object: PgsObject;
  /** Where the picture (or its cropped part) goes in the plane. */
  x: number;
  y: number;
  crop: { x: number; y: number; width: number; height: number } | null;
}

export interface PgsDisplay {
  /** Seconds, in the video's time. */
  start: number;
  end: number;
  /** 256 colours, 4 bytes each (red, green, blue, alpha); an entry never defined is transparent. */
  palette: Uint8Array;
  objects: PgsPlaced[];
}

export interface PgsTrack {
  /** The plane the positions are in: the video's size on the disc. */
  width: number;
  height: number;
  displays: PgsDisplay[];
}

const TICKS_PER_SECOND = 90_000;
/** How long a last set shows when nothing clears it. */
const LAST_SHOWN_SECONDS = 10;

const PCS = 0x16;
const WDS = 0x17;
const PDS = 0x14;
const ODS = 0x15;
const END = 0x80;

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** A palette entry in RGBA: BT.709 for HD planes, BT.601 below (as FFmpeg reads them), limited range. */
function setColour(palette: Uint8Array, entry: number, y: number, cr: number, cb: number, alpha: number, hd: boolean) {
  const l = 1.164 * (y - 16);
  const u = cb - 128;
  const v = cr - 128;
  const at = entry * 4;
  palette[at] = clamp(l + (hd ? 1.793 : 1.596) * v);
  palette[at + 1] = clamp(l - (hd ? 0.213 : 0.392) * u - (hd ? 0.533 : 0.813) * v);
  palette[at + 2] = clamp(l + (hd ? 2.112 : 2.017) * u);
  palette[at + 3] = alpha;
}

function joined(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A .sup track's display sets, as long as it reads as one (it stops at the first segment that does not). */
export function parsePgs(bytes: Uint8Array): PgsTrack {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byte = (at: number) => view.getUint8(at);
  let width = 0;
  let height = 0;
  const palettes = new Map<number, Uint8Array>();
  const objects = new Map<number, PgsObject>();
  const pending = new Map<number, { width: number; height: number; parts: Uint8Array[] }>();
  type Ref = { id: number; x: number; y: number; crop: PgsPlaced['crop'] };
  let set: { start: number; paletteId: number; refs: Ref[] } | null = null;
  const displays: PgsDisplay[] = [];

  let p = 0;
  while (p + 13 <= bytes.length && byte(p) === 0x50 && byte(p + 1) === 0x47) {
    const pts = view.getUint32(p + 2);
    const type = byte(p + 10);
    const start = p + 13;
    const end = start + view.getUint16(p + 11);
    if (end > bytes.length) break;
    if (type === PCS && end - start >= 11) {
      width = view.getUint16(start);
      height = view.getUint16(start + 2);
      // An epoch starts afresh: no palette nor object of the one before.
      if (byte(start + 7) & 0x80) {
        palettes.clear();
        objects.clear();
        pending.clear();
      }
      const refs: Ref[] = [];
      let q = start + 11;
      for (let i = 0; i < byte(start + 10) && q + 8 <= end; i++) {
        const cropped = (byte(q + 3) & 0x40) !== 0;
        const ref: Ref = { id: view.getUint16(q), x: view.getUint16(q + 4), y: view.getUint16(q + 6), crop: null };
        q += 8;
        if (cropped && q + 8 <= end) {
          ref.crop = { x: view.getUint16(q), y: view.getUint16(q + 2), width: view.getUint16(q + 4), height: view.getUint16(q + 6) };
          q += 8;
        }
        refs.push(ref);
      }
      set = { start: pts / TICKS_PER_SECOND, paletteId: byte(start + 9), refs };
    } else if (type === PDS && end - start >= 2) {
      // A new array each time: the sets shown before keep the colours they had.
      const before = palettes.get(byte(start));
      const palette = before ? new Uint8Array(before) : new Uint8Array(1024);
      for (let q = start + 2; q + 5 <= end; q += 5) setColour(palette, byte(q), byte(q + 1), byte(q + 2), byte(q + 3), byte(q + 4), height > 576);
      palettes.set(byte(start), palette);
    } else if (type === ODS && end - start >= 4) {
      const id = view.getUint16(start);
      const sequence = byte(start + 3);
      if (sequence & 0x80) {
        if (end - start >= 11) pending.set(id, { width: view.getUint16(start + 7), height: view.getUint16(start + 9), parts: [bytes.subarray(start + 11, end)] });
      } else {
        pending.get(id)?.parts.push(bytes.subarray(start + 4, end));
      }
      const done = sequence & 0x40 ? pending.get(id) : undefined;
      if (done) {
        objects.set(id, { width: done.width, height: done.height, data: joined(done.parts) });
        pending.delete(id);
      }
    } else if (type === END && set) {
      // The set before shows until this one.
      const shown = displays.at(-1);
      if (shown && shown.end === Infinity) shown.end = set.start;
      const palette = palettes.get(set.paletteId);
      const placed = set.refs.flatMap((r) => {
        const object = objects.get(r.id);
        return object && object.width > 0 && object.height > 0 ? [{ object, x: r.x, y: r.y, crop: r.crop }] : [];
      });
      if (placed.length && palette) displays.push({ start: set.start, end: Infinity, palette, objects: placed });
      set = null;
    } else if (type !== WDS && type !== PCS && type !== PDS && type !== ODS && type !== END) {
      break;
    }
    p = end;
  }
  const last = displays.at(-1);
  if (last && last.end === Infinity) last.end = last.start + LAST_SHOWN_SECONDS;
  return { width, height, displays: displays.filter((d) => d.end > d.start) };
}

/** The set showing at `seconds`, if any. */
export function pgsDisplayAt(track: PgsTrack, seconds: number): PgsDisplay | null {
  const list = track.displays;
  let lo = 0;
  let hi = list.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.start <= seconds) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const display = list[found];
  return display && seconds < display.end ? display : null;
}

/** A picture's palette indexes, row after row (what a line leaves out stays 0). */
export function decodeRle(o: PgsObject): Uint8Array {
  const out = new Uint8Array(o.width * o.height);
  const d = o.data;
  let x = 0;
  let y = 0;
  let i = 0;
  while (i < d.length && y < o.height) {
    let colour = d[i++] ?? 0;
    let run = 1;
    if (colour === 0) {
      const b = d[i++] ?? 0;
      if (b === 0) {
        x = 0;
        y++;
        continue;
      }
      run = b & 0x3f;
      if (b & 0x40) run = (run << 8) | (d[i++] ?? 0);
      colour = b & 0x80 ? d[i++] ?? 0 : 0;
    }
    const n = Math.min(run, o.width - x);
    if (n > 0) out.fill(colour, y * o.width + x, y * o.width + x + n);
    x += run;
  }
  return out;
}

// ------------------------------------------------------------ PNG

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, from: number, to: number): number {
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes bits as DEFLATE wants them: low bit first, Huffman codes high bit first. */
class Bits {
  private out: number[] = [];
  private acc = 0;
  private n = 0;
  put(value: number, count: number) {
    this.acc |= value << this.n;
    this.n += count;
    while (this.n >= 8) {
      this.out.push(this.acc & 0xff);
      this.acc >>>= 8;
      this.n -= 8;
    }
  }
  code(code: number, length: number) {
    let reversed = 0;
    for (let i = 0; i < length; i++) reversed |= ((code >> i) & 1) << (length - 1 - i);
    this.put(reversed, length);
  }
  bytes(): number[] {
    if (this.n > 0) this.out.push(this.acc & 0xff);
    this.acc = 0;
    this.n = 0;
    return this.out;
  }
}

/** DEFLATE's fixed code for a literal or length symbol. */
function symbol(bits: Bits, s: number) {
  if (s < 144) bits.code(0x30 + s, 8);
  else if (s < 256) bits.code(0x190 + s - 144, 9);
  else if (s < 280) bits.code(s - 256, 7);
  else bits.code(0xc0 + s - 280, 8);
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];

/**
 * zlib data in one fixed-code block, repeats of the byte before as matches at distance 1: what a subtitle's picture
 * is made of (long runs of a transparent colour), at a small part of its size, without a compression library.
 */
export function zlibRuns(raw: Uint8Array): Uint8Array {
  const bits = new Bits();
  bits.put(1, 1);
  bits.put(1, 2);
  let i = 0;
  while (i < raw.length) {
    let run = 0;
    if (i > 0) while (run < 258 && i + run < raw.length && raw[i + run] === raw[i - 1]) run++;
    if (run >= 3) {
      let code = LENGTH_BASE.length - 1;
      while (LENGTH_BASE[code]! > run) code--;
      symbol(bits, 257 + code);
      const extra = LENGTH_EXTRA[code]!;
      if (extra) bits.put(run - LENGTH_BASE[code]!, extra);
      bits.code(0, 5);
      i += run;
    } else {
      symbol(bits, raw[i]!);
      i++;
    }
  }
  symbol(bits, 256);
  let a = 1;
  let b = 0;
  for (let k = 0; k < raw.length; k++) {
    a = (a + raw[k]!) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  return Uint8Array.from([0x78, 0x01, ...bits.bytes(), adler >>> 24, (adler >>> 16) & 0xff, (adler >>> 8) & 0xff, adler & 0xff]);
}

/** An indexed PNG image: the indexes, the palette's colours and their transparency. */
export function indexedPng(width: number, height: number, indexes: Uint8Array, palette: Uint8Array): Uint8Array {
  let colours = 1;
  for (const index of indexes) if (index >= colours) colours = index + 1;
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) raw.set(indexes.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  const plte = new Uint8Array(colours * 3);
  const trns = new Uint8Array(colours);
  for (let c = 0; c < colours; c++) {
    plte.set(palette.subarray(c * 4, c * 4 + 3), c * 3);
    trns[c] = palette[c * 4 + 3] ?? 0;
  }
  const ihdr = new Uint8Array(13);
  const h = new DataView(ihdr.buffer);
  h.setUint32(0, width);
  h.setUint32(4, height);
  ihdr.set([8, 3, 0, 0, 0], 8);
  const chunks: [string, Uint8Array][] = [['IHDR', ihdr], ['PLTE', plte], ['tRNS', trns], ['IDAT', zlibRuns(raw)], ['IEND', new Uint8Array(0)]];
  const out = new Uint8Array(8 + chunks.reduce((n, [, d]) => n + 12 + d.length, 0));
  const v = new DataView(out.buffer);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let at = 8;
  for (const [type, data] of chunks) {
    v.setUint32(at, data.length);
    for (let k = 0; k < 4; k++) out[at + 4 + k] = type.charCodeAt(k);
    out.set(data, at + 8);
    v.setUint32(at + 8 + data.length, crc32(out, at + 4, at + 8 + data.length));
    at += 12 + data.length;
  }
  return out;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += BASE64.charAt((n >> 18) & 63) + BASE64.charAt((n >> 12) & 63);
    out += i + 1 < bytes.length ? BASE64.charAt((n >> 6) & 63) : '=';
    out += i + 2 < bytes.length ? BASE64.charAt(n & 63) : '=';
  }
  return out;
}

// ------------------------------------------------------------ on screen

export interface PgsImage {
  /** A data: URL (PNG). */
  uri: string;
  /** In the plane. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The sets drawn last: one is shown for seconds, then the next; a seek back finds the one before still there. */
const drawn = new Map<PgsDisplay, PgsImage[]>();
const DRAWN_KEPT = 8;

/** A set's pictures, decoded (each object, or its cropped part). */
export function pgsImages(display: PgsDisplay): PgsImage[] {
  const kept = drawn.get(display);
  if (kept) return kept;
  const images = display.objects.flatMap(({ object, x, y, crop }): PgsImage[] => {
    let indexes = decodeRle(object);
    let width = object.width;
    let height = object.height;
    if (crop) {
      const cx = Math.min(crop.x, width);
      const cy = Math.min(crop.y, height);
      const cw = Math.min(crop.width, width - cx);
      const ch = Math.min(crop.height, height - cy);
      const part = new Uint8Array(cw * ch);
      for (let row = 0; row < ch; row++) part.set(indexes.subarray((cy + row) * width + cx, (cy + row) * width + cx + cw), row * cw);
      indexes = part;
      width = cw;
      height = ch;
    }
    if (!width || !height) return [];
    return [{ uri: `data:image/png;base64,${base64(indexedPng(width, height, indexes, display.palette))}`, x, y, width, height }];
  });
  drawn.set(display, images);
  if (drawn.size > DRAWN_KEPT) drawn.delete(drawn.keys().next().value as PgsDisplay);
  return images;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a set's pictures go on screen. The plane is the video as the disc has it: scaled with the picture as the
 * screen shows it, at the same proportions, and centred on it; a film whose black bands were cut off still has its
 * subtitles where the disc put them (under the picture, in what is now the screen's band). Kept inside the screen.
 */
export function placePgs(images: readonly PgsImage[], plane: { width: number; height: number }, picture: Rect, screen: { width: number; height: number }): Rect[] {
  if (!plane.width || !plane.height) return [];
  const scale = Math.max(picture.width / plane.width, picture.height / plane.height);
  const left = picture.x + picture.width / 2 - (plane.width * scale) / 2;
  const top = picture.y + picture.height / 2 - (plane.height * scale) / 2;
  return images.map((image) => {
    const width = image.width * scale;
    const height = image.height * scale;
    return {
      x: Math.max(0, Math.min(left + image.x * scale, screen.width - width)),
      y: Math.max(0, Math.min(top + image.y * scale, screen.height - height)),
      width,
      height,
    };
  });
}

/** A PGS track as Jellyfin serves it beside the video (…/Stream.pgssub). */
export const isPgsUrl = (url: string) => /\/Stream\.pgssub(\?|$)/i.test(url);
