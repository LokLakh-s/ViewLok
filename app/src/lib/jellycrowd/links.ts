// Links that leave ViewLok, as JellyCrowd shows them (LokLakh-s/JellyCrowd 1.4.3.0):
//   - a title's pages on TMDB and IMDb (Web/catalog.js, openModal: "TMDB" always, "IMDb"
//     once the details give an ImdbId);
//   - the admin's Discord invite and support page (Web/header.js, loadConfigLang and
//     insertHeaderLinks: GET Settings/Language, DiscordInviteUrl and SupportLinkUrl, each
//     shown only when set, wherever JellyCrowd itself is shown).
// They open in a new tab, rel="noopener noreferrer". Only http(s) addresses are kept: an
// admin's typo never becomes a script link.
//
// Pure, tested in test/jellycrowd-explore.test.ts.

import type { LanguageSettingDto } from './types';

/** A title's page on TMDB: https://www.themoviedb.org/movie/603. */
export function tmdbTitleUrl(mediaType: string, tmdbId: number): string | null {
  if ((mediaType !== 'movie' && mediaType !== 'tv') || !Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  return `https://www.themoviedb.org/${mediaType}/${tmdbId}`;
}

/** A title's page on IMDb: https://www.imdb.com/title/tt0133093 (null without a well-formed id). */
export function imdbTitleUrl(imdbId: string | null | undefined): string | null {
  const id = String(imdbId ?? '').trim();
  return /^tt\d+$/.test(id) ? `https://www.imdb.com/title/${id}` : null;
}

/** An address an admin typed, kept only if it is a well-formed http(s) one. */
export function externalUrl(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

export interface CommunityLinks {
  discord: string | null;
  support: string | null;
}

/** The Discord and support links of the instance (blank: not shown). */
export function communityLinks(settings: Partial<LanguageSettingDto> | null | undefined): CommunityLinks {
  return { discord: externalUrl(settings?.DiscordInviteUrl), support: externalUrl(settings?.SupportLinkUrl) };
}
