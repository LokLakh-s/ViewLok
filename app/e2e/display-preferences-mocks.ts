// Jellyfin 12.1's display preferences as the browser sees them, where ViewLok keeps the
// home's layout (src/lib/homeLayout.ts). Modelled on jellyfin/jellyfin, tag v12.1:
//   Jellyfin.Api/Controllers/DisplayPreferencesController.cs   the two routes, what the POST
//       takes out of CustomPrefs (and the 500 of a "homesection…" key that is not a number),
//       what the GET puts back in;
//   MediaBrowser.Model/Dto/DisplayPreferencesDto.cs             the body, in its property order;
//   Jellyfin.Server.Implementations/Users/DisplayPreferencesManager.cs   a GET creates the row, a
//       POST replaces every custom preference of (user, id, client);
//   .../Entities/DisplayPreferences.cs, ItemDisplayPreferences.cs        the defaults of a new row;
//   Jellyfin.Api/Helpers/RequestHelpers.cs (GetUserId)                    another user's: 403.
// Serialized as Jellyfin does: PascalCase, enums as names, null properties left out (but
// null values inside CustomPrefs written), the id a Guid ("D").

import { createHash } from 'node:crypto';
import type { Request, Route } from '@playwright/test';
import { brand } from '../src/brand';
import type { HomeLayout } from '../src/lib/homeLayout';
import type { DisplayPreferencesDto } from '../src/lib/jellyfin/displayPreferences';
import { user } from './fixtures';

/** What one (user, id, client) holds on the server. */
interface Row {
  showBackdrop: boolean;
  showSidebar: boolean;
  scrollDirection: DisplayPreferencesDto['ScrollDirection'];
  chromecastVersion: string;
  skipForwardLength: number;
  skipBackwardLength: number;
  enableNextVideoInfoOverlay: boolean;
  dashboardTheme: string | null;
  tvHome: string | null;
  sortBy: string;
  sortOrder: DisplayPreferencesDto['SortOrder'];
  rememberIndexing: boolean;
  rememberSorting: boolean;
  custom: Record<string, string | null>;
}

export interface DisplayPreferencesMock {
  rows: Map<string, Row>;
  /** Every call, in order (the POST's body as sent). */
  calls: { method: string; id: string; userId: string | null; client: string | null; body?: DisplayPreferencesDto }[];
  /** A status for the next POSTs instead of 204 (a server in trouble); 'network' drops them. */
  failSave?: number | 'network';
  /** A status for the next GETs instead of 200. */
  failLoad?: number;
}

const key = (userId: string, id: string, client: string) => `${userId}|${id}|${client}`;

/** ViewLok's key and its value: the layout as versioned JSON, in one string (written here on its own, to check the app's). */
const LAYOUT_KEY = 'homeLayout';
const layoutText = (l: HomeLayout) => JSON.stringify({ v: 1, order: l.order, hidden: l.hidden });

/** DisplayPreferences(userId, itemId, client) and ItemDisplayPreferences: a new row's values. */
const newRow = (): Row => ({
  showBackdrop: true, showSidebar: false, scrollDirection: 'Horizontal', chromecastVersion: 'Stable', skipForwardLength: 30000, skipBackwardLength: 10000,
  enableNextVideoInfoOverlay: false, dashboardTheme: null, tvHome: null, sortBy: 'SortName', sortOrder: 'Ascending', rememberIndexing: false,
  rememberSorting: false, custom: {},
});

/**
 * The member's display preferences; `layout`: a home layout already saved on the account (from another device);
 * `jumps`: the jump lengths the member chose in jellyfin-web (milliseconds; its "usersettings" of the "emby" client);
 * `web`: other custom preferences of that record (ViewLok's « Tu regardes toujours ? », lib/playback/stillWatching.ts).
 */
export function displayPreferencesMock(o: {
  layout?: HomeLayout; jumps?: { back: number; forward: number }; web?: Record<string, string>; theme?: unknown; kept?: Record<string, Record<string, string>>;
} = {}): DisplayPreferencesMock {
  const rows = new Map<string, Row>();
  // The filters kept with the padlock, from another device (src/lib/search/keptFilters.ts).
  if (o.kept) rows.set(key(user.Id, 'lokview-filters', brand.name), { ...newRow(), custom: { keptFilters: JSON.stringify({ v: 1, pages: o.kept }) } });
  if (o.layout) rows.set(key(user.Id, 'lokview-home', brand.name), { ...newRow(), custom: { [LAYOUT_KEY]: layoutText(o.layout) } });
  // The colour theme saved on the account (src/lib/themePrefs.ts).
  if (o.theme) rows.set(key(user.Id, 'lokview-theme', brand.name), { ...newRow(), custom: { theme: JSON.stringify(o.theme) } });
  if (o.jumps || o.web) {
    rows.set(key(user.Id, 'usersettings', 'emby'), {
      ...newRow(), ...(o.jumps ? { skipBackwardLength: o.jumps.back, skipForwardLength: o.jumps.forward } : {}), custom: { ...o.web },
    });
  }
  return { rows, calls: [] };
}

/** The filters kept on the account, by page (null: none saved). */
export function savedKept(m: DisplayPreferencesMock): Record<string, Record<string, string>> | null {
  const raw = m.rows.get(key(user.Id, 'lokview-filters', brand.name))?.custom.keptFilters;
  return raw ? (JSON.parse(raw) as { pages: Record<string, Record<string, string>> }).pages : null;
}

/** The home layout a member has on the account (null: none). */
export function savedLayout(m: DisplayPreferencesMock): HomeLayout | null {
  const raw = m.rows.get(key(user.Id, 'lokview-home', brand.name))?.custom[LAYOUT_KEY];
  if (!raw) return null;
  const v = JSON.parse(raw) as { v: number; order: string[]; hidden: string[] };
  if (v.v !== 1) throw new Error(`unexpected layout format ${raw}`);
  return { order: v.order, hidden: v.hidden };
}

/** string.GetMD5() (MediaBrowser.Common): MD5 of the UTF-16 text, as a Guid, written "D". */
function md5Guid(text: string): string {
  const b = createHash('md5').update(Buffer.from(text, 'utf16le')).digest();
  const hex = (from: number, to: number, reverse = false) => {
    const part = [...b.subarray(from, to)];
    return (reverse ? part.reverse() : part).map((x) => x.toString(16).padStart(2, '0')).join('');
  };
  return `${hex(0, 4, true)}-${hex(4, 6, true)}-${hex(6, 8, true)}-${hex(8, 10)}-${hex(10, 16)}`;
}

const isGuid = (v: string) => /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(v);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

/** GET or POST /DisplayPreferences/{displayPreferencesId}?userId=&client= */
export function displayPreferencesRoute(req: Request, url: URL, route: Route, m: DisplayPreferencesMock): Promise<void> {
  const id = decodeURIComponent(url.pathname.replace(/^\/DisplayPreferences\//, ''));
  const client = url.searchParams.get('client');
  const asked = url.searchParams.get('userId');
  const method = req.method();
  const body = method === 'POST' ? (req.postDataJSON() as DisplayPreferencesDto) : undefined;
  m.calls.push({ method, id, userId: asked, client, ...(body ? { body } : {}) });
  const status = (n: number) => route.fulfill({ status: n, headers: CORS, body: '' });
  // [FromQuery, Required] string client; [FromRoute, Required] string displayPreferencesId.
  if (!client || !id) return status(400);
  // RequestHelpers.GetUserId: another user's preferences need an administrator.
  if (asked && asked !== user.Id) return status(403);
  const userId = user.Id;
  const k = key(userId, id, client);
  const itemId = isGuid(id) ? id.toLowerCase() : md5Guid(id);

  if (method === 'GET') {
    if (m.failLoad) return status(m.failLoad);
    const row = m.rows.get(k) ?? newRow();
    m.rows.set(k, row);
    const custom: Record<string, string | null> = {
      chromecastVersion: row.chromecastVersion.toLowerCase(),
      skipForwardLength: String(row.skipForwardLength),
      skipBackLength: String(row.skipBackwardLength),
      enableNextVideoInfoOverlay: row.enableNextVideoInfoOverlay ? 'True' : 'False',
      tvhome: row.tvHome,
      dashboardTheme: row.dashboardTheme,
    };
    for (const [name, value] of Object.entries(row.custom)) if (!(name in custom)) custom[name] = value;
    const dto: DisplayPreferencesDto = {
      Id: itemId, SortBy: row.sortBy, RememberIndexing: row.rememberIndexing, PrimaryImageHeight: 250, PrimaryImageWidth: 250, CustomPrefs: custom,
      ScrollDirection: row.scrollDirection, ShowBackdrop: row.showBackdrop, RememberSorting: row.rememberSorting, SortOrder: row.sortOrder,
      ShowSidebar: row.showSidebar, Client: client,
    };
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', headers: CORS, body: JSON.stringify(dto) });
  }

  if (method === 'POST') {
    if (m.failSave === 'network') return route.abort('failed');
    if (m.failSave) return status(m.failSave);
    if (!body || typeof body !== 'object' || !body.CustomPrefs || typeof body.CustomPrefs !== 'object') return status(400);
    const prefs = { ...body.CustomPrefs };
    for (const [name, value] of Object.entries(prefs)) {
      // Dictionary<string, string?>: the JSON value must be a string (or null).
      if (value !== null && typeof value !== 'string') return status(400);
      // int.Parse of what follows "homesection": anything else throws (500).
      if (/^homesection/i.test(name) && !/^homesection\d+$/i.test(name)) return status(500);
    }
    const row = m.rows.get(k) ?? newRow();
    const take = (name: string) => {
      const v = prefs[name];
      delete prefs[name];
      return v;
    };
    row.showBackdrop = body.ShowBackdrop;
    row.showSidebar = body.ShowSidebar;
    row.scrollDirection = body.ScrollDirection;
    row.chromecastVersion = take('chromecastVersion') || 'Stable';
    const overlay = take('enableNextVideoInfoOverlay');
    row.enableNextVideoInfoOverlay = !overlay || overlay.toLowerCase() === 'true';
    row.skipBackwardLength = Number(take('skipBackLength') || 15000);
    row.skipForwardLength = Number(take('skipForwardLength') || 15000);
    row.dashboardTheme = 'dashboardTheme' in prefs ? take('dashboardTheme') ?? null : '';
    row.tvHome = 'tvhome' in prefs ? take('tvhome') ?? null : '';
    for (const name of Object.keys(prefs)) if (/^homesection/i.test(name) || (/^landing-/i.test(name) && !prefs[name])) delete prefs[name];
    row.sortBy = body.SortBy ?? 'SortName';
    row.sortOrder = body.SortOrder;
    row.rememberIndexing = body.RememberIndexing;
    row.rememberSorting = body.RememberSorting;
    // SetCustomItemDisplayPreferences: every custom preference of (user, id, client) replaced.
    row.custom = prefs;
    m.rows.set(k, row);
    return route.fulfill({ status: 204, headers: CORS });
  }
  return Promise.reject(new Error(`unmocked ${method} ${url.pathname}`));
}
