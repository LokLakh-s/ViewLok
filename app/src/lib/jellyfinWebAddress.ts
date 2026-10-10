// jellyfin-web's addresses on the server's address lead to ViewLok (asked 20/10/2026): nginx sends a browser's /web/ to /,
// and the browser keeps the address's "#/…" across the redirect.
// Here that "#/…" becomes ViewLok's page of the same thing - a title, the search, a library, the live TV, the
// settings, the administration - else the home page; put in place before the router reads the address, so that a
// member signed out finds it again after signing in. the old web interface keeps jellyfin-web.

import type { Href } from 'expo-router';
import { itemHref, libraryHref } from './routes';
import { librarySearchHref } from './search/address';

const ID = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** jellyfin-web's dashboard pages (#/dashboard/…) and ViewLok's. */
const DASHBOARD: Record<string, string> = {
  'playback/transcoding': '/admin/playback', 'playback/resume': '/admin/playback/resume', 'playback/streaming': '/admin/playback/streaming',
  'playback/trickplay': '/admin/playback/trickplay', networking: '/admin/networking', backups: '/admin/backups', plugins: '/admin/plugins',
  'plugins/repositories': '/admin/plugins/repositories', settings: '/admin/general', branding: '/admin/branding', libraries: '/admin/libraries',
  devices: '/admin/devices', activity: '/admin/activity', keys: '/admin/keys', logs: '/admin/server-logs', tasks: '/admin/tasks', users: '/admin/users',
};

/** ViewLok's page for a jellyfin-web address's "#/…" (also its older "#!/…" and "….html"), or null: not one. */
/** `taken`: the pages the bricks' screens take over (bricks/jellyfinWebPages.ts). */
export function lokviewPageFor(hash: string, taken: Readonly<Record<string, string>> = {}): string | null {
  const m = /^#!?\/([^?]*)(?:\?(.*))?$/.exec(hash);
  if (!m) return null;
  const page = m[1]!.toLowerCase().replace(/\.html$/, '').replace(/\/+$/, '');
  const query = new URLSearchParams(m[2] ?? '');
  const id = (name: string) => {
    const v = query.get(name) ?? '';
    return ID.test(v) ? v : null;
  };
  const href = (h: Href) => h as string;
  switch (page.split('/')[0]) {
    case 'details': {
      const item = id('id');
      return item ? href(itemHref(item)) : '/';
    }
    case 'search': {
      const q = (query.get('query') ?? '').trim();
      return href(librarySearchHref(q || undefined));
    }
    case 'movies':
    case 'tv':
    case 'music':
    case 'list': {
      const library = id('topParentId') ?? id('parentId');
      return library ? href(libraryHref(library)) : '/';
    }
    case 'mypreferencesmenu':
    case 'mypreferencesdisplay':
    case 'mypreferenceshome':
    case 'mypreferencesplayback':
    case 'mypreferencessubtitles':
    case 'userprofile':
      return '/settings';
    case 'dashboard':
      // Its pages ViewLok has under the same name (21/10/2026); the others: the administration's menu.
      return DASHBOARD[page.slice('dashboard'.length).replace(/^\//, '')] ?? '/admin';
    default: {
      // A page a brick's screen takes over (bricks/jellyfinWebPages.ts).
      return taken[page.split('/')[0]!] ?? '/';
    }
  }
}

/**
 * On the web, at start: a jellyfin-web address at / replaced by ViewLok's page. Before expo-router loads (index.js), as it
 * keeps the address it finds then: nothing imported here may lead to it.
 */
export function takeJellyfinWebAddress(taken: Readonly<Record<string, string>> = {}): void {
  if (typeof window === 'undefined' || !window.location || !window.history) return;
  const { pathname, hash } = window.location;
  if (pathname !== '/' || !hash) return;
  const page = lokviewPageFor(hash, taken);
  if (page) window.history.replaceState(null, '', page);
}
