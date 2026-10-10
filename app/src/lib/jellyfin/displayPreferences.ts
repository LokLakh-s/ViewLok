// Jellyfin's per-user display preferences: where ViewLok keeps what a member arranges
// (the home's layout), on their account, so it is the same on every device. Checked
// against Jellyfin 12.1 (jellyfin/jellyfin, tag v12.1):
//
//   Jellyfin.Api/Controllers/DisplayPreferencesController.cs
//     GET  /DisplayPreferences/{displayPreferencesId}?userId=&client=   → DisplayPreferencesDto
//     POST /DisplayPreferences/{displayPreferencesId}?userId=&client=   ← DisplayPreferencesDto, 204
//   - `client` is required, `userId` optional (the token's user; another user needs an admin);
//   - an id that is not a Guid is hashed (MD5) into one: any short string of ours will do;
//   - a POST replaces every custom preference of (user, id, client)
//     (Jellyfin.Server.Implementations/Users/DisplayPreferencesManager.cs,
//     SetCustomItemDisplayPreferences), and resets the built-in fields from the body;
//   - CustomPrefs keys starting with "homesection" are parsed as jellyfin-web's home
//     sections (int.Parse: anything else answers 500), "landing-" ones as view types, and
//     "chromecastVersion", "skipForwardLength", "skipBackLength", "enableNextVideoInfoOverlay",
//     "dashboardTheme", "tvhome" are taken out: a key of ours must avoid them all;
//   - the GET adds those built-in keys to CustomPrefs, then the custom ones (TryAdd).
//
// So ViewLok uses an id and a client of its own (never jellyfin-web's "usersettings" /
// "emby"), and only its own keys. Values are strings (Dictionary<string, string?>; a JSON
// object sent as a value would be cut by Jellyfin's JsonStringConverter): structured data
// goes as a JSON string in one key. No size limit: SQLite TEXT for both key and value
// (src/Jellyfin.Database/.../Entities/CustomItemDisplayPreferences.cs); `Client` is at most
// 32 characters.

import type { JellyfinClient } from './client';

/** MediaBrowser.Model/Dto/DisplayPreferencesDto.cs (enums as names: Jellyfin's JSON settings). */
export interface DisplayPreferencesDto {
  Id?: string | null;
  ViewType?: string | null;
  SortBy?: string | null;
  IndexBy?: string | null;
  RememberIndexing: boolean;
  PrimaryImageHeight: number;
  PrimaryImageWidth: number;
  CustomPrefs: Record<string, string | null>;
  /** Jellyfin.Database.Implementations/Enums/ScrollDirection.cs */
  ScrollDirection: 'Horizontal' | 'Vertical';
  ShowBackdrop: boolean;
  RememberSorting: boolean;
  /** Jellyfin.Database.Implementations/Enums/SortOrder.cs */
  SortOrder: 'Ascending' | 'Descending';
  ShowSidebar: boolean;
  Client?: string | null;
}

/**
 * A body with the DTO's own defaults (its C# constructor, and the enums' first values) and
 * these custom preferences: what ViewLok sends, the server's built-in fields untouched in
 * meaning (they only concern jellyfin-web, and this id and client are ViewLok's).
 */
export function displayPreferencesBody(client: string, customPrefs: Record<string, string>): DisplayPreferencesDto {
  return {
    Client: client,
    SortBy: 'SortName',
    RememberIndexing: false,
    PrimaryImageHeight: 250,
    PrimaryImageWidth: 250,
    CustomPrefs: { ...customPrefs },
    ScrollDirection: 'Horizontal',
    ShowBackdrop: true,
    RememberSorting: false,
    SortOrder: 'Ascending',
    ShowSidebar: false,
  };
}

const id = (value: string) => encodeURIComponent(value);

export const displayPreferencesApi = {
  /** GET /DisplayPreferences/{id}: the member's preferences for this id and client (created empty on first ask). */
  get: (c: JellyfinClient, prefsId: string, userId: string, client: string, signal?: AbortSignal) =>
    c.request<DisplayPreferencesDto>('GET', `/DisplayPreferences/${id(prefsId)}`, { query: { userId, client }, signal }),
  /** POST /DisplayPreferences/{id}: replaces them (204). */
  update: (c: JellyfinClient, prefsId: string, userId: string, client: string, body: DisplayPreferencesDto) =>
    c.request<void>('POST', `/DisplayPreferences/${id(prefsId)}`, { query: { userId, client }, body }),
};
