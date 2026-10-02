// A .torrent file read: its info hash (the SHA-1 of its bencoded "info" dictionary, as written), its name and its files,
// as qBittorrent lists them. A magnet link's hash.

import { createHash } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** The info hash a magnet link names (hex or base32 in xt=urn:btih:…), hex and lowercase; null: none. */
export function magnetHash(magnet: string): string | null {
  const m = /[?&]xt=urn:btih:([0-9a-z]+)/i.exec(magnet);
  if (!m) return null;
  const raw = m[1]!;
  if (/^[0-9a-f]{40}$/i.test(raw)) return raw.toLowerCase();
  if (!/^[a-z2-7]{32}$/i.test(raw)) return null;
  let bits = '';
  for (const c of raw.toUpperCase()) bits += BASE32.indexOf(c).toString(2).padStart(5, '0');
  let hex = '';
  for (let i = 0; i + 4 <= bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

/** Where a bencoded value starting at `at` ends (its last byte + 1). */
function skip(buf: Buffer, at: number): number {
  const c = buf[at];
  if (c === 0x69) { // i…e
    const end = buf.indexOf(0x65, at);
    if (end < 0) throw new Error('truncated integer');
    return end + 1;
  }
  if (c === 0x6c || c === 0x64) { // l…e, d…e
    let i = at + 1;
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('truncated list');
      i = skip(buf, i);
    }
    return i + 1;
  }
  if (c !== undefined && c >= 0x30 && c <= 0x39) { // <length>:<bytes>
    const colon = buf.indexOf(0x3a, at);
    if (colon < 0) throw new Error('truncated string');
    const length = Number(buf.subarray(at, colon).toString('ascii'));
    if (!Number.isInteger(length) || colon + 1 + length > buf.length) throw new Error('bad string');
    return colon + 1 + length;
  }
  throw new Error('not bencode');
}

/** The span of a .torrent's "info" dictionary; throws when the file is not a torrent. */
function infoSpan(buf: Buffer): [number, number] {
  if (buf[0] !== 0x64) throw new Error('not a torrent');
  let i = 1;
  while (buf[i] !== 0x65) {
    if (i >= buf.length) throw new Error('truncated torrent');
    const keyEnd = skip(buf, i);
    const key = buf.subarray(buf.indexOf(0x3a, i) + 1, keyEnd).toString('latin1');
    const valueEnd = skip(buf, keyEnd);
    if (key === 'info') return [keyEnd, valueEnd];
    i = valueEnd;
  }
  throw new Error('a torrent without info');
}

/** The info hash of a .torrent file; throws when the file is not one. */
export function torrentHash(buf: Buffer): string {
  const [start, end] = infoSpan(buf);
  return createHash('sha1').update(buf.subarray(start, end)).digest('hex');
}

type Bencoded = number | Buffer | Bencoded[] | Map<string, Bencoded>;

/** The bencoded value at `at`, and where it ends. */
function decode(buf: Buffer, at: number): [Bencoded, number] {
  const c = buf[at];
  if (c === 0x69) {
    const end = skip(buf, at);
    return [Number(buf.subarray(at + 1, end - 1).toString('ascii')), end];
  }
  if (c === 0x6c) {
    const list: Bencoded[] = [];
    let i = at + 1;
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('truncated list');
      const [value, next] = decode(buf, i);
      list.push(value);
      i = next;
    }
    return [list, i + 1];
  }
  if (c === 0x64) {
    const dict = new Map<string, Bencoded>();
    let i = at + 1;
    while (buf[i] !== 0x65) {
      if (i >= buf.length) throw new Error('truncated dictionary');
      const [key, afterKey] = decode(buf, i);
      const [value, next] = decode(buf, afterKey);
      dict.set((key as Buffer).toString('utf8'), value);
      i = next;
    }
    return [dict, i + 1];
  }
  const end = skip(buf, at);
  return [buf.subarray(buf.indexOf(0x3a, at) + 1, end), end];
}

export interface TorrentFile {
  /** Its index (qBittorrent's file id). */
  index: number;
  /** Its path, the torrent's name first for a multi-file torrent, as the clients give it. */
  path: string;
  size: number;
}

/** A .torrent's name and files; throws when the file is not one. */
export function torrentFiles(buf: Buffer): { name: string; files: TorrentFile[] } {
  const [start] = infoSpan(buf);
  const info = decode(buf, start)[0];
  if (!(info instanceof Map)) throw new Error('a torrent without info');
  const text = (v: Bencoded | undefined) => (Buffer.isBuffer(v) ? v.toString('utf8') : '');
  const name = text(info.get('name.utf-8')) || text(info.get('name'));
  if (!name) throw new Error('a torrent without a name');
  const list = info.get('files');
  if (!Array.isArray(list)) return { name, files: [{ index: 0, path: name, size: Number(info.get('length') ?? 0) }] };
  const files = list.map((entry, index) => {
    const e = entry as Map<string, Bencoded>;
    const parts = (e.get('path.utf-8') ?? e.get('path') ?? []) as Bencoded[];
    return { index, path: [name, ...parts.map(text)].join('/'), size: Number(e.get('length') ?? 0) };
  });
  return { name, files };
}
