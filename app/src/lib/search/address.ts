// Recherche's address: its mode, its words, its filters and its sort, so that the back
// button, a reload or a shared link find the same page.
//
//   /search?mode=library            "Sur ViewLok": the library, filtered (libraryFilters.ts)
//   /search?mode=catalog            "Tout le catalogue": JellyCrowd's (jellycrowd/discoverFilters.ts,
//                                   plus the type and the genre, as Découvrir had them)
//   /search                         no mode said: the catalogue (asked 19/10/2026; the library before),
//                                   unless the address has a filter only the library knows (an older one)
//   /search?mode=audiobooks         « Livres audio » (11/11/2026): books to ask for as audiobooks (lib/audiobook/
//                                   requests.ts), &lang=eng for English ones (French by default)
//   …&q=dune                        words: a search in any mode
//
// The two modes share a few keys (type, sort, minYear…) with values of their own: a switch
// keeps the words and the kind of title, and drops the rest. Old Découvrir addresses with a
// filter, a genre or words (bookmarks, links) lead to the catalogue mode with the same.

import type { Href } from 'expo-router';
import { FILTER_PARAMS, type DiscoverSort } from '../jellycrowd/discoverFilters';
import type { CatalogMediaType } from '../jellycrowd/types';
import { LIBRARY_PARAMS } from './libraryFilters';

/** The core's modes, or a brick's (bricks/types.ts, BrickSearchMode). */
export type SearchMode = 'library' | 'catalog' | (string & {});

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Filters only the library has: an address with one and no mode is a library one (from before 19/10/2026). */
const LIBRARY_ONLY: readonly string[] = LIBRARY_PARAMS.filter((k) => !(FILTER_PARAMS as readonly string[]).includes(k) && k !== 'type');

/** The mode the address asks for; null when it says none (the page then takes its default, the catalogue). `bricks`: their modes. */
export function parseMode(params: Params, bricks: readonly string[] = []): SearchMode | null {
  const mode = first(params.mode);
  if (mode === 'catalog' || mode === 'library' || (mode && bricks.includes(mode))) return mode;
  const said = (k: string) => (first(params[k]) ?? '') !== '';
  return first(params.type) === 'series' || first(params.type) === 'all' || LIBRARY_ONLY.some(said) ? 'library' : null;
}

/** The catalogue mode's own keys: the type, then JellyCrowd's filters (the genres among them). */
export const CATALOG_PARAMS = ['type', ...FILTER_PARAMS] as const;

/** Every key of the page but the words. */
const ALL_KEYS: readonly string[] = [...new Set<string>(['mode', 'lang', ...LIBRARY_PARAMS, ...CATALOG_PARAMS])];

/** Recherche in a mode, with its words and parameters (a brick's mode: its own address). */
export const searchHref = (params: Record<string, string | undefined>): Href => href(params);

function href(params: Record<string, string | undefined>): Href {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return `/search${s ? `?${s}` : ''}` as Href;
}

/** Recherche's library mode, with words or not. */
export const librarySearchHref = (q?: string): Href => href({ mode: 'library', q });

/**
 * The catalogue mode: words, a type, a genre, a sort, a platform, a person's filmography.
 * The filters' own keys (years…) pass as they are; the default sort (popularity) is left out.
 */
export function catalogSearchHref(o: {
  q?: string;
  type?: CatalogMediaType;
  genre?: number;
  sort?: DiscoverSort;
  provider?: number;
  person?: number;
  name?: string;
} = {}): Href {
  return href({
    mode: 'catalog',
    q: o.q || undefined,
    type: o.type,
    genre: o.genre ? String(o.genre) : undefined,
    sort: o.sort && o.sort !== 'popularity' ? o.sort : undefined,
    provider: o.provider ? String(o.provider) : undefined,
    person: o.person ? String(o.person) : undefined,
    name: o.person && o.name ? o.name : undefined,
  });
}

/** A person's titles on ViewLok (asked 15/10/2026): the library filtered by them, whatever their part. */
export const personTitlesHref = (personId: string, name: string): Href => href({ mode: 'library', pid: personId, pname: name || undefined });

/** A person's filmography: the catalogue filtered by them (their films: Discover with withPeople). */
export const filmographyHref = (personId: number, name: string): Href => catalogSearchHref({ person: personId, name });

/**
 * The address's parameters after a switch of mode: the words stay, and the kind of title
 * (films stay films, series stay series: "series" here, "tv" in the catalogue); the rest goes.
 */
export function switchModeParams(params: Params, to: SearchMode): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = Object.fromEntries(ALL_KEYS.map((k) => [k, undefined]));
  const type = first(params.type);
  out.mode = to;
  // A brick's mode keeps the words only (the books, a brick).
  const wordsOnly = (m: string | undefined) => !!m && m !== 'library' && m !== 'catalog';
  if (wordsOnly(to) || wordsOnly(first(params.mode))) return out;
  if (to === 'catalog') {
    if (type === 'series') out.type = 'tv';
  } else if (type === 'tv') {
    out.type = 'series';
  } else if (type === 'movie') {
    out.type = 'movie';
  }
  return out;
}

/** A brick's mode of Recherche (bricks/types.ts, BrickSearchMode): its address, with what it reads there. */
export const searchModeHref = (mode: string, params: Record<string, string | undefined> = {}): Href => href({ mode, ...params });

/** Everything off but the mode and the words (the catalogue's "Tout effacer" keeps the type and the genre itself). */
export const clearedParams = (keys: readonly string[]): Record<string, undefined> => Object.fromEntries(keys.map((k) => [k, undefined]));

/**
 * An old Découvrir address (words, a type, a genre or a filter: the grid and the search moved
 * to Recherche): the same in the catalogue mode; null when it has none of them.
 */
export function legacyDiscoverHref(params: Params): Href | null {
  const keys = ['q', ...CATALOG_PARAMS];
  const kept: Record<string, string | undefined> = { mode: 'catalog' };
  let any = false;
  for (const k of keys) {
    const v = first(params[k]);
    if (v === undefined || v === '') continue;
    kept[k] = v;
    any = true;
  }
  return any ? href(kept) : null;
}
