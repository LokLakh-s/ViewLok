// The site's own brand (the server's brand/site.ts; docs/VERSION-PUBLIQUE.md, decision 22): the name, the colour and the
// pictures its administrator set in Administration › Serveur › Marque. Read from the server before anything else (the
// sign-in page bears them; GET /Brand needs no account) and kept on the device, for the next start and offline: the app
// starts with what it kept, then takes what the server says. None (the server's brand is fixed, or not read yet): the
// brand this app bears (brand/).
//
// What each picture must be is checked here before it is sent, as the server checks it again (PICTURE_RULES).

import { useSyncExternalStore } from 'react';
import { brand } from '@/brand';
import { gatewayUrl } from './config';
import { persistentStore } from './storage';
import type { KeyValueStore } from './storageCore';

export const PICTURE_KINDS = ['Logo', 'LogoLight', 'Wordmark', 'WordmarkLight', 'Favicon', 'MailBanner', 'SignInBackground'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

export interface SiteBrand {
  /** Whether its administrator may set it; false: fixed by the brand the server bears (a server of its own brand). */
  readonly editable: boolean;
  /** Its name; null: the brand's. */
  readonly name: string | null;
  /** Its colour, the members' theme until they pick one; null: the brand's. */
  readonly accent: string | null;
  /** Each picture's version and size; absent: none. */
  readonly pictures: Partial<Record<PictureKind, SitePicture>>;
}

export interface SitePicture {
  readonly version: string;
  readonly width: number;
  readonly height: number;
}

export const NO_SITE_BRAND: SiteBrand = { editable: false, name: null, accent: null, pictures: {} };

/** GET /Brand's answer (and what was kept of it); null: not one. */
export function parseSiteBrand(json: unknown): SiteBrand | null {
  if (!json || typeof json !== 'object') return null;
  const v = json as Record<string, unknown>;
  if (typeof v.Editable !== 'boolean') return null;
  const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
  const accent = text(v.Accent);
  const pictures: Partial<Record<PictureKind, SitePicture>> = {};
  const given = v.Pictures && typeof v.Pictures === 'object' ? (v.Pictures as Record<string, unknown>) : {};
  for (const kind of PICTURE_KINDS) {
    const p = given[kind] as { Version?: unknown; Width?: unknown; Height?: unknown } | undefined;
    if (!p || typeof p.Version !== 'string' || !/^[0-9a-f]{6,64}$/.test(p.Version)) continue;
    const [width, height] = [Number(p.Width), Number(p.Height)];
    if (width > 0 && height > 0) pictures[kind] = { version: p.Version, width, height };
  }
  return {
    editable: v.Editable,
    name: text(v.Name)?.slice(0, 40) ?? null,
    accent: accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : null,
    pictures,
  };
}

/** Where it is kept on the device: the server's answer as it came. */
const KEY = 'lokview.siteBrand';

let store: KeyValueStore = persistentStore;
const read = (): SiteBrand => {
  try {
    return parseSiteBrand(JSON.parse(store.get(KEY) ?? 'null')) ?? NO_SITE_BRAND;
  } catch {
    return NO_SITE_BRAND;
  }
};
let current: SiteBrand = read();
const listeners = new Set<() => void>();

/** The site's brand now. */
export const siteBrand = (): SiteBrand => current;

/** The name the app bears now: the administrator's, else the brand's ({brand} in the texts, i18n/). */
export const siteBrandName = (): string => current.name ?? brand.name;

/** Its colour, when the administrator set one. */
export const siteAccent = (): string | null => current.accent;

/** A picture's address on the server, with its version (the browser keeps it for good); null: none. */
export function pictureUrl(kind: PictureKind, of: SiteBrand = current): string | null {
  const p = of.pictures[kind];
  return p ? `${gatewayUrl()}/Brand/Picture/${kind}?v=${p.version}` : null;
}

/** Takes the server's answer: kept, and told to whoever listens (ui/: the lockup, the tab, the theme). */
export function setSiteBrand(next: SiteBrand): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  const pictures = Object.fromEntries(Object.entries(next.pictures).map(([k, p]) => [k, { Version: p.version, Width: p.width, Height: p.height }]));
  store.set(KEY, JSON.stringify({ Editable: next.editable, Name: next.name, Accent: next.accent, Pictures: pictures }));
  listeners.forEach((l) => l());
}

export function onSiteBrand(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The site's brand, drawn again when it changes. */
export const useSiteBrand = (): SiteBrand => useSyncExternalStore(onSiteBrand, siteBrand, siteBrand);

/** Reads it from the server (the app's start; the administrator's screen after a change elsewhere). Unread: kept as it was. */
export async function loadSiteBrand(fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<SiteBrand> {
  const base = gatewayUrl();
  if (!base) return current;
  try {
    const res = await fetchFn(`${base}/Brand`, { signal, headers: { accept: 'application/json' } });
    const found = res.ok ? parseSiteBrand(await res.json()) : null;
    if (found) setSiteBrand(found);
  } catch {
    // Offline, or a server without one: what was kept.
  }
  return current;
}

/** For the tests: another store, read again. */
export function storeForTests(next: KeyValueStore): void {
  store = next;
  current = read();
}

// ---- what each picture must be (the server's brand/site.ts PICTURES, the same rules)

type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';
const MB = 1024 * 1024;

/** Why a picture does not fit (server.branding.site.why): `min` in pixels; `max` in bytes (heavy) or times as wide (wide). */
export type Misfit = { why: 'type' | 'heavy' | 'square' | 'small' | 'high' | 'wide' | 'banner' | 'landscape' | 'unread'; min?: number; max?: number };

export interface PictureRule {
  readonly types: readonly ImageType[];
  readonly maxBytes: number;
  readonly fits: (width: number, height: number) => Misfit | null;
}

const square = (min: number) => (w: number, h: number): Misfit | null =>
  Math.abs(w - h) > Math.max(w, h) * 0.02 ? { why: 'square' } : w < min ? { why: 'small', min } : null;
const lettering = (w: number, h: number): Misfit | null => (h < 120 ? { why: 'high', min: 120 } : w > h * 6 || w < h ? { why: 'wide', max: 6 } : null);
const BANNER_RATIO = 1200 / 493;

export const PICTURE_RULES: Record<PictureKind, PictureRule> = {
  Logo: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: square(512) },
  LogoLight: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: square(512) },
  Wordmark: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: lettering },
  WordmarkLight: { types: ['image/png', 'image/webp'], maxBytes: MB, fits: lettering },
  Favicon: { types: ['image/png'], maxBytes: 256 * 1024, fits: square(64) },
  MailBanner: {
    types: ['image/jpeg', 'image/png'], maxBytes: MB,
    fits: (w, h) => (w < 1200 ? { why: 'small', min: 1200 } : Math.abs(w / h - BANNER_RATIO) > BANNER_RATIO * 0.03 ? { why: 'banner' } : null),
  },
  SignInBackground: {
    types: ['image/jpeg', 'image/webp', 'image/png'], maxBytes: 4 * MB,
    fits: (w, h) => (w < h ? { why: 'landscape' } : w < 1280 || h < 720 ? { why: 'small', min: 1280 } : null),
  },
};

/** Why a picture cannot be the `kind`, or null: its type as the file says, its size in bytes and pixels. */
export function misfit(kind: PictureKind, type: string, bytes: number, width: number, height: number): Misfit | null {
  const rule = PICTURE_RULES[kind];
  if (!(rule.types as readonly string[]).includes(type)) return { why: 'type' };
  if (bytes > rule.maxBytes) return { why: 'heavy', max: rule.maxBytes };
  if (!(width > 0 && height > 0)) return { why: 'unread' };
  return rule.fits(width, height);
}

/** The name's longest length (the server's NAME_MAX): it holds in the sidebar beside the logo. */
export const SITE_NAME_MAX = 24;
