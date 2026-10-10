// Interface language. French is the source and the main language; English the first
// translation. The English dictionary has the French one's type, so a missing text fails
// the typecheck.
//
// `t()` is a plain function, usable outside components and in the unit tests (nothing
// here depends on React Native).

import { brand } from '@/brand';
import type { BrandTexts } from '@/brand/types';
import { siteBrandName } from '@/lib/siteBrand';
import fr from './fr';
import en from './en';

export type Lang = 'fr' | 'en';
export const LANGS: Lang[] = ['fr', 'en'];

export type Plural = { one: string; other: string };
type Tree = { [k: string]: string | Plural | Tree };
/** The same shape, any texts: what a translation must provide. */
export type Shape<T> = { [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? Plural : Shape<T[K]> };
type Keys<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string | Plural ? `${P}${K}` : Keys<T[K], `${P}${K}.`>;
}[keyof T & string];
/**
 * The bricks' own texts (bricks/types.ts): each brick adds its namespace to this interface (declaration merging, in
 * its own folder) and its texts with addStrings as its module loads. Without bricks, the core's keys alone.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface BrickStrings {}
export type Key = Keys<typeof fr & BrickStrings>;
export type Params = Record<string, string | number | null | undefined>;

/** The core's texts, those the brand says in its own words in their place (brand/types.ts, texts). */
const spoken = (tree: Tree, own: BrandTexts | undefined): Tree => !own ? tree : {
  ...tree,
  ...Object.fromEntries(Object.entries(own).map(([k, v]) => [k, typeof v === 'string' ? v : spoken(tree[k] as Tree, v)])),
};

const dicts: Record<Lang, Tree> = { fr: spoken(fr, brand.texts?.fr), en: spoken(en, brand.texts?.en) };

/** A brick's texts under its namespace, French and English (the same shape): added once, as its module loads. */
export function addStrings(namespace: string, texts: { fr: Tree; en: Tree }): void {
  dicts.fr[namespace] = texts.fr;
  dicts.en[namespace] = texts.en;
}

/** The browser's language: English for English readers, French for everyone else. */
export function detectLang(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const base = String(tag ?? '').slice(0, 2).toLowerCase();
    if ((LANGS as string[]).includes(base)) return base as Lang;
  }
  return 'fr';
}

function browserLanguages(): string[] {
  const browser = typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  if (browser.length) return browser;
  // The native app (no navigator.language): the device's, as Intl knows it.
  try {
    return [Intl.DateTimeFormat().resolvedOptions().locale].filter(Boolean);
  } catch {
    return [];
  }
}

/** The device's language (what "Automatique" shows). */
export const deviceLang = (): Lang => detectLang(browserLanguages());

let lang: Lang = detectLang(browserLanguages());
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const currentLang = () => lang;
/** For Intl formatting: dates, numbers. */
export const locale = () => (lang === 'fr' ? 'fr-FR' : 'en-US');

/** Switches the language (lib/theme.tsx: the account's). Screens re-read on their next render. */
export function setLang(next: Lang): void {
  lang = next;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

function lookup(tree: Tree, key: string): string | Plural | undefined {
  let node: string | Plural | Tree | undefined = tree;
  for (const part of key.split('.')) {
    if (!node || typeof node === 'string') return undefined;
    node = (node as Tree)[part];
  }
  return node as string | Plural | undefined;
}

/** French: 0 and 1 are singular. English: only 1. */
const isOne = (n: number) => (lang === 'fr' ? Math.abs(n) < 2 : Math.abs(n) === 1);

/** Numbers as the reader writes them: "1 234" or "1,234". */
export const num = (n: number, opts?: Intl.NumberFormatOptions) => n.toLocaleString(locale(), opts);

/**
 * The text of a key, with `{name}` placeholders filled; `{brand}`, the app's name (the site's: lib/siteBrand.ts), always is. A plural entry
 * picks its form from `count`. Numbers are formatted for the language.
 */
export function t(key: Key, params?: Params): string {
  let v = lookup(dicts[lang], key) ?? lookup(dicts.fr, key);
  if (v === undefined) return key;
  if (typeof v !== 'string') v = isOne(Number(params?.count ?? 0)) ? v.one : v.other;
  if (!v.includes('{')) return v;
  return v.replace(/\{(\w+)\}/g, (m, name: string) => {
    if (name === 'brand') return siteBrandName();
    const p = params?.[name];
    return p === undefined || p === null ? m : typeof p === 'number' ? num(p) : p;
  });
}
