// The apps to install (GET /apps): the project's releases on GitHub (brand.releases), asked by the server, so that the
// members' devices never call GitHub. Each app's newest file, its version read in the file's name: a release's own
// number is the whole project's, and an app unchanged since keeps its own.
//
// Android's app is the whole interface and this server answers it: one newer than the site served here (version.txt)
// waits for the server's own update. The desktop app only shows the site.

import type { FastifyBaseLogger } from 'fastify';

export const SYSTEMS = ['Windows', 'Mac', 'Linux', 'Android'] as const;
export type System = (typeof SYSTEMS)[number];
export interface AppFile {
  Version: string;
  Url: string;
}
export type AppsAnswer = Record<System, AppFile | null>;

const FILE: Readonly<Record<System, RegExp>> = { Windows: /\.exe$/i, Mac: /\.dmg$/i, Linux: /\.AppImage$/i, Android: /\.apk$/i };
const VERSION = /(?:^|[-_v])(\d+\.\d+\.\d+)(?=[-_.])/;
/** How long GitHub's answer is kept, and how long before it is asked again after a failure. */
const KEPT_MS = 3600_000;
const RETRY_MS = 10 * 60_000;
const TIMEOUT_MS = 10_000;

const none = (): AppsAnswer => ({ Windows: null, Mac: null, Linux: null, Android: null });

function after(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i]! > (y[i] ?? 0);
}

/** GitHub's list of releases, read: the newest file of each app; Android's, no newer than `site` when it is known. */
export function appsOf(releases: unknown, repository: string, site: string | null): AppsAnswer {
  const out = none();
  const from = `https://github.com/${repository}/releases/download/`;
  for (const release of Array.isArray(releases) ? releases as Record<string, unknown>[] : []) {
    if (release?.draft || release?.prerelease || !Array.isArray(release?.assets)) continue;
    for (const { name, browser_download_url: url } of release.assets as { name?: unknown; browser_download_url?: unknown }[]) {
      if (typeof name !== 'string' || typeof url !== 'string' || !url.startsWith(from)) continue;
      const system = SYSTEMS.find((s) => FILE[s].test(name));
      const version = VERSION.exec(name)?.[1];
      if (!system || !version || (system === 'Android' && site && after(version, site))) continue;
      if (!out[system] || after(version, out[system].Version)) out[system] = { Version: version, Url: url };
    }
  }
  return out;
}

export class Releases {
  private known = none();
  private askAt = Number.NEGATIVE_INFINITY;
  private asking: Promise<void> | null = null;

  constructor(private readonly o: {
    /** "owner/repository"; null: none, nothing is asked. */
    repository: string | null;
    userAgent: string;
    /** The version of the site served here; null: not known. */
    site: string | null;
    fetchFn?: typeof fetch;
    now: () => Date;
    log: Pick<FastifyBaseLogger, 'warn'>;
  }) {}

  async get(): Promise<AppsAnswer> {
    if (this.o.repository && this.o.now().getTime() >= this.askAt) await (this.asking ??= this.ask(this.o.repository).finally(() => { this.asking = null; }));
    return this.known;
  }

  private async ask(repository: string): Promise<void> {
    let wait = KEPT_MS;
    try {
      const res = await (this.o.fetchFn ?? fetch)(`https://api.github.com/repos/${repository}/releases?per_page=20`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': this.o.userAgent }, signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.known = appsOf(await res.json(), repository, this.o.site);
    } catch (err) {
      // What was known stands.
      wait = RETRY_MS;
      this.o.log.warn({ reason: (err as Error).message }, 'GitHub does not say which apps are released');
    }
    this.askAt = this.o.now().getTime() + wait;
  }
}
