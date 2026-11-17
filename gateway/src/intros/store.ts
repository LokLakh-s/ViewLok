// The intros played before a film or a series' first episode (asked 29/12/2026): videos the administrator sends from
// Administration › Réglages › Apparence, kept by this server and played by its apps, all of them (JellyCrowd's played
// only in jellyfin-web, through Jellyfin's cinema mode: its plugin made them Jellyfin items; this server cannot).
//
// Kept in <DATA_DIR>/intros/: intros.json (each video's name, type, size, length, whether it plays, in the list's
// order) and one file per video, named by its id. An MP4 or a WebM only, told by its first bytes: every app plays those
// as they are, so nothing is converted here. A video sent is written beside the others first, then renamed: half a
// video is never listed, and one too big is dropped as soon as it passes the limit.

import { randomBytes } from 'node:crypto';
import { closeSync, createWriteStream, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export type IntroType = 'video/mp4' | 'video/webm';

export interface Intro {
  readonly id: string;
  readonly name: string;
  readonly type: IntroType;
  readonly size: number;
  /** Its length as the administrator's browser read it, in seconds; null when it could not. */
  readonly durationSeconds: number | null;
  readonly enabled: boolean;
  readonly addedAt: string;
}

/** A video's largest size, and how many are kept. */
export const INTRO_MAX_BYTES = 200 * 1024 * 1024;
export const INTRO_MAX_COUNT = 10;
const NAME_MAX = 80;

export type AddRefusal = 'not_editable' | 'full' | 'too_big' | 'empty' | 'not_video';

const EXTENSION: Record<IntroType, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm' };
const ID = /^[0-9a-f]{24}$/;

/**
 * The video's type by its first bytes: an MP4 (or QuickTime) file starts with a box whose type is "ftyp"; a WebM
 * with Matroska's EBML header, whose document type is "webm" (a Matroska .mkv, which browsers do not all play, is not).
 */
export function sniffIntro(head: Uint8Array): IntroType | null {
  const text = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to));
  if (head.length >= 12 && text(4, 8) === 'ftyp') return 'video/mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 && text(4, Math.min(head.length, 64)).includes('webm')) {
    return 'video/webm';
  }
  return null;
}

/** A name to show: the file's own, without its folder, its controls, nor more than NAME_MAX characters. */
export function introName(raw: string | null | undefined): string {
  const base = String(raw ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return [...(clean || 'intro')].slice(0, NAME_MAX).join('');
}

/** A length worth keeping: between 0 and an hour; null otherwise. */
const lengthOf = (seconds: number | null | undefined) =>
  typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 && seconds < 3600 ? Math.round(seconds * 10) / 10 : null;

/** Counts what passes, and fails as soon as it is more than `max`. */
function capped(max: number, seen: { bytes: number }): Transform {
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      seen.bytes += chunk.length;
      if (seen.bytes > max) done(new TooBig());
      else done(null, chunk);
    },
  });
}

class TooBig extends Error {}

export class IntroStore {
  private list: Intro[] = [];
  /** Videos being received: counted against INTRO_MAX_COUNT with the others. */
  private receiving = 0;

  constructor(private readonly o: { dir: string | null; now: () => Date }) {
    if (!o.dir) return;
    try {
      const read = JSON.parse(readFileSync(join(o.dir, 'intros.json'), 'utf8')) as { intros?: Intro[] };
      // A line whose file went (removed by hand) is dropped.
      this.list = (read.intros ?? []).filter((x) => ID.test(x.id) && x.type in EXTENSION && this.exists(x));
    } catch {
      // None yet, or unreadable: no intro.
    }
  }

  /** Whether videos can be kept: a data folder is given. */
  get editable(): boolean {
    return this.o.dir !== null;
  }

  all(): readonly Intro[] {
    return this.list;
  }

  /** The videos that play, in the list's order. */
  playing(): readonly Intro[] {
    return this.list.filter((x) => x.enabled);
  }

  /** A video's file, to send; null: no such video. */
  file(id: string): { path: string; size: number; type: IntroType } | null {
    const found = this.list.find((x) => x.id === id);
    if (!found || !this.o.dir) return null;
    const path = this.pathOf(found);
    try {
      return { path, size: statSync(path).size, type: found.type };
    } catch {
      return null;
    }
  }

  /**
   * Keeps the video coming in `stream`, at the end of the list and playing; or says why not. `declared` is the size the
   * request announced, refused at once when too big.
   */
  async add(stream: Readable, o: { name?: string | null; durationSeconds?: number | null; declared?: number | null }): Promise<Intro | AddRefusal> {
    const dir = this.o.dir;
    if (!dir) return 'not_editable';
    if (this.list.length + this.receiving >= INTRO_MAX_COUNT) return 'full';
    if (o.declared != null && o.declared > INTRO_MAX_BYTES) return 'too_big';
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const id = randomBytes(12).toString('hex');
    const part = join(dir, `${id}.part`);
    const seen = { bytes: 0 };
    this.receiving += 1;
    try {
      try {
        await pipeline(stream, capped(INTRO_MAX_BYTES, seen), createWriteStream(part, { mode: 0o600 }));
      } catch (err) {
        rmSync(part, { force: true });
        if (err instanceof TooBig) return 'too_big';
        throw err;
      }
      if (seen.bytes === 0) {
        rmSync(part, { force: true });
        return 'empty';
      }
      const type = sniffIntro(readHead(part));
      if (!type) {
        rmSync(part, { force: true });
        return 'not_video';
      }
      const intro: Intro = {
        id, name: introName(o.name), type, size: seen.bytes, durationSeconds: lengthOf(o.durationSeconds), enabled: true, addedAt: this.o.now().toISOString(),
      };
      renameSync(part, this.pathOf(intro));
      this.list = [...this.list, intro];
      this.write();
      return intro;
    } finally {
      this.receiving -= 1;
    }
  }

  /** Turns a video on or off, or moves it one place up or down; null: no such video. */
  update(id: string, change: { enabled?: boolean; move?: 'up' | 'down' }): Intro | null {
    const at = this.list.findIndex((x) => x.id === id);
    if (at < 0) return null;
    const next = [...this.list];
    if (change.enabled !== undefined) next[at] = { ...next[at]!, enabled: change.enabled };
    const to = change.move === 'up' ? at - 1 : change.move === 'down' ? at + 1 : at;
    if (to !== at && to >= 0 && to < next.length) [next[at], next[to]] = [next[to]!, next[at]!];
    this.list = next;
    this.write();
    return next[to >= 0 && to < next.length ? to : at]!;
  }

  /** Removes a video and its file; false: no such video. */
  remove(id: string): boolean {
    const found = this.list.find((x) => x.id === id);
    if (!found) return false;
    this.list = this.list.filter((x) => x.id !== id);
    this.write();
    rmSync(this.pathOf(found), { force: true });
    return true;
  }

  private pathOf(x: Pick<Intro, 'id' | 'type'>): string {
    return join(this.o.dir!, `${x.id}.${EXTENSION[x.type]}`);
  }

  private exists(x: Intro): boolean {
    try {
      return statSync(this.pathOf(x)).isFile();
    } catch {
      return false;
    }
  }

  private write(): void {
    if (!this.o.dir) return;
    const file = join(this.o.dir, 'intros.json');
    writeFileSync(`${file}.new`, `${JSON.stringify({ intros: this.list }, null, 2)}\n`);
    renameSync(`${file}.new`, file);
  }
}

/** A file's first 64 bytes. */
function readHead(path: string): Uint8Array {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(64);
    const n = readSync(fd, head, 0, 64, 0);
    return head.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

/**
 * The part of a file a Range header asks for (one range of bytes, RFC 9110 §14.1.2): null when there is none or it is
 * not understood (the whole file then), 'unsatisfiable' when it falls outside the file.
 */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    // The last N bytes.
    const n = Number(m[2]);
    if (n === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return 'unsatisfiable';
  return { start, end };
}
