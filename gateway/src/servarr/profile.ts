// The quality profile a title gets from the version its requesters prefer (VO, VF, VOSTFR), as
// JellyCrowd's ServarrProfileResolver and LanguagePolicy decide it (JC/Services/
// ServarrProfileResolver.cs:37-65, LanguagePolicy.cs:61-99):
//   - nothing while LanguagePreferencesEnabled is off (the configured profiles stay);
//   - every requester of the title (any season of a show - one profile per show in Sonarr -, any
//     status but Denied) weighs in with their preference;
//   - nobody with a preference: null, and an existing title's profile is never touched, even one
//     set by hand (lesson 12);
//   - one profile wanted: it; several: the common one, the "MULTi" meant to satisfy everybody.

import { normalizeLanguagePreference, type PrefsStore } from '../members/prefs.js';
import type { RequestStore } from '../requests/store.js';
import type { Settings } from '../settings.js';

/** LanguagePolicy.ProfileFor (:61-71): the version's own profile when set (> 0), else the common one. */
export function profileFor(preference: string, original: number, dubbed: number, subtitled: number, common: number): number {
  const p = normalizeLanguagePreference(preference);
  const specific = p === 'original' ? original : p === 'dubbed' ? dubbed : p === 'subtitled' ? subtitled : 0;
  return specific > 0 ? specific : common;
}

/** LanguagePolicy.TargetProfile (:83-99). */
export function targetProfile(preferences: readonly string[], map: (p: string) => number, common: number): number | null {
  const wanted = [...new Set(preferences.map(normalizeLanguagePreference).filter((p) => p.length > 0).map(map))];
  if (wanted.length === 0) return null;
  return wanted.length === 1 ? wanted[0]! : common;
}

export function profileResolver(store: RequestStore, prefs: PrefsStore, settings: () => Settings) {
  return async (mediaType: string, tmdbId: number): Promise<number | null> => {
    const s = settings();
    const isMovie = mediaType === 'movie';
    const common = (isMovie ? s.RadarrQualityProfileId : s.SonarrQualityProfileId) as number;
    if (s.LanguagePreferencesEnabled !== true) return null;
    const requesters = [...new Set(store.all().filter((r) => r.tmdbId === tmdbId && r.mediaType === mediaType && r.status !== 'Denied').map((r) => r.userId))];
    const preferences = requesters.map((u) => prefs.get(u).languagePreference);
    const n = (k: string) => s[k] as number;
    return targetProfile(preferences, (p) => (isMovie
      ? profileFor(p, n('RadarrProfileOriginal'), n('RadarrProfileDubbed'), n('RadarrProfileSubtitled'), common)
      : profileFor(p, n('SonarrProfileOriginal'), n('SonarrProfileDubbed'), n('SonarrProfileSubtitled'), common)), common);
  };
}
