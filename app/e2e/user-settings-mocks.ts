// The member's own settings as Jellyfin 12.1 answers them ("Réglages": src/lib/jellyfin/userSettings.ts): the
// account's configuration (GET /Users/{id}, POST /Users/Configuration, the whole object), Quick Connect (a code is
// waiting, or not), the account's password and its picture. Every call recorded with its body.

import type { Request, Route } from '@playwright/test';
import { user } from './fixtures';
import { LEA } from './kids-mocks';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const empty = (route: Route, status = 204) => route.fulfill({ status, headers: CORS });

export interface UserSettingsMock {
  /** UserConfiguration as Jellyfin keeps it: the fields "Réglages" edits, and others that must come back unchanged. */
  config: Record<string, unknown>;
  imageTag: string | null;
  password: string;
  quickConnect: { enabled: boolean; waiting: string[]; authorized: string[] };
  /** GET /System/Endpoint: is the device on the server's network ("à la maison")? */
  inNetwork: boolean;
  calls: { method: string; path: string; query: URLSearchParams; body: unknown }[];
}

export function userSettingsMock(): UserSettingsMock {
  return {
    config: {
      AudioLanguagePreference: '', PlayDefaultAudioTrack: true, SubtitleLanguagePreference: '', SubtitleMode: 'Default',
      EnableNextEpisodeAutoPlay: true, RememberAudioSelections: true, RememberSubtitleSelections: true,
      DisplayMissingEpisodes: false, GroupedFolders: [], OrderedViews: ['lib-films'], LatestItemsExcludes: [], MyMediaExcludes: [],
      HidePlayedInLatest: true, DisplayCollectionsView: false, EnableLocalPassword: false, CastReceiverId: 'F007D354',
    },
    imageTag: null,
    password: 'old-secret',
    quickConnect: { enabled: true, waiting: ['482913'], authorized: [] },
    inNetwork: false,
    calls: [],
  };
}

/** The account's routes; false for any other (the next mock answers). */
export async function userSettingsRoute(req: Request, url: URL, route: Route, m: UserSettingsMock): Promise<boolean> {
  const p = url.pathname;
  const method = req.method();
  // Her child's account, once on their profile: the picture read from Jellyfin, when no brick gives it.
  if (p === `/Users/${LEA.Id}` && method === 'GET') {
    await json(route, { ...user, ...LEA, PrimaryImageTag: null, Configuration: {} });
    return true;
  }
  const known = p === `/Users/${user.Id}` || p === '/Users/Configuration' || p === '/UserImage' || p === '/QuickConnect/Enabled' || p === '/QuickConnect/Authorize'
    || p === '/System/Endpoint' || (p === '/Users/Password' && url.searchParams.get('userId') === user.Id);
  if (!known) return false;
  const text = method === 'POST' ? req.postData() : null;
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
  m.calls.push({ method, path: p, query: url.searchParams, body });
  if (p === '/System/Endpoint') {
    await json(route, { IsLocal: false, IsInNetwork: m.inNetwork });
  } else if (p === `/Users/${user.Id}`) {
    await json(route, { ...user, PrimaryImageTag: m.imageTag, Configuration: m.config });
  } else if (p === '/Users/Password') {
    // One's own: the current one is checked, an administrator's too.
    const { CurrentPw, NewPw } = body as { CurrentPw: string; NewPw: string };
    if (CurrentPw !== m.password) await empty(route, 403);
    else { m.password = NewPw; await empty(route); }
  } else if (p === '/Users/Configuration') {
    m.config = body as Record<string, unknown>;
    await empty(route);
  } else if (p === '/UserImage') {
    if (method === 'GET') await route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: CORS, body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#c44"/></svg>' });
    else { m.imageTag = method === 'POST' ? `tag-${m.calls.length}` : null; await empty(route); }
  } else if (p === '/QuickConnect/Enabled') {
    await json(route, m.quickConnect.enabled);
  } else {
    const code = url.searchParams.get('code') ?? '';
    if (!m.quickConnect.enabled) await empty(route, 403);
    else if (!m.quickConnect.waiting.includes(code)) await empty(route, 404);
    else { m.quickConnect.waiting = m.quickConnect.waiting.filter((c) => c !== code); m.quickConnect.authorized.push(code); await json(route, true); }
  }
  return true;
}
