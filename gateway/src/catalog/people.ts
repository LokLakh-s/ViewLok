// A person's page (asked 19/10/2026, decided 20/10/2026: rows as a music app's artist page, the biography from Wikipédia
// first, TMDB's when Wikipédia has nothing): who they are, from TMDB; their biography, the introduction of their
// Wikipédia article in the member's language (Wikidata gives its title), else TMDB's in that language, else none.
// Wikipédia's text is CC BY-SA: the page says where it comes from, with the link. Kept a week in memory (a day when
// there is no article); a failure is not kept, and leaves TMDB's.

import type { FastifyBaseLogger } from 'fastify';
import { brand } from '../brand/index.js';

/** Wikimedia asks every client to say who it is, with a way to reach it. */
export const WIKIMEDIA_USER_AGENT = brand.userAgent;
const FOUND_TTL_MS = 7 * 24 * 3600_000;
const NONE_TTL_MS = 24 * 3600_000;
const MAX_ENTRIES = 1000;
const TIMEOUT_MS = 8000;

export interface Biography {
  Text: string;
  Source: 'wikipedia' | 'tmdb';
  /** The article (Wikipédia), to read on and as the source the licence asks for. */
  Url: string | null;
}

export interface WikipediaOptions {
  log: FastifyBaseLogger;
  fetchFn?: typeof fetch;
  now?: () => number;
  /** For tests: Wikidata's and Wikipédia's addresses ("{lang}" stands for the language). */
  wikidataUrl?: string;
  wikipediaUrl?: string;
}

/** The text as a reader wants it: the pronunciation in brackets left out, the paragraphs kept, nothing empty. */
export function cleanExtract(text: string): string {
  return text
    .replace(/\s*\(\/[^)]*\/\)/g, '')
    .replace(/\s*\(\s*\)/g, '')
    .split(/\n+/).map((p) => p.trim()).filter(Boolean).join('\n\n');
}

export class WikipediaBios {
  private readonly cache = new Map<string, { expiry: number; value: { text: string; url: string } | null }>();
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly wikidata: string;
  private readonly wikipedia: string;

  constructor(private readonly o: WikipediaOptions) {
    this.fetchFn = o.fetchFn ?? fetch;
    this.now = o.now ?? Date.now;
    this.wikidata = o.wikidataUrl ?? 'https://www.wikidata.org/w/api.php';
    this.wikipedia = o.wikipediaUrl ?? 'https://{lang}.wikipedia.org/w/api.php';
  }

  private async json(url: string): Promise<unknown> {
    const r = await this.fetchFn(url, { headers: { 'user-agent': WIKIMEDIA_USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  /** The introduction of the Wikipédia article of a Wikidata item, in `lang` ("fr"); null when there is none. Throws on a failure. */
  private async fetchLead(wikidataId: string, lang: string): Promise<{ text: string; url: string } | null> {
    const site = `${lang}wiki`;
    const entity = await this.json(`${this.wikidata}?${new URLSearchParams({ action: 'wbgetentities', ids: wikidataId, props: 'sitelinks', sitefilter: site, format: 'json' })}`);
    const title = (entity as { entities?: Record<string, { sitelinks?: Record<string, { title?: string }> }> }).entities?.[wikidataId]?.sitelinks?.[site]?.title;
    if (!title) return null;
    const query = new URLSearchParams({
      action: 'query', prop: 'extracts|info', inprop: 'url', exintro: '1', explaintext: '1', redirects: '1', titles: title, format: 'json', formatversion: '2',
    });
    const answer = await this.json(`${this.wikipedia.replace('{lang}', lang)}?${query}`);
    const page = (answer as { query?: { pages?: { extract?: string; fullurl?: string; missing?: boolean }[] } }).query?.pages?.[0];
    const text = page && !page.missing && page.extract ? cleanExtract(page.extract) : '';
    return text && page?.fullurl ? { text, url: page.fullurl } : null;
  }

  /** The Wikipédia introduction, kept; null when there is none or Wikipédia cannot be reached (then not kept). */
  async lead(wikidataId: string | null, language: string): Promise<{ text: string; url: string } | null> {
    const lang = (language.split('-')[0] ?? '').toLowerCase();
    if (!wikidataId || !/^[a-z]{2,3}$/.test(lang)) return null;
    const key = `${wikidataId}|${lang}`;
    const hit = this.cache.get(key);
    if (hit && hit.expiry > this.now()) return hit.value;
    let value: { text: string; url: string } | null;
    try {
      value = await this.fetchLead(wikidataId, lang);
    } catch (err) {
      this.o.log.warn({ wikidataId, lang, err: (err as Error).message }, 'person page: Wikipédia could not be reached');
      return null;
    }
    if (this.cache.size >= MAX_ENTRIES) {
      const now = this.now();
      for (const [k, v] of this.cache) if (v.expiry <= now) this.cache.delete(k);
      while (this.cache.size >= MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(key, { expiry: this.now() + (value ? FOUND_TTL_MS : NONE_TTL_MS), value });
    return value;
  }

  /** The biography to show: Wikipédia's introduction, else TMDB's text, else none. */
  async biography(person: { WikidataId: string | null; Biography: string | null }, language: string): Promise<Biography | null> {
    const wiki = await this.lead(person.WikidataId, language);
    if (wiki) return { Text: wiki.text, Source: 'wikipedia', Url: wiki.url };
    return person.Biography ? { Text: person.Biography, Source: 'tmdb', Url: null } : null;
  }
}
