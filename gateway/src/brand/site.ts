// The site's own brand, set by its administrator (docs/VERSION-PUBLIQUE.md, decision 22, 29/12/2026): its name, its
// colour and its pictures, in Administration › Serveur › Marque, over the brand this server bears (brand/index.ts). Its
// name replaces the brand's wherever the members read it (notifications, e-mails, the server's answer to the apps);
// what the administrator alone reads (errors, the devices Jellyfin lists) keeps the software's. A server whose brand
// is fixed (brand.siteBrand false) has none: its view says so, and every change is refused.
//
// Kept in <DATA_DIR>/brand/: brand.json (the name, the colour, each picture's type and version) and one file per
// picture. Each picture is checked here as the app checks it before sending (lib/siteBrand.ts there): its type by its
// first bytes, its size, its width and height read from its header.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brand } from './index.js';

export type PictureType = 'image/png' | 'image/jpeg' | 'image/webp';

/** The pictures an administrator may set, and what each must be. */
export interface PictureRule {
  readonly types: readonly PictureType[];
  readonly maxBytes: number;
  /** Why the picture does not fit, in a few words; null: it does. */
  readonly fits: (width: number, height: number) => string | null;
}

const MB = 1024 * 1024;
const square = (min: number) => (w: number, h: number) =>
  Math.abs(w - h) > Math.max(w, h) * 0.02 ? 'it must be square' : w < min ? `it must be ${min} × ${min} px at least` : null;
/** The e-mails' banner: 1200 × 493, as the brand's own (assets/mail/banner.jpg). */
const BANNER_RATIO = 1200 / 493;

export const PICTURES = {
  /** The mark, beside the name and alone (the sidebar, the sign-in page, the tab and the phone's icon by default). */
  Logo: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: square(512) },
  /** The same for the light themes; none: the logo. */
  LogoLight: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: square(512) },
  /** The name drawn; none: the name written in the app's lettering. */
  Wordmark: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: (w, h) => (h < 120 ? 'it must be 120 px high at least' : w > h * 6 || w < h ? 'it must be 1 to 6 times as wide as it is high' : null) },
  WordmarkLight: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: (w, h) => (h < 120 ? 'it must be 120 px high at least' : w > h * 6 || w < h ? 'it must be 1 to 6 times as wide as it is high' : null) },
  /** The browser tab's icon; none: the logo. */
  Favicon: { types: ['image/png'], maxBytes: 256 * 1024, fits: square(64) },
  /** On top of the e-mails; none: the brand's. A mail client reads neither WebP nor transparency well. */
  MailBanner: {
    types: ['image/jpeg', 'image/png'], maxBytes: MB,
    fits: (w, h) => (w < 1200 ? 'it must be 1200 px wide at least' : Math.abs(w / h - BANNER_RATIO) > BANNER_RATIO * 0.03 ? 'it must be 1200 × 493 px, or as wide for its height' : null),
  },
  /** Behind the sign-in page, darkened; none: its plain background. */
  SignInBackground: {
    types: ['image/jpeg', 'image/webp', 'image/png'], maxBytes: 4 * MB,
    fits: (w, h) => (w < h ? 'it must be wider than it is high' : w < 1280 || h < 720 ? 'it must be 1280 × 720 px at least' : null),
  },
} as const satisfies Record<string, PictureRule>;

export type PictureKind = keyof typeof PICTURES;
export const PICTURE_KINDS = Object.keys(PICTURES) as PictureKind[];
export const isPictureKind = (kind: string): kind is PictureKind => Object.hasOwn(PICTURES, kind);

/** The largest picture's base64, in its JSON body. */
export const PICTURE_BODY_LIMIT = Math.ceil((4 * MB * 4) / 3) + 64 * 1024;

/** A picture's type, by its first bytes. */
export function pictureType(b: Buffer): PictureType | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Its width and height, from its header (PNG's IHDR, a JPEG's first frame, WebP's VP8, VP8L or VP8X); null: unread. */
export function pictureSize(b: Buffer, type: PictureType): { width: number; height: number } | null {
  if (type === 'image/png') {
    return b.length >= 24 && b.subarray(12, 16).toString('latin1') === 'IHDR' ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;
  }
  if (type === 'image/webp') {
    const chunk = b.subarray(12, 16).toString('latin1');
    if (chunk === 'VP8X' && b.length >= 30) return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (chunk === 'VP8L' && b.length >= 25 && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    }
    return null;
  }
  // A JPEG: its segments up to the first frame's (SOF0 to SOF15, but DHT, JPG and DAC).
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

const TYPE_NAMES: Record<PictureType, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP' };

/** Why a picture cannot be the `kind`, in a sentence for the administrator's screen; null: it can. */
export function refusal(kind: PictureKind, bytes: Buffer): string | null {
  const rule: PictureRule = PICTURES[kind];
  const type = pictureType(bytes);
  const names = rule.types.map((t) => TYPE_NAMES[t]);
  if (!type || !rule.types.includes(type)) return `The picture must be a ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0]}.`;
  if (bytes.length > rule.maxBytes) return `The picture must be ${rule.maxBytes >= MB ? `${rule.maxBytes / MB} MB` : `${rule.maxBytes / 1024} KB`} at most.`;
  const size = pictureSize(bytes, type);
  if (!size || size.width < 1 || size.height < 1) return 'The picture cannot be read.';
  const why = rule.fits(size.width, size.height);
  return why ? `The picture is ${size.width} × ${size.height} px: ${why}.` : null;
}

/** The name's longest length: it holds in the sidebar beside the logo. */
export const NAME_MAX = 24;
const ACCENT = /^#[0-9a-f]{6}$/;
const EXTENSION: Record<PictureType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

interface Saved {
  name?: string;
  accent?: string;
  pictures: Partial<Record<PictureKind, { type: PictureType; version: string; width: number; height: number }>>;
}

/** A picture as GET /Brand says it: its version (in its address, so that a browser keeps it for good) and its size. */
export interface PictureView {
  Version: string;
  Width: number;
  Height: number;
}

/** What GET /Brand answers: each picture the administrator set (absent: none, the brand's own then). */
export interface BrandView {
  Editable: boolean;
  Name: string | null;
  Accent: string | null;
  Pictures: Partial<Record<PictureKind, PictureView>>;
}

export class SiteBrand {
  private saved: Saved = { pictures: {} };

  /** `dir`: where its files are; null: kept in memory (tests); `editable`: the brand this server bears allows one. */
  constructor(private readonly o: { dir: string | null; editable: boolean }) {
    if (!o.editable || !o.dir) return;
    try {
      const read = JSON.parse(readFileSync(join(o.dir, 'brand.json'), 'utf8')) as Partial<Saved>;
      this.saved = { ...read, pictures: { ...read.pictures } };
      for (const kind of Object.keys(this.saved.pictures)) if (!isPictureKind(kind)) delete (this.saved.pictures as Record<string, unknown>)[kind];
    } catch {
      // None yet, or unreadable: the brand's own.
    }
  }

  get editable(): boolean {
    return this.o.editable;
  }

  /** The name the members read: the administrator's, else the brand's. */
  name(): string {
    return this.saved.name || brand.name;
  }

  view(): BrandView {
    if (!this.o.editable) return { Editable: false, Name: null, Accent: null, Pictures: {} };
    const pictures: Partial<Record<PictureKind, PictureView>> = {};
    for (const [kind, p] of Object.entries(this.saved.pictures)) pictures[kind as PictureKind] = { Version: p.version, Width: p.width, Height: p.height };
    return { Editable: true, Name: this.saved.name ?? null, Accent: this.saved.accent ?? null, Pictures: pictures };
  }

  /**
   * The name and the colour: undefined leaves one as it is, null or '' gives the brand's back. Returns why it is
   * refused, or null.
   */
  setText(change: { name?: string | null; accent?: string | null }): string | null {
    if (!this.o.editable) return FIXED;
    const next = { ...this.saved };
    if (change.name !== undefined) {
      const name = (change.name ?? '').replace(/\s+/g, ' ').trim();
      if ([...name].length > NAME_MAX) return `The name must be ${NAME_MAX} characters at most.`;
      if (/[<>\u0000-\u001f\u007f]/.test(name)) return 'The name cannot hold < or >.';
      if (name) next.name = name;
      else delete next.name;
    }
    if (change.accent !== undefined) {
      const accent = (change.accent ?? '').trim().toLowerCase();
      if (accent && !ACCENT.test(accent)) return 'The colour must be written #rrggbb.';
      if (accent) next.accent = accent;
      else delete next.accent;
    }
    this.saved = next;
    this.write();
    return null;
  }

  /** A picture set: why it is refused, or null. */
  setPicture(kind: PictureKind, bytes: Buffer): string | null {
    if (!this.o.editable) return FIXED;
    const why = refusal(kind, bytes);
    if (why) return why;
    const type = pictureType(bytes)!;
    const { width, height } = pictureSize(bytes, type)!;
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    const before = this.saved.pictures[kind];
    if (this.o.dir) {
      mkdirSync(this.o.dir, { recursive: true, mode: 0o700 });
      const file = join(this.o.dir, `${kind}.${EXTENSION[type]}`);
      writeFileSync(`${file}.new`, bytes);
      renameSync(`${file}.new`, file);
      if (before && before.type !== type) rmSync(join(this.o.dir, `${kind}.${EXTENSION[before.type]}`), { force: true });
    } else {
      this.memory.set(kind, bytes);
    }
    this.saved = { ...this.saved, pictures: { ...this.saved.pictures, [kind]: { type, version, width, height } } };
    this.write();
    return null;
  }

  /** A picture taken away: the brand's own again. */
  removePicture(kind: PictureKind): string | null {
    if (!this.o.editable) return FIXED;
    const before = this.saved.pictures[kind];
    if (!before) return null;
    const pictures = { ...this.saved.pictures };
    delete pictures[kind];
    this.saved = { ...this.saved, pictures };
    this.write();
    if (this.o.dir) rmSync(join(this.o.dir, `${kind}.${EXTENSION[before.type]}`), { force: true });
    else this.memory.delete(kind);
    return null;
  }

  /** A picture's file, with its type and version; null: none (or its file gone). */
  picture(kind: PictureKind): { bytes: Buffer; type: PictureType; version: string } | null {
    const p = this.o.editable ? this.saved.pictures[kind] : undefined;
    if (!p) return null;
    try {
      const bytes = this.o.dir ? readFileSync(join(this.o.dir, `${kind}.${EXTENSION[p.type]}`)) : this.memory.get(kind);
      return bytes ? { bytes, type: p.type, version: p.version } : null;
    } catch {
      return null;
    }
  }

  private readonly memory = new Map<PictureKind, Buffer>();

  private write(): void {
    if (!this.o.dir) return;
    mkdirSync(this.o.dir, { recursive: true, mode: 0o700 });
    const file = join(this.o.dir, 'brand.json');
    writeFileSync(`${file}.new`, `${JSON.stringify(this.saved, null, 2)}\n`);
    renameSync(`${file}.new`, file);
  }
}

const FIXED = "This server's brand is fixed.";

/** The site's brand the server's texts read (notify/strings.ts, notify/email.ts, serverinfo.ts); none: the brand's. */
let current: SiteBrand | null = null;

/** Makes `site` the one the server's texts read (app.ts); null: none again (tests). */
export function useSiteBrand(site: SiteBrand | null): void {
  current = site;
}

/** The name the members read. */
export const siteName = (): string => current?.name() ?? brand.name;

/** The e-mails' banner the administrator set: its address under the API, with its version; null: the brand's. */
export function mailBannerPath(): string | null {
  const v = current?.view().Pictures.MailBanner;
  return v ? `/Brand/Picture/MailBanner?v=${v.Version}` : null;
}
