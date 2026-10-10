// The member's own Jellyfin settings that ViewLok's player reads (lib/playback/tracks.ts, controller.ts), edited from
// "Réglages" as jellyfin-web's "Lecture" and "Sous-titres" pages edit them (components/playbackSettings,
// components/subtitlesettings): the account's configuration (GET /Users/{id}, POST /Users/Configuration - the whole
// object, so read again before each save), and the jumps' lengths, kept by jellyfin-web in its display preferences
// ("usersettings", client "emby": skipForwardLength / skipBackLength, in ms). Also "Connecter une TV": a Quick
// Connect code shown by a Jellyfin app, authorised for this account (POST /QuickConnect/Authorize), and the account's
// picture (POST / DELETE /UserImage, jellyfin-web's "Profil").

import type { JellyfinClient } from './client';
import { displayPreferencesApi, type DisplayPreferencesDto } from './displayPreferences';
import type { ConfigSource } from './server/form';
import type { Config, Culture } from './server/types';
import { DEFAULT_STILL_WATCHING, STILL_WATCHING_PREF } from '../playback/stillWatching';

type Signal = AbortSignal | undefined;

/** jellyfin-web's own record of a member's settings (lib/playback/controller.ts reads the jumps there). */
export const JELLYFIN_WEB_PREFS = { id: 'usersettings', client: 'emby' } as const;

export const userSettingsApi = {
  /** The account's configuration, whole. */
  config: (c: JellyfinClient, userId: string, signal?: Signal) =>
    c.request<{ Configuration?: Config }>('GET', `/Users/${encodeURIComponent(userId)}`, { signal }).then((u) => u?.Configuration ?? {}),
  saveConfig: (c: JellyfinClient, userId: string, config: Config) => c.request<void>('POST', '/Users/Configuration', { query: { userId }, body: config }),
  cultures: (c: JellyfinClient, signal?: Signal) => c.request<Culture[]>('GET', '/Localization/Cultures', { signal }),
  webPrefs: (c: JellyfinClient, userId: string, signal?: Signal) =>
    displayPreferencesApi.get(c, JELLYFIN_WEB_PREFS.id, userId, JELLYFIN_WEB_PREFS.client, signal),
  saveWebPrefs: (c: JellyfinClient, userId: string, prefs: DisplayPreferencesDto) =>
    displayPreferencesApi.update(c, JELLYFIN_WEB_PREFS.id, userId, JELLYFIN_WEB_PREFS.client, prefs),
  /** The account's picture tag (null without one). */
  imageTag: (c: JellyfinClient, userId: string, signal?: Signal) =>
    c.request<{ PrimaryImageTag?: string | null }>('GET', `/Users/${encodeURIComponent(userId)}`, { signal }).then((u) => u?.PrimaryImageTag ?? null),
  /** The account's picture, as base64 text with the file's type (as jellyfin-web sends it). */
  uploadImage: (c: JellyfinClient, userId: string, base64: string, contentType: string) =>
    c.request<void>('POST', '/UserImage', { query: { userId }, raw: { text: base64, contentType } }),
  deleteImage: (c: JellyfinClient, userId: string) => c.request<void>('DELETE', '/UserImage', { query: { userId } }),
  quickConnectEnabled: (c: JellyfinClient, signal?: Signal) => c.request<boolean>('GET', '/QuickConnect/Enabled', { signal }),
  /** 204 when the code was waiting; 404 when no such code is waiting (expired, mistyped); 403 when Quick Connect is off. */
  authorizeQuickConnect: (c: JellyfinClient, code: string, userId: string) =>
    c.request<boolean>('POST', '/QuickConnect/Authorize', { query: { code, userId } }),
};

/** The languages a member can prefer, as jellyfin-web lists them: any, (for audio) the original one, then each culture. */
export function languageChoices(cultures: readonly Culture[], original: boolean): { value: string; text: string }[] {
  const seen = new Set<string>();
  const list = cultures
    .filter((c) => c.ThreeLetterISOLanguageName && c.DisplayName && !seen.has(c.ThreeLetterISOLanguageName) && seen.add(c.ThreeLetterISOLanguageName))
    .map((c) => ({ value: c.ThreeLetterISOLanguageName!, text: c.DisplayName! }))
    .sort((a, b) => a.text.localeCompare(b.text));
  return [{ value: '', text: '' }, ...(original ? [{ value: 'OriginalLanguage', text: '' }] : []), ...list];
}

/** The jumps' lengths jellyfin-web offers (5 to 30 s), in ms as it keeps them. */
export const JUMP_LENGTHS = [5000, 10000, 15000, 20000, 25000, 30000] as const;

/** A typed code: the digits only (a TV shows six). */
export const quickConnectCode = (text: string) => text.replace(/\D/g, '');

/**
 * "Lecture": the account's configuration and jellyfin-web's display preferences (the jumps, and ViewLok's « Tu regardes
 * toujours ? », lib/playback/stillWatching.ts) as one form,
 * { config, web }; a save writes back only the part that changed, each read again just before (ServerForm). The
 * display preferences go back as the server gave them, its own keys and jellyfin-web's kept (a POST replaces the
 * whole record), the two lengths changed.
 */
export function playbackSource(c: JellyfinClient, userId: string): ConfigSource {
  let read: { config: Config; web: DisplayPreferencesDto } | null = null;
  return {
    load: async (signal) => {
      const [config, prefs] = await Promise.all([userSettingsApi.config(c, userId, signal), userSettingsApi.webPrefs(c, userId, signal)]);
      // « Tu regardes toujours ? » shows its default (3 episodes) until the member chooses; written with the rest only.
      const custom = prefs.CustomPrefs ?? {};
      const web = custom[STILL_WATCHING_PREF] ? prefs : { ...prefs, CustomPrefs: { ...custom, [STILL_WATCHING_PREF]: String(DEFAULT_STILL_WATCHING) } };
      read = { config, web };
      return { config, web } as unknown as Config;
    },
    save: async (next) => {
      const n = next as unknown as { config: Config; web: DisplayPreferencesDto };
      if (JSON.stringify(n.config) !== JSON.stringify(read?.config)) await userSettingsApi.saveConfig(c, userId, n.config);
      if (JSON.stringify(n.web) !== JSON.stringify(read?.web)) await userSettingsApi.saveWebPrefs(c, userId, n.web);
    },
  };
}

/** "Sous-titres": the account's configuration. */
export function configSource(c: JellyfinClient, userId: string): ConfigSource {
  return { load: (signal) => userSettingsApi.config(c, userId, signal), save: (config) => userSettingsApi.saveConfig(c, userId, config) };
}
