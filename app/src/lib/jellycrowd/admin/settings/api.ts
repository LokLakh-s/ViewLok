// The settings' calls: ViewLok's Admin/Settings (gateway/README.md), and the admin endpoints
// JellyCrowd's panel used around its configuration, answered by ViewLok's server, each [Authorize(Policy =
// "RequiresElevation")] (LokLakh-s/JellyCrowd v1.5.0.0, Jellyfin.Plugin.JellyCrowd/Api/):
//   - GroupsController.cs:87-139   POST Groups/{id}/ApplyLibraryAccess
//   - LogsController.cs:43-56      GET  Logs?term&category&level&user&limit (500 at most)
//   - DiagnosticsController.cs     GET  Diagnostics (40-45), GET Diagnostics/Export (53-60)
//   - NotificationsController.cs   POST Notifications/Test/{channel} (40-63): 204, or 400 + ProblemDetails
//   - DownloadController.cs        POST Download/Test (43-66), POST Download/Servarr/Resources (76-103)
//   - BrandingController.cs:50-91  POST Branding/Upload (multipart "file", 8 MiB at most)
// and Jellyfin's GET /Library/VirtualFolders (LibraryStructureController.cs:31-69), the
// libraries a group can be given.
//
// Secrets: the configuration read here comes redacted by the server. A key is only ever sent back to the server that gave it: in the
// posted configuration, or to "Connecter Radarr/Sonarr" when the admin did not type a
// new one. Error details shown to the admin are scrubbed of every secret value.

import type { JellyfinClient } from '../../../jellyfin/client';
import { JellyfinError, NetworkError, isAbort } from '../../../jellyfin/client';
import { buildUrl, type Query } from '../../../jellyfin/urls';
import type { ConfigSnapshot } from './config';
import type { SecretDraft } from './form';
import type { SettingsConflict, SettingsOp } from './merge';

const JC = '/JellyCrowd';
/**
 * ViewLok's settings: the snapshot read as the screens
 * hold it (secrets already redacted by the server), and the screen's operations applied there, all
 * or nothing (gateway/README.md, « Admin/Settings »).
 */
export const LOKVIEW_SETTINGS_PATH = `${JC}/Admin/Settings`;
const id = (value: string) => encodeURIComponent(value);

/** Calls whose answer body matters even on failure (a test's error), or is not JSON (a file, an upload). */
export interface RawHttp {
  send(method: 'GET' | 'POST', path: string, init?: { json?: unknown; form?: FormData; query?: Query }): Promise<Response>;
}

export interface RawOptions {
  baseUrl: string | (() => string);
  authorization(): string;
  onUnauthorized?(): void;
  fetchFn?: typeof fetch;
  /** Where a path goes (lib/serverRoute.ts); default: baseUrl. */
  route?(base: string, path: string): Promise<{ base: string; path: string }>;
}

/** Same server, same header, same 401 handling as the Jellyfin client (lib/jellyfin/client.ts). */
export function createRawHttp(o: RawOptions): RawHttp {
  const fetchFn = o.fetchFn ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const base = () => (typeof o.baseUrl === 'string' ? o.baseUrl : o.baseUrl());
  return {
    async send(method, path, init = {}) {
      const headers: Record<string, string> = { authorization: o.authorization(), accept: 'application/json' };
      let body: BodyInit | undefined;
      if (init.json !== undefined) {
        headers['content-type'] = 'application/json';
        body = JSON.stringify(init.json);
      } else if (init.form) {
        body = init.form;
      }
      let res: Response;
      try {
        const target = o.route ? await o.route(base(), path) : { base: base(), path };
        res = await fetchFn(buildUrl(target.base, target.path, init.query), { method, headers, body });
      } catch (e) {
        if (isAbort(e)) throw e;
        throw new NetworkError(path);
      }
      if (res.status === 401) {
        o.onUnauthorized?.();
        throw new JellyfinError(401, path);
      }
      return res;
    },
  };
}

export interface SettingsTransport {
  client: JellyfinClient;
  raw: RawHttp;
}

/** Some settings changed elsewhere since the screen loaded them: nothing was saved. */
export class SettingsConflictError extends Error {
  constructor(readonly conflicts: SettingsConflict[]) {
    super('JellyCrowd settings changed elsewhere');
    this.name = 'SettingsConflictError';
  }
}

// ---- scrubbing

const MASK = '•••';

/** A text from the server with every known secret, and anything shaped like one, masked. */
export function scrubSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of secrets) out = out.split(s).join(MASK);
  return out
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/g, MASK) // a Telegram bot token
    .replace(/(discord(?:app)?\.com\/api\/webhooks\/\d+\/)[A-Za-z0-9_-]+/gi, `$1${MASK}`)
    .replace(/(hooks\.slack\.com\/services\/)[A-Za-z0-9/_-]+/gi, `$1${MASK}`)
    // A query-string value (URL characters only: the text around it stays readable).
    .replace(/([?&](?:api_?key|apikey|token|access_token|password)=)[A-Za-z0-9._~%+-]+/gi, `$1${MASK}`)
    .replace(/(\/\/)[^/\s:@]+:[^/\s@]+@/g, `$1${MASK}@`);
}

/** The detail of a failed call: ProblemDetails.detail, else the body's text, else the status. */
async function failureDetail(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as unknown;
    if (typeof body === 'string' && body) return body;
    if (typeof body === 'object' && body !== null) {
      const { detail, title } = body as { detail?: unknown; title?: unknown };
      if (typeof detail === 'string' && detail) return detail;
      if (typeof title === 'string' && title) return title;
    }
  } catch {
    // Not JSON: the text itself.
  }
  return text.trim() || `HTTP ${res.status}`;
}

// ---- configuration

/** The configuration, its secrets redacted by the server. */
export async function loadConfig(t: SettingsTransport, signal?: AbortSignal): Promise<ConfigSnapshot> {
  return t.client.request<ConfigSnapshot>('GET', LOKVIEW_SETTINGS_PATH, { signal });
}

/** ViewLok refused a value (400 { Problems }); the problems never quote it. */
export class SettingsRejectedError extends Error {
  constructor(readonly problems: string[]) {
    super('The server refused some settings');
    this.name = 'SettingsRejectedError';
  }
}

/**
 * Saves a form: ViewLok's server applies the operations itself, on the settings as they are there, all or nothing.
 * Returns the new configuration, redacted. Throws SettingsConflictError when a setting changed elsewhere,
 * SettingsRejectedError when a value is refused.
 */
export async function saveConfig(t: SettingsTransport, ops: readonly SettingsOp[]): Promise<ConfigSnapshot> {
  const res = await t.raw.send('POST', LOKVIEW_SETTINGS_PATH, { json: { Ops: ops } });
  const body = (await res.json().catch(() => null)) as { Conflicts?: SettingsConflict[]; Problems?: string[] } | ConfigSnapshot | null;
  if (res.status === 409) throw new SettingsConflictError((body as { Conflicts?: SettingsConflict[] } | null)?.Conflicts ?? []);
  if (res.status === 400) throw new SettingsRejectedError((body as { Problems?: string[] } | null)?.Problems ?? []);
  if (!res.ok) throw new JellyfinError(res.status, LOKVIEW_SETTINGS_PATH);
  return body as ConfigSnapshot;
}

// ---- groups

/** Models/ApplyLibraryAccessResultDto.cs */
export interface ApplyLibraryAccessResult {
  Applied: number;
  Skipped: number;
  Total: number;
  Libraries: number;
}

/** POST Groups/{id}/ApplyLibraryAccess: every member's Jellyfin libraries set to exactly the group's. */
export const applyLibraryAccess = (t: SettingsTransport, groupId: string) =>
  t.client.request<ApplyLibraryAccessResult>('POST', `${JC}/Groups/${id(groupId)}/ApplyLibraryAccess`);

/** MediaBrowser.Model/Entities/VirtualFolderInfo.cs, the fields read. */
export interface VirtualFolder {
  Name?: string;
  ItemId?: string;
  CollectionType?: string;
}

/** The server's libraries (those with an item id, as JellyCrowd lists them: Web/admin.js:1057). */
export async function virtualFolders(t: SettingsTransport, signal?: AbortSignal): Promise<{ id: string; name: string }[]> {
  const folders = await t.client.request<VirtualFolder[]>('GET', '/Library/VirtualFolders', { signal });
  return (folders ?? []).filter((f) => f.ItemId).map((f) => ({ id: f.ItemId!, name: f.Name || f.ItemId! }));
}

// ---- logs

/** Models/ActivityEntry.cs */
export interface ActivityEntry {
  Id: string;
  Timestamp: string;
  Level: string;
  Category: string;
  User?: string;
  Message: string;
}

export interface LogFilters {
  term: string;
  category: string;
  level: string;
  user: string;
}

// No 'admin': the administrators' actions are in the server's dashboard's Journal since 27/10/2026 (gateway root-stats.ts).
export const LOG_CATEGORIES = ['request', 'download', 'report', 'user', 'system'] as const;
export const LOG_LEVELS = ['info', 'warning', 'error'] as const;

/** The query JellyCrowd's Logs tab sends (Web/admin.js:1280-1281): 200 entries, newest first. */
export const logsQuery = (f: LogFilters): Query => ({ term: f.term.trim(), category: f.category, level: f.level, user: f.user, limit: 200 });

export async function logs(t: SettingsTransport, filters: LogFilters, signal?: AbortSignal): Promise<ActivityEntry[]> {
  const rows = await t.client.request<ActivityEntry[]>('GET', `${JC}/Logs`, { query: logsQuery(filters), signal });
  return (rows ?? []).map((r) => ({ ...r, Message: scrubSecrets(r.Message ?? '') }));
}

/** The users named in the latest 500 entries, for the user filter (Web/admin.js:1271-1276). */
export async function logUsers(t: SettingsTransport, signal?: AbortSignal): Promise<string[]> {
  const rows = await t.client.request<ActivityEntry[]>('GET', `${JC}/Logs`, { query: { limit: 500 }, signal });
  return [...new Set((rows ?? []).map((r) => r.User).filter((u): u is string => !!u))].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

// ---- diagnostics and backup

/** Models/DiagnosticResult.cs: Status is ok, warning, error or info. */
export interface DiagnosticResult {
  Name: string;
  Status: string;
  Detail: string;
}

/** GET Diagnostics: the server masked its secrets; what looks like one is masked here too. */
export async function diagnostics(t: SettingsTransport, signal?: AbortSignal): Promise<DiagnosticResult[]> {
  const rows = await t.client.request<DiagnosticResult[]>('GET', `${JC}/Diagnostics`, { signal });
  return (rows ?? []).map((r) => ({ ...r, Detail: scrubSecrets(r.Detail ?? '') }));
}

/** GET Diagnostics/Export: the JSON backup (requests, watchlist, notifications, preferences; no configuration, so no secret). */
export async function exportBackup(t: SettingsTransport): Promise<{ fileName: string; text: string }> {
  const res = await t.raw.send('GET', `${JC}/Diagnostics/Export`);
  if (!res.ok) throw new JellyfinError(res.status, `${JC}/Diagnostics/Export`);
  return { fileName: 'jellycrowd-backup.json', text: await res.text() };
}

// ---- tests (they use the SAVED configuration)

export type TestResult = { ok: true } | { ok: false; detail: string };

async function runTest(t: SettingsTransport, path: string): Promise<TestResult> {
  const res = await t.raw.send('POST', path);
  if (res.ok) return { ok: true };
  if (res.status === 403 || res.status === 404 || res.status === 503) throw new JellyfinError(res.status, path);
  return { ok: false, detail: scrubSecrets(await failureDetail(res)) };
}

export const testNotification = (t: SettingsTransport, channel: string) => runTest(t, `${JC}/Notifications/Test/${id(channel)}`);
export const testDownload = (t: SettingsTransport) => runTest(t, `${JC}/Download/Test`);

// ---- Radarr / Sonarr

/** Models/ServarrResources.cs (ServarrResource.cs): root folders are chosen by path, profiles by id. */
export interface ServarrResources {
  RootFolders: { Id: number; Name: string }[];
  QualityProfiles: { Id: number; Name: string }[];
  LanguageProfiles: { Id: number; Name: string }[];
}

export type ServarrAnswer = { ok: true; resources: ServarrResources } | { ok: false; detail: string };

/**
 * "Connecter Radarr/Sonarr": the instance's folders and profiles, with the address and the
 * key in the form. A key the admin did not replace is the saved one, which the server takes
 * itself (`Saved`): it never comes here.
 */
export async function servarrResources(t: SettingsTransport, service: 'radarr' | 'sonarr', url: string, apiKey: SecretDraft): Promise<ServarrAnswer> {
  const typed = apiKey.mode === 'replace' && apiKey.value.trim() ? apiKey.value.trim() : null;
  const path = `${JC}/Download/Servarr/Resources`;
  const json = typed !== null ? { Service: service, Url: url.trim(), ApiKey: typed }
    : apiKey.mode === 'clear' ? { Service: service, Url: url.trim(), ApiKey: '' } : { Service: service, Url: url.trim(), Saved: true };
  const res = await t.raw.send('POST', path, { json });
  const secrets = typed ? [typed] : [];
  if (res.ok) return { ok: true, resources: (await res.json()) as ServarrResources };
  if (res.status === 403 || res.status === 404 || res.status === 503) throw new JellyfinError(res.status, path);
  return { ok: false, detail: scrubSecrets(await failureDetail(res), secrets) };
}

// ---- branding

/** BrandingController.cs: 8 MiB at most, these extensions only. */
export const BRANDING_MAX_BYTES = 8 * 1024 * 1024;
export const BRANDING_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'] as const;

/** Why a file cannot be uploaded (checked before sending, as the server would refuse it). */
export function brandingFileProblem(name: string, size: number): 'type' | 'size' | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (!ext || !(BRANDING_EXTENSIONS as readonly string[]).includes(ext)) return 'type';
  if (size <= 0 || size > BRANDING_MAX_BYTES) return 'size';
  return null;
}

/** POST Branding/Upload: the stored image's relative URL ("JellyCrowd/Branding/Image/<name>"). */
export async function uploadBrandingImage(t: SettingsTransport, file: Blob, name: string): Promise<string> {
  const form = new FormData();
  form.append('file', file, name);
  const path = `${JC}/Branding/Upload`;
  const res = await t.raw.send('POST', path, { form });
  if (!res.ok) throw new JellyfinError(res.status, path);
  const body = (await res.json()) as { Url?: string };
  return body.Url ?? '';
}
