// Two of Jellyfin's internals JellyCrowd called and no API exposes: the score of a parental
// rating (ILocalizationManager.GetRatingScore) and the language lookup (FindLanguageInfo). Ported
// from Jellyfin 12.1, Emby.Server.Implementations/Localization/LocalizationManager.cs (line
// references below), over the same data, extracted by scripts/jellyfin-localization.mjs.
//
// Supposed, not verified: the rating systems are enumerated in file-name order ("0-prefer" first),
// which only decides a rating absent from both the asked country and the US (:478-484).

import data from './jellyfin-localization.json' with { type: 'json' };

export interface RatingScore {
  score: number;
  subScore: number | null;
}

/** CultureDto (MediaBrowser.Model/Globalization/CultureDto.cs). */
export interface Culture {
  name: string;
  displayName: string;
  twoLetter: string;
  threeLetters: string[];
}

const UNRATED = ['n/a', 'unrated', 'not rated', 'nr']; // :32

// _allParentalRatings (:37, LoadAll :126-160): case-insensitive on the country and the rating.
const systems = new Map<string, Map<string, RatingScore | null>>();
for (const system of data.ratings as { country: string; entries: [string, number | null, number | null][] }[]) {
  const dict = new Map<string, RatingScore | null>();
  for (const [rating, score, subScore] of system.entries) dict.set(rating.toLowerCase(), score === null ? null : { score, subScore });
  systems.set(system.country.toLowerCase(), dict);
}

const cultures: Culture[] = (data.cultures as [string, string, string, string[]][]).map(([name, displayName, twoLetter, threeLetters]) => ({
  name, displayName, twoLetter, threeLetters,
}));

/** FindLanguageInfo (:236-263): the first culture matching the name, display name, a three-letter or the two-letter code. */
export function findLanguageInfo(language: string | null | undefined): Culture | null {
  if (!language) return null;
  const l = language.toLowerCase();
  return cultures.find((c) => c.displayName.toLowerCase() === l || c.name.toLowerCase() === l
    || c.threeLetters.some((t) => t.toLowerCase() === l) || c.twoLetter.toLowerCase() === l) ?? null;
}

/** CultureDto.ThreeLetterISOLanguageName: the first three-letter code. */
export const threeLetterOf = (c: Culture | null) => c?.threeLetters[0] ?? null;

const isUnrated = (rating: string) => UNRATED.includes(rating.trim().toLowerCase()); // :424-425

// TryParseRatingAsScore (:569-573): an int, an optional trailing "+".
function parseScore(value: string): number | null {
  const trimmed = value.replace(/\+*$/, '');
  if (!/^\s*[+-]?\d+\s*$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= -(2 ** 31) && n < 2 ** 31 ? n : null;
}

const lookup = (dict: Map<string, RatingScore | null> | undefined, rating: string): { found: boolean; value: RatingScore | null } => {
  if (!dict || !dict.has(rating.toLowerCase())) return { found: false, value: null };
  return { found: true, value: dict.get(rating.toLowerCase()) ?? null };
};

/**
 * GetRatingScore(rating, countryCode) (:374-417). `serverCountry` stands for the server's
 * MetadataCountryCode, used when no country is given (:357-371).
 */
export function ratingScore(rating: string, countryCode: string | null, serverCountry: string): RatingScore | null {
  if (!rating) throw new TypeError('A rating is required.');
  if (isUnrated(rating)) return null;
  const whole = singleRatingScore(rating, countryCode, serverCountry);
  if (whole !== null) return whole;
  const values = rating.split('/').map((v) => v.trim()).filter((v) => v.length > 0);
  if (values.length === 1) return null;
  for (const value of values) {
    if (isUnrated(value)) continue;
    const score = singleRatingScore(value, countryCode, serverCountry);
    if (score !== null) return score;
  }
  return null;
}

// GetSingleRatingScore (:430-494).
function singleRatingScore(input: string, countryCode: string | null, serverCountry: string): RatingScore | null {
  const age = parseScore(input);
  if (age !== null) return { score: age, subScore: null };

  const rating = input.replace(/Rated :/gi, '').replace(/Rated:/gi, '').replace(/Rated /gi, '').trim();

  if (countryCode) {
    const dict = systems.get(countryCode.toLowerCase());
    const hit = lookup(dict, rating);
    if (hit.found) return hit.value;
    if (dict && rating.length > countryCode.length && rating.toLowerCase().startsWith(countryCode.toLowerCase())
      && (rating[countryCode.length] === '-' || rating[countryCode.length] === ':')) {
      const normalized = lookup(dict, rating.slice(countryCode.length + 1).trim());
      if (normalized.found) return normalized.value;
    }
  } else {
    const hit = lookup(systems.get(serverCountry.toLowerCase()), rating);
    if (hit.found) return hit.value;
  }

  const us = lookup(systems.get('us'), rating);
  if (us.found) return us.value;
  for (const dict of systems.values()) {
    const hit = lookup(dict, rating);
    if (hit.found) return hit.value;
  }

  const bySeparator = scoreBySeparator(rating, ':', serverCountry) ?? scoreBySeparator(rating, '-', serverCountry);
  return bySeparator ? bySeparator.result : null;
}

// TryGetRatingScoreBySeparator (:496-561): "US:PG-13", "Germany: FSK-18", "DE-FSK-18".
function scoreBySeparator(rating: string, separator: string, serverCountry: string): { result: RatingScore | null } | null {
  const at = rating.indexOf(separator);
  if (at < 0) return null;
  const countryPart = rating.slice(0, at).trim();
  const ratingPart = rating.slice(at + 1).trim();
  if (ratingPart.length === 0) return null;

  let resolved: string | null = null;
  if (systems.has(countryPart.toLowerCase())) resolved = countryPart;
  else {
    const culture = findLanguageInfo(countryPart);
    if (culture) resolved = culture.twoLetter;
  }

  const countryRatings = resolved !== null ? systems.get(resolved.toLowerCase()) : undefined;
  if (resolved !== null && countryRatings) {
    const hit = lookup(countryRatings, ratingPart);
    if (hit.found) return { result: hit.value };
    const n = parseScore(ratingPart);
    if (n !== null) return { result: { score: n, subScore: null } };
    // Unrated, or unknown to the country's system: unrated either way (:543-554).
    return { result: null };
  }
  return { result: ratingScore(ratingPart, resolved, serverCountry) };
}
