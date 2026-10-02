// GET Catalog/… (JC/Api/CatalogController.cs): every route for members, behind the visibility
// and rate-limit filters (:21-27). TMDB failures are 503 ProblemDetails (:969-983).

import type { FastifyReply, FastifyRequest } from 'fastify';
import { brand } from '../brand/index.js';
import type { Caller } from '../api/caller.js';
import { message, notFound, ok, problem, query, queryDouble, queryInt, routeInt } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { MemberPolicy } from '../members/policy.js';
import { TmdbError } from '../tmdb.js';
import type { MemberLibrary } from './member-library.js';
import type { WikipediaBios } from './people.js';
import type { SagaRegistry } from './saga-registry.js';
import { restrictionFor, type ContentRestriction } from './restriction.js';
import { seasonRangeActive, seasonRangeValid, type CatalogService } from './service.js';

const MEDIA_TYPE = "The 'mediaType' must be 'movie' or 'tv'.";

/** A series' states as ViewLok names them (its library's "Diffusion"), as TMDB's with_status codes (Returning 0, Planned 1,
 * In Production 2, Ended 3, Canceled 4, Pilot 5): ended counts the cancelled ones, as Jellyfin's "Ended" does. */
const TMDB_STATUS: Record<string, readonly number[]> = { continuing: [0], ended: [3, 4], upcoming: [1, 2, 5] };

/** `seriesStatus=continuing,ended` → "0|3|4" (any of them); null when none is known. */
export function tmdbStatus(value: string | undefined | null): string | null {
  const codes = new Set<number>();
  for (const part of (value ?? '').split(',')) for (const c of TMDB_STATUS[part.trim()] ?? []) codes.add(c);
  return codes.size ? [...codes].sort((a, b) => a - b).join('|') : null;
}

/** NotConfigured / Upstream (:969-983). The key's place is ViewLok's settings, not JellyCrowd's. */
export async function tmdbCall(reply: FastifyReply, work: () => Promise<unknown>): Promise<unknown> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof TmdbError) {
      return err.kind === 'not_configured'
        ? problem(reply, 503, `The TMDB API key is not configured. Set it in ${brand.name}'s settings.`)
        : problem(reply, 503, 'The TMDB service is currently unreachable.');
    }
    throw err;
  }
}

/** What else seeds "Pour toi" (social/likes.ts: the member's likes). */
export type LikedSeeds = (caller: Caller) => Promise<readonly { mediaType: string; tmdbId: number }[]>;

export function catalogRoutes(
  r: Router, catalog: CatalogService, policy: MemberPolicy, library: MemberLibrary, liked: LikedSeeds = async () => [], bios: WikipediaBios | null = null,
  sagas: SagaRegistry | null = null,
) {
  const member = { access: 'member' as const, filters: true };
  // "Disponible" as this member sees the library (member-library.ts).
  const seen = <T extends Parameters<MemberLibrary['markFor']>[1]>(caller: Caller, data: T) => library.markFor(caller, data);
  // ResolveRestrictionAsync (:113-122): Jellyfin's parental control and the child account.
  const restriction = (caller: Caller): ContentRestriction => restrictionFor(caller.policy, policy.childOf(caller.id)?.maxAge ?? null);
  const lang = (req: FastifyRequest) => query(req, 'language');
  const isType = (t: string | undefined) => t === 'movie' || t === 'tv';

  r.get('/Catalog/Trending', member, (req, reply, caller) =>
    tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.trending(restriction(caller), lang(req), query(req, 'region'))))));

  r.get('/Catalog/Search', member, (req, reply, caller) => {
    const q = query(req, 'query');
    if (q === undefined || !q.trim()) return message(reply, 400, "The 'query' parameter is required.");
    const page = queryInt(req, 'page');
    return tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.search(restriction(caller), q, lang(req), page))));
  });

  // ViewLok only (22/10/2026): the sagas of films in the library, each part shown as a film (saga-registry.ts).
  r.get('/Catalog/Sagas', member, async (_req, reply) => ok(reply, sagas ? await sagas.list() : { FilmsLibraryId: null, Sagas: [] }));

  r.get('/Catalog/Details/:mediaType/:tmdbId', member, (req, reply, caller) => {
    const { mediaType, tmdbId } = req.params as { mediaType: string; tmdbId: string };
    const id = routeInt(tmdbId);
    if (id === null) return notFound(reply);
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    return tmdbCall(reply, async () => {
      const item = await seen(caller, await catalog.details(restriction(caller), mediaType, id, lang(req)));
      return item ? ok(reply, item) : notFound(reply);
    });
  });

  // ViewLok only (20/10/2026): a person's page (catalog/people.ts).
  r.get('/Catalog/Person/:personId', member, (req, reply, caller) => {
    const id = routeInt((req.params as { personId: string }).personId);
    if (id === null || id <= 0) return notFound(reply);
    return tmdbCall(reply, async () => {
      let page: Awaited<ReturnType<CatalogService['person']>>;
      try {
        page = await catalog.person(restriction(caller), id, lang(req));
      } catch (err) {
        if (err instanceof TmdbError && err.status === 404) return notFound(reply);
        throw err;
      }
      if (!page) return notFound(reply);
      const { WikidataId: _wikidata, Biography: tmdbBiography, ...who } = page.person;
      const language = lang(req) ?? 'en-US';
      const biography = bios ? await bios.biography(page.person, language) : tmdbBiography ? { Text: tmdbBiography, Source: 'tmdb', Url: null } : null;
      return ok(reply, { ...who, Biography: biography, Credits: await seen(caller, page.credits) });
    });
  });

  r.get('/Catalog/Collection/:collectionId', member, (req, reply, caller) => {
    const id = routeInt((req.params as { collectionId: string }).collectionId);
    if (id === null) return notFound(reply);
    return tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.collection(restriction(caller), id, lang(req)))));
  });

  r.get('/Catalog/Related/:mediaType/:tmdbId', member, (req, reply, caller) => {
    const { mediaType, tmdbId } = req.params as { mediaType: string; tmdbId: string };
    const id = routeInt(tmdbId);
    if (id === null) return notFound(reply);
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    return tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.related(restriction(caller), mediaType, id, lang(req)))));
  });

  // ViewLok only (asked 15/10/2026), beyond JellyCrowd's: a film's length (`minRuntime`, `maxRuntime`, minutes) and a
  // series' status (`seriesStatus`: continuing, ended, upcoming, comma-separated; TMDB's with_status codes, any of them).
  r.get('/Catalog/Discover', member, (req, reply, caller) => {
    const mediaType = query(req, 'mediaType');
    const minSeasons = queryInt(req, 'minSeasons');
    const maxSeasons = queryInt(req, 'maxSeasons');
    if (mediaType === 'tv' && seasonRangeActive(minSeasons, maxSeasons) && !seasonRangeValid(minSeasons, maxSeasons)) {
      return message(reply, 400, "The season range must be at least 1, with 'minSeasons' not above 'maxSeasons'.");
    }
    const params = {
      mediaType, genres: query(req, 'genres'), minYear: queryInt(req, 'minYear'), maxYear: queryInt(req, 'maxYear'),
      minRating: queryDouble(req, 'minRating'), maxRating: queryDouble(req, 'maxRating'), sortBy: query(req, 'sortBy'), page: queryInt(req, 'page'),
      watchProviders: query(req, 'watchProviders'), watchRegion: query(req, 'watchRegion'), originalLanguage: query(req, 'originalLanguage'),
      originCountry: query(req, 'originCountry'), withPeople: queryInt(req, 'withPeople'), minSeasons, maxSeasons, language: lang(req), region: query(req, 'region'),
      minRuntime: queryInt(req, 'minRuntime'), maxRuntime: queryInt(req, 'maxRuntime'), withStatus: tmdbStatus(query(req, 'seriesStatus')),
    };
    return tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.discover(restriction(caller), params))));
  });

  r.get('/Catalog/Genres/:mediaType', member, (req, reply, caller) => {
    const { mediaType } = req.params as { mediaType: string };
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    return tmdbCall(reply, async () => ok(reply, await catalog.genres(restriction(caller), mediaType, lang(req))));
  });

  // ViewLok only (asked 07/10/2026: what of a series is there, what is left to request): the episodes of a series
  // in the library, none when this member does not see the series.
  const present = async (caller: Caller, tmdbId: number, season: number | null = null) => {
    const seriesId = catalog.seriesItemId(tmdbId);
    return seriesId && (await library.sees(caller, seriesId)) ? catalog.episodesPresent(tmdbId, season) : [];
  };

  r.get('/Catalog/Seasons/:tmdbId', member, (req, reply, caller) => {
    const id = routeInt((req.params as { tmdbId: string }).tmdbId);
    if (id === null) return notFound(reply);
    return tmdbCall(reply, async () => {
      const seasons = await catalog.seasons(id, lang(req));
      const here = await present(caller, id);
      return ok(reply, seasons.map((s) => ({ ...s, PresentEpisodes: here.filter((k) => k.season === s.SeasonNumber).length })));
    });
  });

  r.get('/Catalog/Episodes/:tmdbId/:season', member, (req, reply, caller) => {
    const { tmdbId, season } = req.params as { tmdbId: string; season: string };
    const id = routeInt(tmdbId);
    const n = routeInt(season);
    if (id === null || n === null) return notFound(reply);
    return tmdbCall(reply, async () => {
      const episodes = await catalog.episodes(id, n, lang(req));
      const here = new Set((await present(caller, id, n)).map((k) => k.episode));
      return ok(reply, episodes.map((e) => ({ ...e, Available: here.has(e.EpisodeNumber) })));
    });
  });

  r.get('/Catalog/Providers/:mediaType', member, (req, reply) => {
    const { mediaType } = req.params as { mediaType: string };
    if (!isType(mediaType)) return message(reply, 400, MEDIA_TYPE);
    return tmdbCall(reply, async () => ok(reply, await catalog.providers(mediaType, query(req, 'region'), lang(req))));
  });

  r.get('/Catalog/Calendar', member, (req, reply, caller) =>
    tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.calendar(restriction(caller), caller.id, {
      language: lang(req), region: query(req, 'region'), from: query(req, 'from'), to: query(req, 'to'),
      originalLanguage: query(req, 'originalLanguage'), originCountry: query(req, 'originCountry'),
    })))));

  r.get('/Catalog/Recommendations', member, (req, reply, caller) =>
    tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.recommendations(restriction(caller), caller.id, lang(req), await liked(caller))))));

  r.get('/Catalog/Popular', member, (req, reply, caller) => {
    const limit = queryInt(req, 'limit');
    return tmdbCall(reply, async () => ok(reply, await seen(caller, await catalog.popular(restriction(caller), lang(req), limit))));
  });
}
