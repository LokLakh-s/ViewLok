// The page shown, kept across a redraw of the screens (a new colour theme: app/(app)/_layout.tsx draws them anew under
// a new key; a music app's ui/KeepPage.tsx). The screens' stack starts again from its first page (home, /) when it is drawn anew,
// unless the page came straight from the address (React Navigation keeps it only then): seen on a brick, 15/10/2026.
// Taken back once, if the stack falls back home in the moments after the redraw; the member going anywhere else ends
// the watch.

import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePathname, useRouter, type Href } from 'expo-router';

/** How long after a redraw the stack may still start again from its first page. */
const SETTLE_MS = 1500;

/** The page shown, with its query (the web's own address; the path elsewhere). */
export const pageHere = (path: string) => (Platform.OS === 'web' && typeof location !== 'undefined' ? `${location.pathname}${location.search}` : path);

/**
 * The page a redraw should keep: the one shown just before `key` changed (null before any change). Call it where the
 * key is computed, and render <KeepPage to={…} /> inside the redrawn part.
 */
export function useKeptPage(key: string): string | null {
  const path = usePathname();
  const drawn = useRef({ key, page: null as string | null });
  if (drawn.current.key !== key) drawn.current = { key, page: pageHere(path) };
  return drawn.current.page;
}

export function KeepPage({ to }: { to: string | null }) {
  const path = usePathname();
  const router = useRouter();
  const since = useRef(Date.now());
  const done = useRef(false);
  useEffect(() => {
    const page = to?.split('?')[0];
    if (!to || !page || page === '/' || done.current) return;
    if (Date.now() - since.current > SETTLE_MS || (path !== '/' && path !== page)) {
      done.current = true;
      return;
    }
    if (path === '/') {
      done.current = true;
      router.replace(to as Href);
    }
  }, [path, to, router]);
  return null;
}
