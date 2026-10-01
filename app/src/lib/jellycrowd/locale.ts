// The language TMDB answers in and the region of a child account's age filter. ViewLok's
// own language decides the language (titles and summaries match the interface); the region
// comes from the browser's language when it names one ("fr-BE" → BE), as JellyCrowd's own
// pages do (catalog.js: REGION), else from the interface language.

export interface ContentLocale {
  /** A full locale, as JellyCrowd expects it: "fr-FR", "en-US". */
  language: string;
  /** ISO 3166-1: "FR", "US". */
  region: string;
}

const LOCALES: Record<string, string> = { fr: 'fr-FR', en: 'en-US' };

export function contentLocale(lang: string, browserLanguages: readonly string[]): ContentLocale {
  const language = LOCALES[lang] ?? 'en-US';
  const fromBrowser = browserLanguages
    .map((tag) => String(tag ?? ''))
    .find((tag) => tag.slice(0, 2).toLowerCase() === lang && /^[a-z]{2}-[a-z]{2}$/i.test(tag));
  const region = (fromBrowser ?? language).slice(3).toUpperCase();
  return { language, region };
}
