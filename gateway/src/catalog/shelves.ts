// What a film is shelved as, for the members to read (15/11/2026: « La vente secrète des juifs de Roumanie », a
// documentary TMDB calls so, was asked for with « Demander ce film », as if it went to Films; it went to Documentaires).
// The rule is the one that files it (a brick's, from Radarr's lookup): a stand-up show by TMDB's keywords, else a
// documentary by its genre; told only when a brick files it there (Hooks.routedShelf; otherwise the film goes to Films,
// and reads so). The catalogue's titles carry it (Shelf: their page, their card, the request dialog), and so do the
// requests and the member's media, a film's looked up once in TMDB's details and kept.
// A list's titles have no keywords: a stand-up show there reads as its genres say, except in « Spectacles ».
// Courts-métrages (11/12/2026, the administrator's choice): a film of 40 minutes or less by TMDB's runtime (the Oscars'
// line), after the two others (a short documentary stays a documentary: the administrator's choice); a list's titles
// have no runtime, and read as films there.

import type { FastifyBaseLogger } from 'fastify';
import type { CachingTmdbClient } from '../tmdb.js';
import { STAND_UP_GENRE } from '../tmdb.js';

export type MovieShelf = 'standup' | 'documentary' | 'short';

/** A short film lasts this long at most (minutes, TMDB's or Radarr's runtime; 0 or none: not known, not short). */
export const SHORT_FILM_MAX_MINUTES = 40;

export const isShortRuntime = (minutes: unknown): boolean =>
  typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 && minutes <= SHORT_FILM_MAX_MINUTES;

/** TMDB's documentary genre. */
export const DOCUMENTARY_GENRE = 99;
/** TMDB's stand-up keywords: by id ("stand-up comedy", "one-man show": tmdb.ts, STAND_UP_GENRE) and by name. */
const STAND_UP_KEYWORD_IDS = new Set([STAND_UP_GENRE, 6656]);
export const STAND_UP_KEYWORDS = new Set(['stand-up comedy', 'stand-up comedian', 'one-man show', 'one-woman show']);

const list = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []);

/** The shelf of a film from TMDB's own answer: a details' genres, keywords and runtime, or a list's genre ids; null: a film. */
export function tmdbShelf(json: unknown): MovieShelf | null {
  if (typeof json !== 'object' || json === null) return null;
  const j = json as Record<string, unknown>;
  const kw = j.keywords as Record<string, unknown> | undefined;
  const keywords = list(kw?.keywords ?? kw?.results);
  if (keywords.some((k) => STAND_UP_KEYWORD_IDS.has(Number(k.id)) || STAND_UP_KEYWORDS.has(String(k.name ?? '').trim().toLowerCase()))) return 'standup';
  const ids = Array.isArray(j.genre_ids) ? j.genre_ids.map(Number) : list(j.genres).map((g) => Number(g.id));
  if (ids.includes(DOCUMENTARY_GENRE)) return 'documentary';
  return isShortRuntime(j.runtime) ? 'short' : null;
}

/** At most this many films' shelves kept (each a number and a word). */
const MAX_KEPT = 5000;
/** TMDB asked for this many films at a time when shelves are looked up in the background. */
const PARALLEL = 3;

/** The films' shelves for the requests (TMDB's details, English: the cache the creation of a request fills too). */
export class MovieShelves {
  private readonly kept = new Map<number, MovieShelf | null>();
  private readonly pending = new Set<number>();
  private readonly inflight = new Map<number, Promise<void>>();
  private queue: number[] = [];
  private running = 0;

  constructor(
    private readonly tmdb: Pick<CachingTmdbClient, 'details'>,
    /** The shelf as ViewLok files it (Hooks.routedShelf): null, the films'. */
    private readonly routed: (shelf: MovieShelf | null | undefined) => MovieShelf | null,
    private readonly log?: FastifyBaseLogger,
  ) {}

  /** The shelf of a film as filed; null while not known yet (looked up in the background) or a film's. */
  of(tmdbId: number): MovieShelf | null {
    if (!this.kept.has(tmdbId)) {
      this.lookUp([tmdbId]);
      return null;
    }
    return this.routed(this.kept.get(tmdbId));
  }

  /** Looked up in the background, those not known yet (the gateway's start: every film asked for). */
  lookUp(tmdbIds: Iterable<number>): void {
    for (const id of tmdbIds) {
      if (this.kept.has(id) || this.pending.has(id)) continue;
      this.pending.add(id);
      this.queue.push(id);
    }
    while (this.running < PARALLEL && this.queue.length) void this.next();
  }

  /** Looked up now, or the lookup under way waited for (tests; a caller that can wait). */
  async load(tmdbId: number): Promise<MovieShelf | null> {
    if (!this.kept.has(tmdbId)) await this.fetch(tmdbId);
    return this.routed(this.kept.get(tmdbId));
  }

  private async next(): Promise<void> {
    const id = this.queue.shift();
    if (id === undefined) return;
    this.running++;
    try {
      await this.fetch(id);
    } finally {
      this.running--;
      this.pending.delete(id);
      if (this.queue.length) void this.next();
    }
  }

  /** TMDB asked once at a time for a film. */
  private fetch(tmdbId: number): Promise<void> {
    let p = this.inflight.get(tmdbId);
    if (!p) {
      p = this.ask(tmdbId).finally(() => this.inflight.delete(tmdbId));
      this.inflight.set(tmdbId, p);
    }
    return p;
  }

  private async ask(tmdbId: number): Promise<void> {
    try {
      const shelf = tmdbShelf(await this.tmdb.details('movie', tmdbId, 'en-US'));
      if (this.kept.size >= MAX_KEPT) this.kept.delete(this.kept.keys().next().value!);
      this.kept.set(tmdbId, shelf);
    } catch (err) {
      // Not kept: asked again next time (TMDB out of reach, no key).
      this.log?.debug({ tmdbId, err: (err as Error).message }, 'shelves: a film not looked up');
    }
  }
}
