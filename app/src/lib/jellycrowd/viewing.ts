// The member's viewing preferences (JellyCrowd 1.6: ViewingController.cs, AutoRequestsController.cs;
// its page Web/viewing.js and the switch of Web/requests.js), served by ViewLok's server:
//   - the version each request is fetched in - original (VO), dubbed (VF with a French dub),
//     original with subtitles (VOSTFR) - which also sets the member's Jellyfin playback settings;
//   - the subtitle languages added when a request becomes available (5 at most);
//   - the automatic request of the next season (on the "Mes demandes" page, as JellyCrowd's);
// each only when the administrator offers it.

import type { Key } from '@/i18n';
import type { JellyCrowdClient } from './client';

export type LanguagePreference = '' | 'original' | 'dubbed' | 'subtitled';

/** JellyCrowd's ViewingPrefsDto. */
export interface ViewingPrefsDto {
  LanguagePreferencesAvailable: boolean;
  SubtitleDownloadsAvailable: boolean;
  /** Two letters: the dub's language (the admin's DubbedLanguage, else the server's metadata language). */
  DubLanguage: string;
  LanguagePreference: LanguagePreference | string;
  SubtitleLanguages: string[];
}

/** JellyCrowd's AutoNextSeasonDto. */
export interface AutoNextSeasonDto {
  Available: boolean;
  Enabled: boolean;
  EpisodesLeft: number;
}

/** catalog.lib.js SUBTITLE_LANGUAGES, in its order. */
export const SUBTITLE_LANGUAGES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'ja', 'ko', 'zh', 'ru', 'ar', 'pl', 'sv', 'da', 'no', 'fi', 'tr', 'he', 'hi'] as const;
/** catalog.lib.js MAX_SUBTITLE_LANGUAGES (ViewingController.cs:33). */
export const MAX_SUBTITLE_LANGUAGES = 5;

export const VERSIONS: readonly LanguagePreference[] = ['', 'original', 'dubbed', 'subtitled'];

/** catalog.lib.js versionLabelKey: with a French dub, the familiar VO / VF / VOSTFR words. */
export function versionLabelKey(version: string, dub: string): Key {
  const french = dub.toLowerCase() === 'fr';
  if (version === 'original') return 'member.viewing.versionOriginal';
  if (version === 'dubbed') return french ? 'member.viewing.versionDubbedFr' : 'member.viewing.versionDubbed';
  if (version === 'subtitled') return french ? 'member.viewing.versionSubtitledFr' : 'member.viewing.versionSubtitled';
  return 'member.viewing.versionNone';
}

/** catalog.lib.js toggleSubtitleLanguage: adds a language, or removes it when picked; never more than five. */
export function toggleSubtitleLanguage(list: readonly string[], code: string): string[] {
  const current = list.filter((c) => typeof c === 'string' && c);
  const c = code.trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(c)) return [...current];
  if (current.includes(c)) return current.filter((x) => x !== c);
  return current.length >= MAX_SUBTITLE_LANGUAGES ? [...current] : [...current, c];
}

export const viewingApi = {
  /** GET Viewing/Mine. */
  mine: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<ViewingPrefsDto>('/Viewing/Mine', undefined, signal),
  /** POST Viewing/Mine: the saved preferences (each only when offered). */
  save: (c: JellyCrowdClient, body: { LanguagePreference: string; SubtitleLanguages: string[] }) => c.post<ViewingPrefsDto>('/Viewing/Mine', body),
  /** GET AutoRequests/Mine. */
  autoNextSeason: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<AutoNextSeasonDto>('/AutoRequests/Mine', undefined, signal),
  /** POST AutoRequests/Mine?enabled= (204; 403 to turn it on when not offered). */
  setAutoNextSeason: (c: JellyCrowdClient, enabled: boolean) => c.post<void>('/AutoRequests/Mine', undefined, undefined, { enabled: String(enabled) }),
};
