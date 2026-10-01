// Configuration read from the environment and validated at startup: a misconfigured
// gateway must refuse to start and list every problem at once, not fail on the first
// sign-in. Secrets (the API key, the bricks') are only checked for presence,
// never echoed.

import { parseCidr } from './net.js';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

export interface Config {
  host: string;
  port: number;
  /** Holds the SQLite file lokview.db. */
  dataDir: string;
  /** TMDB's API root (TMDB_URL); TMDB itself unless a test points it at a fake. */
  tmdbUrl: string | null;
  /**
   * OMDb, for the series' genres (genres/job.ts, 17/10/2026): its key (OMDB_API_KEY; empty: the series keep TMDB's
   * genres) and its root (OMDB_URL; OMDb itself unless a test points it at a fake).
   */
  omdb: { apiKey: string; url: string | null };
  /** The web app's built files (WEB_DIR), served by the gateway itself (site.ts); empty: a web server in front does it. */
  webDir: string;
  logLevel: string;
  /** Days of daily log files kept in <DATA_DIR>/logs (logfiles.ts); 0: stdout only. */
  logRetentionDays: number;
  jellyfin: {
    /** Without a trailing slash. */
    url: string;
    apiKey: string;
    /** Jellyfin's address for the members' browsers and phones (JELLYFIN_PUBLIC_URL, without a trailing slash); empty:
     * the app asks for it (serverinfo.ts). */
    publicUrl: string;
  };
  /** Addresses/networks whose X-Forwarded-For is trusted. Empty: the socket address is the client. */
  trustedProxies: string[];
  /** ViewLok's address (SITE_URL, without a trailing slash): the e-mails' buttons and banner, the pages a brick links to; empty: none of
   * these links. */
  siteUrl: string;
  /**
   * ViewLok acts: requests go to Radarr/Sonarr (once they are set), media is deleted, the scheduled tasks run. On
   * wherever the Jellyfin watch is (the library index is what availability and deletions read), unless
   * LOKVIEW_ACTIVE=false: beside a JellyCrowd still at work.
   */
  active: boolean;
  /**
   * A folder on the disk the media are on (STORAGE_PATH), whose size and free space the storage guard reads
   * (quota/space.ts); null: the guard holds nothing.
   */
  storagePath: string | null;
  /** Following Jellyfin (library index, playback events): on unless WATCH_JELLYFIN=false. */
  watch: {
    enabled: boolean;
    /** Jellyfin user (name or id) whose WebSocket receives LibraryChanged; null: sweeps only. */
    libraryUser: string | null;
    sweepMinutes: number;
    fullSweepMinutes: number;
  };
}

export class ConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/** Splits a comma-separated list, trimming entries and dropping empty ones and duplicates. */
export function parseList(value: string | undefined): string[] {
  return [...new Set((value ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
}

export type Env = Record<string, string | undefined>;

/**
 * Reads variables of `env`, each problem pushed to `problems` (the caller throws them together): the core's
 * loadConfig, and the bricks' own settings (bricks.ts).
 */
export function envReader(env: Env, problems: string[]) {
  const raw = (name: string) => env[name]?.trim() ?? '';

  const required = (name: string): string => {
    const value = raw(name);
    if (!value) problems.push(`${name} is required`);
    return value;
  };

  const integer = (name: string, fallback: number, min: number, max: number): number => {
    const value = raw(name);
    if (!value) return fallback;
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < min || n > max) {
      problems.push(`${name} must be an integer from ${min} to ${max} (got "${value}")`);
      return fallback;
    }
    return n;
  };

  const httpUrl = (name: string, value: string): void => {
    if (!value) return;
    let ok = false;
    try {
      const url = new URL(value);
      ok = url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      // reported below
    }
    if (!ok) problems.push(`${name} must be an absolute http(s) URL (got "${value}")`);
  };

  const networks = (name: string, value: string | undefined): string[] => {
    const list = parseList(value);
    for (const entry of list) {
      if (!parseCidr(entry)) problems.push(`${name}: "${entry}" is not an IP address or CIDR network (e.g. 192.168.1.0/24)`);
    }
    return list;
  };

  const flag = (name: string, fallback = false): boolean => {
    const value = raw(name).toLowerCase();
    if (value && value !== 'true' && value !== 'false') problems.push(`${name} must be "true" or "false" (got "${raw(name)}")`);
    return value ? value === 'true' : fallback;
  };

  return { raw, required, integer, httpUrl, networks, flag };
}

export function loadConfig(env: Env = process.env): Config {
  const problems: string[] = [];
  const { raw, required, integer, httpUrl, networks, flag } = envReader(env, problems);

  const jellyfinUrl = required('JELLYFIN_URL');
  httpUrl('JELLYFIN_URL', jellyfinUrl);
  const apiKey = required('JELLYFIN_API_KEY');

  const logLevel = raw('LOG_LEVEL').toLowerCase() || 'info';
  if (!LOG_LEVELS.includes(logLevel)) problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')} (got "${raw('LOG_LEVEL')}")`);

  const watching = flag('WATCH_JELLYFIN', true);

  const config: Config = {
    host: raw('HOST') || '0.0.0.0',
    port: integer('PORT', 8080, 1, 65535),
    dataDir: raw('DATA_DIR') || '/data',
    tmdbUrl: raw('TMDB_URL') || null,
    omdb: { apiKey: raw('OMDB_API_KEY'), url: raw('OMDB_URL') || null },
    webDir: raw('WEB_DIR'),
    logLevel,
    logRetentionDays: integer('LOG_RETENTION_DAYS', 14, 0, 365),
    jellyfin: { url: jellyfinUrl.replace(/\/+$/, ''), apiKey, publicUrl: raw('JELLYFIN_PUBLIC_URL').replace(/\/+$/, '') },
    // Unset means nginx on the same host; set but empty means no proxy at all.
    trustedProxies: networks('TRUSTED_PROXIES', env.TRUSTED_PROXIES ?? '127.0.0.1'),
    siteUrl: raw('SITE_URL').replace(/\/+$/, ''),
    active: flag('LOKVIEW_ACTIVE', watching),
    storagePath: raw('STORAGE_PATH').replace(/(.)\/+$/, '$1') || null,
    watch: {
      enabled: watching,
      libraryUser: raw('WATCH_LIBRARY_USER') || null,
      sweepMinutes: integer('WATCH_SWEEP_MINUTES', 5, 1, 1440),
      fullSweepMinutes: integer('WATCH_FULL_SWEEP_MINUTES', 60, 1, 10080),
    },
  };

  // Availability, deletions and the next season read the library index, which only the watch keeps.
  if (config.tmdbUrl) httpUrl('TMDB_URL', config.tmdbUrl);
  if (config.omdb.url) httpUrl('OMDB_URL', config.omdb.url);
  if (config.siteUrl) httpUrl('SITE_URL', config.siteUrl);
  if (config.jellyfin.publicUrl) httpUrl('JELLYFIN_PUBLIC_URL', config.jellyfin.publicUrl);
  if (config.active && !config.watch.enabled) problems.push('LOKVIEW_ACTIVE=true needs WATCH_JELLYFIN=true (the library index)');

  if (problems.length > 0) throw new ConfigError(problems);
  return config;
}
