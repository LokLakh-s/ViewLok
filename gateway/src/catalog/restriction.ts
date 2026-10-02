// Parental control in the catalogue (JellyCrowd 1.6, M38 and M43): Jellyfin's own limits on the
// member's account, plus a child account's age; a title above them does not exist for the member.
//   - JC/Services/ContentRestrictionPolicy.cs: combining the limits, the country, the strictest
//     rating, the verdict;
//   - JC/Services/ContentRestrictionService.cs: reading the policy, the TMDB ratings, filtering a
//     list four titles at a time, a title whose rating cannot be read left out;
//   - JC/Services/ChildContentPolicy.cs: the certification ladders of a child's catalogue, the
//     hidden Horror genre.

import type { UserPolicy } from '../jellyfin.js';
import type { CachingTmdbClient } from '../tmdb.js';
import { ratingScore, type RatingScore } from './jellyfin-localization.js';
import { parseCertifications, type CatalogItem, type Genre } from './parse.js';

/** JC/Models/ContentRestriction.cs */
export interface ContentRestriction {
  maxScore: number | null;
  maxSubScore: number | null;
  blockUnratedMovies: boolean;
  blockUnratedShows: boolean;
  /** Set for a child account (never an administrator). */
  childMaxAge: number | null;
}

export const isChild = (r: ContentRestriction) => r.childMaxAge !== null;
export const isRestricted = (r: ContentRestriction) => r.maxScore !== null || r.blockUnratedMovies || r.blockUnratedShows; // :49

/** ContentRestrictionPolicy.Combine (:29-54): the lowest limit wins; a child blocks unrated titles. */
export function combine(maxParentalRating: number | null, maxParentalSubRating: number | null, blockUnratedMovies: boolean,
  blockUnratedShows: boolean, childMaxAge: number | null): ContentRestriction {
  const childAge = childMaxAge !== null ? Math.max(0, childMaxAge) : null;
  let maxScore = maxParentalRating;
  let maxSubScore = maxParentalSubRating;
  if (childAge !== null && (maxScore === null || childAge < maxScore)) {
    maxScore = childAge;
    maxSubScore = null;
  }
  return {
    maxScore,
    maxSubScore: maxScore !== null ? maxSubScore : null,
    blockUnratedMovies: blockUnratedMovies || childAge !== null,
    blockUnratedShows: blockUnratedShows || childAge !== null,
    childMaxAge: childAge,
  };
}

/**
 * ContentRestrictionService.For (:61-77): the member's Jellyfin policy (MaxParentalRating,
 * MaxParentalSubRating, BlockUnratedItems) and, unless an administrator, the child account's age.
 */
export function restrictionFor(policy: UserPolicy | null, childMaxAge: number | null): ContentRestriction {
  const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
  const blocked = Array.isArray(policy?.BlockUnratedItems) ? (policy.BlockUnratedItems as unknown[]) : [];
  const childAge = childMaxAge !== null && policy?.IsAdministrator !== true ? childMaxAge : null;
  return combine(num(policy?.MaxParentalRating), num(policy?.MaxParentalSubRating), blocked.includes('Movie'), blocked.includes('Series'), childAge);
}

const FALLBACK_COUNTRY = 'US';

/** ContentRestrictionPolicy.RatingsFor (:63-80): the server's country, else the US. */
export function ratingsFor(byCountry: Map<string, string[]>, country: string | null): { country: string; ratings: string[] } {
  const code = !country || !country.trim() ? FALLBACK_COUNTRY : country.trim().toUpperCase();
  const own = byCountry.get(code);
  if (own && own.length > 0) return { country: code, ratings: own };
  const us = byCountry.get(FALLBACK_COUNTRY);
  if (us && us.length > 0) return { country: FALLBACK_COUNTRY, ratings: us };
  return { country: code, ratings: [] };
}

/** ContentRestrictionPolicy.Strictest (:88-103): highest score, then highest sub-score. */
export function strictest(scores: RatingScore[]): RatingScore | null {
  let s: RatingScore | null = null;
  for (const x of scores) {
    if (s === null || x.score > s.score || (x.score === s.score && (x.subScore ?? 0) > (s.subScore ?? 0))) s = x;
  }
  return s;
}

/** ContentRestrictionPolicy.IsAllowed (:115-134). */
export function isAllowed(r: ContentRestriction, score: number | null, subScore: number | null, isMovie: boolean): boolean {
  if (score === null) return !(isMovie ? r.blockUnratedMovies : r.blockUnratedShows);
  if (r.maxScore === null) return true;
  if (score !== r.maxScore) return score < r.maxScore;
  return r.maxSubScore === null || (subScore ?? 0) <= r.maxSubScore;
}

export class ContentRestrictionService {
  constructor(private readonly tmdb: CachingTmdbClient, private readonly serverCountry: () => Promise<string>) {}

  /** IsAllowedAsync (:80-96); throws when TMDB or Jellyfin cannot answer. */
  async isAllowed(r: ContentRestriction, mediaType: string, tmdbId: number): Promise<boolean> {
    if (!isRestricted(r)) return true;
    const isMovie = mediaType === 'movie';
    const byCountry = parseCertifications(await this.tmdb.certifications(isMovie ? 'movie' : 'tv', tmdbId), isMovie);
    const server = await this.serverCountry();
    const { country, ratings } = ratingsFor(byCountry, server);
    const best = strictest(ratings.flatMap((rating) => ratingScore(rating, country, server) ?? []));
    return isAllowed(r, best?.score ?? null, best?.subScore ?? null, isMovie);
  }

  /** FilterAsync (:99-130): four lookups at a time; a rating that cannot be read hides the title. */
  async filter(r: ContentRestriction, items: CatalogItem[]): Promise<CatalogItem[]> {
    if (!isRestricted(r) || items.length === 0) return items;
    const verdicts = new Array<boolean>(items.length).fill(false);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        try {
          verdicts[i] = await this.isAllowed(r, items[i]!.MediaType, items[i]!.TmdbId);
        } catch {
          verdicts[i] = false;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
    return items.filter((_, i) => verdicts[i]);
  }
}

// ---- a child's catalogue (ChildContentPolicy.cs)

const HORROR = 27;
const LADDERS: Record<string, Record<number, string>> = {
  US: { 0: 'G', 10: 'PG', 12: 'PG-13', 16: 'R' },
  GB: { 0: 'U', 10: 'PG', 12: '12', 16: '15' },
  FR: { 0: 'U', 10: '10', 12: '12', 16: '16' },
  DE: { 0: '0', 10: '6', 12: '12', 16: '16' },
  ES: { 0: 'APTA', 10: '7', 12: '12', 16: '16' },
  NL: { 0: 'AL', 10: '6', 12: '12', 16: '16' },
  BR: { 0: 'L', 10: '10', 12: '12', 16: '16' },
};

// BucketTier (:90-108): an age rounded up to 0, 10, 12 or 16.
const tier = (age: number) => (age <= 0 ? 0 : age <= 10 ? 10 : age <= 12 ? 12 : 16);

/** CertificationFor (:40-56): the country's ladder, else the US one. */
export function certificationFor(country: string | null | undefined, maxAge: number): { country: string; certification: string } {
  const t = tier(maxAge);
  const code = !country || !country.trim() ? 'US' : country.trim().toUpperCase();
  const ladder = LADDERS[code];
  if (ladder && ladder[t] !== undefined) return { country: code, certification: ladder[t]! };
  return { country: 'US', certification: LADDERS.US![t]! };
}

/** VisibleGenres (:63-67): Horror hidden. */
export const visibleGenres = (genres: Genre[]) => genres.filter((g) => g.Id !== HORROR);

/** AllowedGenres (:75-87): Horror taken out of the asked genres. */
export function allowedGenres(genres: string | null | undefined): string | null {
  if (!genres || !genres.trim()) return null;
  const kept = genres.split(',').map((g) => g.trim()).filter((g) => g.length > 0 && g !== String(HORROR));
  return kept.length > 0 ? kept.join(',') : null;
}
