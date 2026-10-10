// Finding the servers, when the app was not built with their addresses (config.ts, ADDRESSES_GIVEN): the app's own server
// first (the one this page comes from; in the native app, the address the member gives), which says where Jellyfin is and
// which one it is (GET /server, gateway/src/serverinfo.ts). When it does not know the address, the usual one is tried
// (the same host, port 8096), else the member is asked. Whatever they give is checked to be that same Jellyfin.
// Kept on the device: the next start does not wait, and asks again behind.

import { ADDRESSES_GIVEN, setFoundAddresses } from './config';
import { isNative } from './platform';
import { persistentStore, type KeyValueStore } from './storage';
import { desktopBridge } from './tvMode';

const KEY = 'lokview.servers';
const TIMEOUT_MS = 8_000;

/** The oldest Jellyfin the app works with. */
export const OLDEST_JELLYFIN = '10.11';

export interface FoundServers {
  /** The app's server (native app); '' on the web: the page's own. */
  site: string;
  jellyfin: string;
  jellyfinId: string | null;
  jellyfinVersion: string | null;
  /** The member gave Jellyfin's address: the app's server does not know it. */
  typed: boolean;
}

export type ServersState =
  | { step: 'searching' }
  /** Every address known: the app may sign in. */
  | { step: 'ready' }
  /** The native app: which server is yours? */
  | { step: 'site' }
  /** The app's server does not know Jellyfin's address. */
  | { step: 'jellyfin'; site: string; guess: string; jellyfinId: string | null }
  /** The app's server does not answer. */
  | { step: 'unreachable'; site: string }
  | { step: 'tooOld'; version: string };

/** What refused an address a member gave. */
export type AddressError = 'no_answer' | 'other_server' | 'too_old' | 'needs_https';

export interface ServersOptions {
  given: boolean;
  native: boolean;
  store: KeyValueStore;
  fetchFn: typeof fetch;
  /** The page's address (web), '' in the native app. */
  origin(): string;
  onFound(found: { jellyfin: string; site: string }): void;
  /** The desktop app, when it asks for the server's address (desktop/setup.js): back to its question. */
  leave?: () => void;
}

/** Whether `version` ("10.11.3", "12.1.0") is at least `oldest`; one that cannot be read counts as recent. */
export function versionAtLeast(version: string | null, oldest: string): boolean {
  if (!version || !/^\d+(\.\d+)*/.test(version)) return true;
  const v = version.split('.').map((n) => Number.parseInt(n, 10));
  const o = oldest.split('.').map(Number);
  for (let i = 0; i < o.length; i++) {
    const d = (v[i] ?? 0) - o[i]!;
    if (d !== 0) return d > 0;
  }
  return true;
}

/** The addresses to try for what a member typed: as it is with its http(s)://, else both, the likelier first. */
export function addressesOf(typed: string): string[] {
  const text = typed.trim().replace(/[?#].*$/, '').replace(/\/web(\/index\.html)?\/*$/i, '').replace(/\/+$/, '');
  if (!text || /\s/.test(text)) return [];
  const schemes = /^https?:\/\//i.test(text) ? [''] : /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? []
    // At home: an IP address, a name without a dot or in .local/.lan, a port of its own.
    : /^(\[|\d+\.\d+\.\d+\.\d+|[^./:]+(:|\/|$))|\.(local|lan|home)\b|:\d+/i.test(text) ? ['http://', 'https://'] : ['https://', 'http://'];
  return schemes.map((s) => s + text).filter((url) => { try { return !!new URL(url).hostname; } catch { return false; } });
}

/** Where Jellyfin usually is: the same machine, its own port. */
export function usualJellyfin(site: string): string {
  try {
    const url = new URL(site);
    return `${url.protocol}//${url.hostname}:8096`;
  } catch {
    return '';
  }
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
/** A server's id, written alike whoever says it (dashes, case). */
const idOf = (v: unknown) => text(v)?.replace(/-/g, '').toLowerCase() ?? null;

interface SiteAnswer { jellyfin: string | null; jellyfinId: string | null; jellyfinVersion: string | null }

export function createServers(o: ServersOptions) {
  let state: ServersState = { step: o.given ? 'ready' : 'searching' };
  let known: FoundServers | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ServersState) => { state = next; listeners.forEach((fn) => fn()); };

  async function json(url: string): Promise<Record<string, unknown> | null> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const res = await o.fetchFn(url, { headers: { accept: 'application/json' }, signal: stop.signal });
      const value = res.ok ? ((await res.json()) as unknown) : null;
      return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The app's server at `site` ('': the page's own); null: none answers there. */
  async function askSiteAt(site: string): Promise<SiteAnswer | null> {
    const v = await json(`${site}/lokview-api/server`);
    // Any site answers something: this one says what it is.
    if (!v || !('JellyfinId' in v) || !text(v.Version)) return null;
    return { jellyfin: text(v.JellyfinUrl)?.replace(/\/+$/, '') ?? null, jellyfinId: idOf(v.JellyfinId), jellyfinVersion: text(v.JellyfinVersion) };
  }

  async function askJellyfinAt(url: string): Promise<{ id: string; version: string | null } | null> {
    const v = await json(`${url}/System/Info/Public`);
    const id = idOf(v?.Id);
    return id ? { id, version: text(v?.Version) } : null;
  }

  function keep(next: FoundServers): void {
    known = next;
    o.store.set(KEY, JSON.stringify(next));
    o.onFound(next);
    set({ step: 'ready' });
  }

  function readKept(): FoundServers | null {
    try {
      const v = JSON.parse(o.store.get(KEY) ?? 'null') as Partial<FoundServers> | null;
      if (!v || typeof v.jellyfin !== 'string' || !v.jellyfin || typeof v.site !== 'string' || (o.native && !v.site)) return null;
      return { site: v.site, jellyfin: v.jellyfin, jellyfinId: text(v.jellyfinId), jellyfinVersion: text(v.jellyfinVersion), typed: v.typed === true };
    } catch {
      return null;
    }
  }

  /** From what the app's server says to the addresses, or to the question left. */
  async function settle(site: string, answer: SiteAnswer): Promise<void> {
    if (!versionAtLeast(answer.jellyfinVersion, OLDEST_JELLYFIN)) return set({ step: 'tooOld', version: answer.jellyfinVersion! });
    const common = { site, jellyfinId: answer.jellyfinId, jellyfinVersion: answer.jellyfinVersion };
    if (answer.jellyfin) return keep({ ...common, jellyfin: answer.jellyfin, typed: false });
    const guess = usualJellyfin(site || o.origin());
    const there = guess ? await askJellyfinAt(guess) : null;
    if (there && there.id === answer.jellyfinId) return keep({ ...common, jellyfin: guess, typed: false });
    set({ step: 'jellyfin', site, guess, jellyfinId: answer.jellyfinId });
  }

  async function search(site: string): Promise<void> {
    set({ step: 'searching' });
    const answer = await askSiteAt(site);
    if (answer) await settle(site, answer);
    else set({ step: 'unreachable', site });
  }

  /** The kept addresses, asked again while the app runs on them: moved, updated, or another Jellyfin's now. */
  async function refresh(kept: FoundServers): Promise<void> {
    const answer = await askSiteAt(kept.site);
    if (!answer || known !== kept) return;
    const same = !kept.jellyfinId || !answer.jellyfinId || kept.jellyfinId === answer.jellyfinId;
    if (!same || !versionAtLeast(answer.jellyfinVersion, OLDEST_JELLYFIN)) return settle(kept.site, answer);
    const next: FoundServers = {
      ...kept,
      jellyfin: answer.jellyfin ?? kept.jellyfin,
      typed: answer.jellyfin ? false : kept.typed,
      jellyfinId: answer.jellyfinId ?? kept.jellyfinId,
      jellyfinVersion: answer.jellyfinVersion ?? kept.jellyfinVersion,
    };
    if (JSON.stringify(next) !== JSON.stringify(kept)) keep(next);
  }

  return {
    get: (): ServersState => state,
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },

    /** Start-up: ready at once with the addresses kept, else once the app's server answered (or a question is left). */
    async start(): Promise<void> {
      if (o.given) return;
      const kept = readKept();
      if (kept) {
        keep(kept);
        void refresh(known!);
      } else if (o.native) set({ step: 'site' });
      else await search('');
    },

    /** Again, after « the server does not answer » or a version too old. */
    async retry(): Promise<void> {
      if (o.given) return;
      if (state.step === 'unreachable') await search(state.site);
      else if (o.native && !known) set({ step: 'site' });
      else await search(known?.site ?? '');
    },

    /** The native app's server, as the member gives it; resolves with what refused it, or null. */
    async giveSite(typed: string): Promise<AddressError | null> {
      for (const site of addressesOf(typed)) {
        const answer = await askSiteAt(site);
        if (!answer) continue;
        await settle(site, answer);
        return null;
      }
      return 'no_answer';
    },

    /** Jellyfin's address, as the member gives it. */
    async giveJellyfin(typed: string): Promise<AddressError | null> {
      if (state.step !== 'jellyfin') return null;
      const { site, jellyfinId } = state;
      const urls = addressesOf(typed);
      for (const jellyfin of urls) {
        const there = await askJellyfinAt(jellyfin);
        if (!there) continue;
        if (jellyfinId && there.id !== jellyfinId) return 'other_server';
        if (!versionAtLeast(there.version, OLDEST_JELLYFIN)) return 'too_old';
        keep({ site, jellyfin, jellyfinId: there.id, jellyfinVersion: there.version, typed: true });
        return null;
      }
      // A browser's page in https may not call an address in http.
      return urls.length && !urls.some((u) => /^https:/i.test(u)) && o.origin().startsWith('https:') ? 'needs_https' : 'no_answer';
    },

    /** Whether the app's server itself is one the member gave: the native app, the desktop app. */
    picksSite: (): boolean => !o.given && (o.native || !!o.leave),

    /** Whether the member chose an address, and may choose another. */
    canChange: (): boolean => !o.given && known !== null && (o.native || !!o.leave || known.typed),

    /** « Changer de serveur ». */
    async change(): Promise<void> {
      if (o.given) return;
      o.store.remove(KEY);
      // The page goes: what is on the screen stays until then.
      if (o.leave) return o.leave();
      known = null;
      o.onFound({ jellyfin: '', site: '' });
      if (o.native) set({ step: 'site' });
      else await search('');
    },

    /** Jellyfin's version; null: not known (the addresses were given), taken as a recent one. */
    jellyfinVersion: (): string | null => known?.jellyfinVersion ?? null,
  };
}

export const servers = createServers({
  given: ADDRESSES_GIVEN,
  native: isNative,
  store: persistentStore,
  fetchFn: (input, init) => fetch(input, init),
  origin: () => (isNative || typeof window === 'undefined' ? '' : window.location?.origin ?? ''),
  onFound: setFoundAddresses,
  leave: desktopBridge()?.changeServer,
});

/** Whether this server's Jellyfin has what came with `version`: what it lacks is not shown. */
export const jellyfinAtLeast = (version: string): boolean => versionAtLeast(servers.jellyfinVersion(), version);
