// The server's texts (notifications, e-mails, bell), JellyCrowd's own (strings.en.json,
// strings.fr.json) looked up as JC/Services/ServerStrings.cs does: the language's text, else the
// English one, else the key (:34-54).
//
// Which language: JellyCrowd used its global `Language` setting and turned "auto" into English
// (ServerStrings.Normalize, :62-78), so every notification of the production server was English
// although "auto" was meant to follow each member (2-membres §0.1). ViewLok keeps the setting:
//   - a language code ("fr", "en", "fr-FR"…): imposed on every notification (with JellyCrowd's
//     English fallback, key by key, for a language ViewLok has no texts in);
//   - "auto" (the default): each member's own language, as their app declared it; French when it
//     is unknown, or when ViewLok has no texts in it, and for the channels nobody owns (Discord,
//     the admins' mailbox, the other webhooks).

import { siteName } from '../brand/site.js';
import en from './strings.en.json' with { type: 'json' };
import fr from './strings.fr.json' with { type: 'json' };

export type Translate = (key: string) => string;

/** The texts, {brand} in each: the site's name when read (stringsFor); the other placeholders are filled by who sends them. */
const CATALOGS: Record<string, Record<string, string>> = { en, fr };

/** A brick's own texts (bricks.ts), added when its module loads: a key the core has stays as it is. */
export function addStrings(texts: Record<'en' | 'fr', Record<string, string>>): void {
  for (const [lang, own] of Object.entries(texts)) CATALOGS[lang] = { ...own, ...CATALOGS[lang] };
}

/** The language ViewLok falls back to. */
export const DEFAULT_LANGUAGE = 'fr';

/** ServerStrings.Normalize's two letters ("fr-FR" → "fr"), or null when it is not a language code. */
export function twoLetters(language: string | null | undefined): string | null {
  if (!language || !language.trim()) return null;
  let lang = language.trim().toLowerCase();
  const dash = lang.indexOf('-');
  if (dash > 0) lang = lang.slice(0, dash);
  return /^[a-z]{2}$/.test(lang) ? lang : null;
}

/** Whether ViewLok has texts in the language. */
export const hasTexts = (language: string) => language in CATALOGS;

/**
 * The language of a notification: the imposed one, else the member's, else French.
 * @param setting  The `Language` setting.
 * @param member   The member's declared language (null: unknown, or a channel nobody owns).
 */
export function notificationLanguage(setting: string | null | undefined, member: string | null): string {
  const imposed = twoLetters(setting);
  if (imposed) return imposed;
  const own = twoLetters(member);
  return own && hasTexts(own) ? own : DEFAULT_LANGUAGE;
}

/** ServerStrings.For (:34-54). */
export function stringsFor(language: string): Translate {
  const catalog = CATALOGS[language] ?? {};
  return (key) => (catalog[key] || CATALOGS.en![key] || key).replaceAll('{brand}', siteName());
}

/** The TMDB language that matches (details used to enrich an e-mail or a Discord message). */
export const tmdbLanguage = (language: string) => (language === 'fr' ? 'fr-FR' : language === 'en' ? 'en-US' : language);
