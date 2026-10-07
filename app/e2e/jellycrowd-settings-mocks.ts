// JellyCrowd's settings, answered inside the browser for the e2e tests (hooked into
// e2e/mocks.ts before the other JellyCrowd mocks):
//   - Jellyfin's GET / POST /Plugins/{id}/Configuration (PluginsController.cs:164-208). A
//     POST is read as Jellyfin reads it: the body is deserialised into a NEW configuration,
//     so a field left out takes the constructor's default - a partial body would show.
//   - Jellyfin's GET /Library/VirtualFolders.
//   - ViewLok's Admin/Settings (gateway/README.md), once ViewLok's server answers (e2e/mocks.ts,
//     backend "lokview"): the settings redacted, and the screen's operations applied on them.
//   - JellyCrowd's Groups/{id}/ApplyLibraryAccess, Logs, Diagnostics(/Export),
//     Notifications/Test/{channel}, Download/Test, Download/Servarr/Resources,
//     Branding/Upload; failures as ASP.NET's ProblemDetails, as Problem(detail) writes them.
// Everything is [Authorize(Policy = "RequiresElevation")]: 403 to a non-administrator.

import type { Request, Route } from '@playwright/test';
import { defaultConfiguration } from '../src/lib/jellycrowd/admin/settings/config';
import type { IntroAdminDto } from '../src/lib/jellycrowd/admin/intros';
import { applyOps, redact, type SettingsOp } from '../src/lib/jellycrowd/admin/settings/merge';
import { ACTIVITY, CONFIG_PATH, DIAGNOSTICS, LIBRARIES, SECRETS, liveConfiguration } from './jellycrowd-settings-fixtures';

export interface SettingsMockOptions {
  /** The bricks' own settings (e2e/bricks.ts), with their values. */
  own?: Record<string, unknown>;
  /** JellyCrowd missing (404: the plugin is not installed, so Jellyfin has no configuration for it) or not ready (503). */
  status?: 404 | 503;
  /** Every settings endpoint refuses (403). */
  forbid?: boolean;
}

export interface SettingsCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  authorization: string;
  contentType: string;
}

export interface ConfigPost {
  /** The configuration on the server right before a save. */
  before: Record<string, unknown>;
  /** The configuration after it. */
  body: Record<string, unknown>;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
};

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const empty = (route: Route, status = 204) => route.fulfill({ status, headers: CORS });
/** ControllerBase.Problem(detail, statusCode: 400), as ASP.NET writes it. */
const problem = (route: Route, detail: string) => route.fulfill({
  status: 400, contentType: 'application/problem+json', headers: CORS,
  body: JSON.stringify({ type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1', title: 'Bad Request', status: 400, detail, traceId: '00-e2e-00' }),
});

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The settings that stay JellyCrowd's (segments) or have no use in ViewLok (jellyfin-web's look). */
const JELLYCROWD_ONLY = /^(Skip(Intro|Outro)Enabled|Segment|Intro|Outro|Branding(?!Enabled$|DrawerLinks$)|LocalIntros(ForceCinemaMode|WebOnly)$|HideNativeDrawerForNonAdmins$|GuideLinkUrl$)/;

/** The "webhook" and "script" download backends' settings: not ported to ViewLok's server (decided 02/10/2026). */
const NOT_PORTED = ['DownloadWebhookUrl', 'DownloadWebhookHeaders', 'ScriptPath', 'ScriptArguments'];

/** ViewLok's own settings, with their defaults (the Enfants folders, the unowned cleanup, the notice before a lapse). */
const LOKVIEW_OWN = (): Record<string, unknown> => ({
  RadarrChildRootFolderPath: '', SonarrChildRootFolderPath: '', UnownedCleanupLibraryIds: [], ExpiryWarningDays: 7, DownloadsPerDay: 10, DownloadSpeedMBps: 10,
  SeriesExpiryDays: 45,
  // Utilisateurs › Stockage (09/12/2026).
  StorageGuardEnabled: true, StorageGuardFreePercent: 10,
});

/** What ViewLok's GET Admin/Settings answers for a configuration. */
function lokviewSnapshot(config: Record<string, unknown>, own: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = redact(config as never) as Record<string, unknown>;
  for (const key of Object.keys(out)) if (JELLYCROWD_ONLY.test(key) || NOT_PORTED.includes(key)) delete out[key];
  for (const [key, value] of Object.entries({ ...LOKVIEW_OWN(), ...own })) out[key] ??= value;
  return out;
}

/** Nulls left out, as JsonDefaults writes (WhenWritingNull), in nested objects too. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== null && v !== undefined) out[k] = withoutNulls(v);
    return out;
  }
  return value;
}

/**
 * Jellyfin's POST: JsonSerializer.DeserializeAsync(body, typeof(PluginConfiguration)) - a
 * new object (the constructor's defaults), then each property found in the body
 * (PascalCase, case-sensitive); unknown properties are ignored.
 */
function deserialize(body: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...defaultConfiguration(), LastReportReminderUtc: null };
  for (const key of Object.keys(next)) if (key in body) next[key] = body[key];
  return withoutNulls(next) as Record<string, unknown>;
}

const SERVARR = {
  radarr: {
    RootFolders: [{ Id: 1, Name: '/data/films' }, { Id: 2, Name: '/data/films-4k' }],
    QualityProfiles: [{ Id: 4, Name: 'K.tv' }, { Id: 6, Name: 'HD-1080p' }],
    LanguageProfiles: [],
  },
  sonarr: {
    RootFolders: [{ Id: 1, Name: '/data/series' }, { Id: 3, Name: '/data/animes' }],
    QualityProfiles: [{ Id: 5, Name: 'K.tv' }, { Id: 7, Name: 'WEB-720p' }],
    LanguageProfiles: [{ Id: 1, Name: 'English' }, { Id: 2, Name: 'French' }],
  },
};

const TEXT_CHANNELS: Record<string, string[]> = {
  telegram: ['TelegramBotToken', 'TelegramChatId'],
  ntfy: ['NtfyServer', 'NtfyTopic'],
  gotify: ['GotifyServer', 'GotifyToken'],
  pushover: ['PushoverToken', 'PushoverUser'],
  slack: ['SlackWebhookUrl'],
  webhook: ['NotifyWebhookUrl'],
};

export function jellycrowdSettingsMock(isAdmin: boolean, options: SettingsMockOptions = {}) {
  const state = {
    config: liveConfiguration(),
    posts: [] as ConfigPost[],
    /** What the next GET answers instead (a change made elsewhere meanwhile), applied once. */
    elsewhere: null as null | ((config: Record<string, unknown>) => void),
    uploads: [] as string[],
    /** The operations ViewLok's Admin/Settings received, in order. */
    opsPosts: [] as SettingsOp[][],
    /** The intros' videos on the server (gateway: intros/routes.ts), and the names of those sent. */
    intros: { Editable: true, MaxBytes: 200 * 1024 * 1024, MaxCount: 10, Intros: [] as IntroAdminDto[] },
    introsSent: [] as string[],
  };
  const calls: SettingsCall[] = [];

  async function handle(req: Request, url: URL, route: Route): Promise<boolean> {
    const p = url.pathname;
    const method = req.method();
    const isConfig = p === CONFIG_PATH;
    const jc = p.startsWith('/JellyCrowd/') ? p.slice('/JellyCrowd/'.length) : null;
    const mine = isConfig || p === '/Library/VirtualFolders'
      || (jc !== null && /^(Admin\/Settings|Groups\/[0-9a-f-]+\/ApplyLibraryAccess|Logs|Diagnostics(\/Export)?|Notifications\/Test\/[a-z]+|Download\/(Test|Servarr\/Resources)|Branding\/Upload|Intros(\/[0-9a-z-]+(\/Remove)?)?)$/.test(jc));
    if (!mine) return false;
    const headers = await req.allHeaders();
    const contentType = headers['content-type'] ?? '';
    let body: unknown;
    if (method === 'POST' && contentType.startsWith('application/json') && req.postData()) body = req.postDataJSON();
    else if (method === 'POST' && contentType.startsWith('video/')) body = `${req.postDataBuffer()?.length ?? 0} bytes`;
    else if (method === 'POST' && req.postData()) body = req.postData();
    calls.push({ method, path: p, query: url.searchParams, body, authorization: headers.authorization ?? '', contentType });

    if (!isAdmin || options.forbid) {
      await empty(route, 403);
      return true;
    }
    if (options.status && p !== '/Library/VirtualFolders') {
      await empty(route, options.status);
      return true;
    }

    let m: RegExpExecArray | null;
    if (isConfig && method === 'GET') {
      if (state.elsewhere) {
        state.elsewhere(state.config);
        state.elsewhere = null;
      }
      await json(route, state.config);
    } else if (isConfig && method === 'POST') {
      state.posts.push({ before: clone(state.config), body: clone(body as Record<string, unknown>) });
      state.config = deserialize(body as Record<string, unknown>);
      await empty(route);
    } else if (jc === 'Admin/Settings' && method === 'GET') {
      // ViewLok's server redacts the secrets itself (its fingerprint is its own; any will do here),
      // and has none of the settings that stay JellyCrowd's (docs/sortie-jellycrowd/3-…, §5).
      await json(route, lokviewSnapshot(state.config, options.own));
    } else if (jc === 'Admin/Settings' && method === 'POST') {
      const ops = ((body as { Ops?: SettingsOp[] } | undefined)?.Ops ?? []) as SettingsOp[];
      state.opsPosts.push(clone(ops) as SettingsOp[]);
      // A change made elsewhere meanwhile: on the server before the operations.
      if (state.elsewhere) {
        state.elsewhere(state.config);
        state.elsewhere = null;
      }
      // ViewLok's own settings exist on its server with their defaults (lokviewSnapshot).
      const before = { ...LOKVIEW_OWN(), ...options.own, ...state.config };
      const merged = applyOps(before as never, ops);
      if (!merged.ok) await json(route, { Conflicts: merged.conflicts }, 409);
      else {
        state.posts.push({ before: clone(before), body: clone(merged.config as Record<string, unknown>) });
        state.config = merged.config as Record<string, unknown>;
        await json(route, lokviewSnapshot(state.config, options.own));
      }
    } else if (p === '/Library/VirtualFolders') {
      await json(route, LIBRARIES);
    } else if ((m = /^Groups\/([0-9a-f-]+)\/ApplyLibraryAccess$/.exec(jc!)) && method === 'POST') {
      const id = m[1]!.replace(/-/g, '');
      const group = (state.config.UserGroups as { Id: string; Members: string[]; LibraryIds: string[] }[]).find((g) => g.Id.replace(/-/g, '') === id);
      if (!group) await empty(route, 404);
      else {
        const libs = group.LibraryIds.filter((l) => LIBRARIES.some((x) => x.ItemId === l.replace(/-/g, ''))).length;
        await json(route, { Applied: group.Members.length, Skipped: 0, Total: group.Members.length, Libraries: libs });
      }
    } else if (jc === 'Logs' && method === 'GET') {
      const q = url.searchParams;
      const term = (q.get('term') ?? '').toLowerCase();
      const limit = Math.min(Number(q.get('limit') ?? 200) || 200, 500);
      await json(route, ACTIVITY.filter((e) => (!term || e.Message.toLowerCase().includes(term))
        && (!q.get('category') || e.Category === q.get('category'))
        && (!q.get('level') || e.Level === q.get('level'))
        && (!q.get('user') || e.User === q.get('user'))).slice(0, limit));
    } else if (jc === 'Diagnostics' && method === 'GET') {
      // ViewLok's server masks its secrets (gateway: scrubSecrets).
      await json(route, DIAGNOSTICS.map((d) => ({ ...d, Detail: Object.values(SECRETS).reduce((text, secret) => text.split(secret).join('•••'), d.Detail) })));
    } else if (jc === 'Diagnostics/Export' && method === 'GET') {
      await route.fulfill({
        status: 200, contentType: 'application/json', headers: { ...CORS, 'content-disposition': 'attachment; filename=jellycrowd-backup.json' },
        body: JSON.stringify({ exportedAt: '2026-10-01T10:00:00Z', requests: [], watchlist: [], notifications: [], prefs: [] }, null, 2),
      });
    } else if ((m = /^Notifications\/Test\/([a-z]+)$/.exec(jc!)) && method === 'POST') {
      // NotificationService.SendTestAsync, with the SAVED configuration.
      const c = state.config;
      const channel = m[1]!;
      if (channel === 'discord') {
        if (c.DiscordWebhookUrl) await empty(route);
        else await problem(route, 'The Discord webhook URL is not configured.');
      } else if (channel === 'email') {
        if (c.SmtpHost && c.SmtpFromAddress && c.NotificationEmailTo) await empty(route);
        else await problem(route, 'SMTP is not fully configured (host, from address and recipient are required).');
      } else if (channel === 'telegram' && c.TelegramBotToken) {
        // An upstream error that quoted the request URL: ViewLok's server masks its secrets (gateway: scrubSecrets).
        await problem(route, 'Response status code does not indicate success: 401 (Unauthorized). POST https://api.telegram.org/bot•••/sendMessage');
      } else if (TEXT_CHANNELS[channel]) {
        if (TEXT_CHANNELS[channel]!.every((k) => c[k])) await empty(route);
        else await problem(route, `The ${channel} channel is not configured.`);
      } else {
        await problem(route, 'Unknown notification channel. (Parameter \'channel\')');
      }
    } else if (jc === 'Download/Test' && method === 'POST') {
      if (state.config.DownloadBackend === 'none') await problem(route, 'No download backend is configured.');
      else await empty(route);
    } else if (jc === 'Download/Servarr/Resources' && method === 'POST') {
      // ViewLok's own (gateway): `Saved` takes the key saved for that service, on the server.
      const dto = body as { Service: string; Url: string; ApiKey?: string; Saved?: boolean };
      const expected = dto.Service === 'radarr' ? SECRETS.RadarrApiKey : SECRETS.SonarrApiKey;
      const key = dto.Saved === true ? String(state.config[dto.Service === 'radarr' ? 'RadarrApiKey' : 'SonarrApiKey'] ?? '') : dto.ApiKey ?? '';
      if (!dto.Url || !key) await json(route, 'The instance URL and API key are required.', 400);
      else if (key !== expected && !key.startsWith('new-')) await problem(route, `${dto.Service === 'radarr' ? 'Radarr' : 'Sonarr'} answered 401 (Unauthorized).`);
      else await json(route, SERVARR[dto.Service === 'radarr' ? 'radarr' : 'sonarr']);
    } else if (jc === 'Intros' && method === 'GET') {
      await json(route, state.intros);
    } else if (jc === 'Intros' && method === 'POST') {
      // The bytes as the body, the name and the length in headers (gateway: intros/routes.ts).
      const name = decodeURIComponent(headers['x-intro-name'] ?? 'intro');
      const duration = Number(headers['x-intro-duration']);
      if (!contentType.startsWith('video/')) await empty(route, 415);
      else if (state.intros.Intros.length >= state.intros.MaxCount) await empty(route, 409);
      else {
        state.introsSent.push(name);
        state.intros.Intros.push({ Id: `intro-${state.introsSent.length}`, Name: name, Type: contentType, Size: req.postDataBuffer()?.length ?? 0,
          DurationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null, Enabled: true, AddedAt: '2026-12-29T10:00:00Z' });
        await json(route, state.intros);
      }
    } else if ((m = /^Intros\/([0-9a-z-]+)(\/Remove)?$/.exec(jc!)) && method === 'POST') {
      const list = state.intros.Intros;
      const at = list.findIndex((x) => x.Id === m![1]);
      if (at < 0) await empty(route, 404);
      else {
        if (m[2]) list.splice(at, 1);
        else {
          const change = body as { Enabled?: boolean; Move?: 'up' | 'down' };
          if (typeof change.Enabled === 'boolean') list[at]!.Enabled = change.Enabled;
          const to = change.Move === 'up' ? at - 1 : change.Move === 'down' ? at + 1 : at;
          if (to >= 0 && to < list.length && to !== at) list.splice(to, 0, list.splice(at, 1)[0]!);
        }
        await json(route, state.intros);
      }
    } else if (jc === 'Branding/Upload' && method === 'POST') {
      const raw = req.postDataBuffer()?.toString('latin1') ?? '';
      const file = /name="file"; filename="([^"]+)"/.exec(raw)?.[1];
      if (!file) await problem(route, 'No file was uploaded.');
      else {
        state.uploads.push(file);
        await json(route, { Url: `JellyCrowd/Branding/Image/${'b'.repeat(32)}.${file.split('.').pop()!.toLowerCase()}` });
      }
    } else {
      return false;
    }
    return true;
  }

  return { handle, calls, state };
}
