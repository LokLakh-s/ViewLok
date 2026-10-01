// The admin's links of the navigation (branding.ts), asked once per session and shared by
// the sidebar and the phone's "Plus" sheet. As JellyCrowd's header, whatever the catalogue's
// visibility for the member (branding is site-wide: Web/header.js); JellyCrowd absent or out
// of order: no links, nothing said (they are a convenience).

import { useEffect, useSyncExternalStore } from 'react';
import { useSession } from '../session';
import { brandingApi, drawerLinks, type NavExternalLink } from './branding';
import { jellycrowd } from '.';

interface Snapshot {
  token: string | null;
  links: NavExternalLink[];
}

const NONE: NavExternalLink[] = [];
let snapshot: Snapshot = { token: null, links: NONE };
const listeners = new Set<() => void>();

function publish(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((fn) => fn());
}

async function load(token: string): Promise<void> {
  publish({ token, links: NONE });
  try {
    const branding = await brandingApi.branding(jellycrowd);
    if (snapshot.token === token) publish({ token, links: drawerLinks(branding) });
  } catch {
    // Kept empty: the navigation simply has no extra links.
  }
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
const read = () => snapshot;

export function useDrawerLinks(): NavExternalLink[] {
  const { session } = useSession();
  const token = session?.accessToken ?? null;
  const current = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (token && snapshot.token !== token) void load(token);
  }, [token]);
  return token && current.token === token ? current.links : NONE;
}
