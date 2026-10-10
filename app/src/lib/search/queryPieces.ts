// The library's search in pieces (asked 21/10/2026, with the catalogue's: gateway/src/catalog/queries.ts, the same rule).
// Words the server knows nothing of (« La Révolution française - 2ème partie : Les Années terribles », as SensCritique
// names it; the library keeps both parts as one film, « La Révolution française ») are tried again: without the part's
// number (« 2ème partie », « partie 2 », « Part II », « vol. 2 »…), then each piece around « - » or « : », in their order.

const ORDINAL = String.raw`(?:\d+|[ivx]+)\s*(?:e|è|ème|eme|er|ère|ere|re|nd|rd|st|th)?`;
const ORDINAL_WORD = String.raw`(?:premi[eè]re?|deuxi[eè]me|seconde?|troisi[eè]me|quatri[eè]me|first|second|third|fourth)`;
const UNIT = String.raw`(?:partie|part|volet|volume|vol\.?|chapitre|chapter|tome)`;
const NUMBER = String.raw`(?:\d+|[ivx]+|un|deux|trois|quatre|one|two|three|four)`;
/** A word's characters (no \p{L} nor lookbehind: the Android app's engine, Hermes, may not have them). */
const WORD = '0-9A-Za-zÀ-ÖØ-öø-ÿŒœ';
/** A part's number with its word, either way round: « 2ème partie », « seconde partie », « Part Two », « vol. 2 ». */
const PART = new RegExp(String.raw`(^|[^${WORD}])(?:(?:${ORDINAL}|${ORDINAL_WORD})\s+${UNIT}|${UNIT}\s*${NUMBER})(?![${WORD}])`, 'gi');
/** Between a title's pieces: a dash between spaces (not Spider-Man's), a colon, a bar. */
const SEPARATOR = /\s+[-–\u2014]\s+|\s*[:|]\s*|\s*[–\u2014]\s*/;
/** The shortest words a search takes (Recherche's). */
const MIN_LENGTH = 2;
/** The searches at most, the typed one included. */
const MAX_QUERIES = 4;

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–\u2014:|,.;]+|[\s\-–\u2014:|,.;]+$/g, '');

/** The searches to try in turn while none finds anything: the typed words first, as they are. */
export function searchQueries(query: string): string[] {
  const pieces = query.replace(PART, '$1 ').split(SEPARATOR).map(tidy).filter((p) => p.length >= MIN_LENGTH);
  const out = [query];
  const seen = new Set([tidy(query).toLowerCase()]);
  for (const q of [tidy(pieces.join(' ')), ...pieces]) {
    if (q.length < MIN_LENGTH || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push(q);
  }
  return out.slice(0, MAX_QUERIES);
}
