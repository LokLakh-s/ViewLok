// The navigation's shared state, mounted once by the signed-in layout: it outlives a switch
// between the phone's layout and the computer's, so a menu open in one is still open in the
// other. What the member is entitled to (the top bar's rules, unchanged: lib/nav.ts), the
// libraries, the quota, which of the account menu and the "Plus" sheet is open, and the title
// a screen gave itself for the phone's header (ScreenHeader.tsx).

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { View } from 'react-native';
import { quotaRing } from '@/lib/jellycrowd/myMediaView';
import type { QuotaInfo } from '@/lib/jellycrowd/types';
import { showsEntryPoints, useCatalogAccess, useJellyCrowdSettings } from '@/lib/jellycrowd/useAccess';
import { useQuota } from '@/lib/jellycrowd/useQuota';
import type { LibraryLink, NavIcon, NavRights } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { useLibraries } from '@/lib/useLibraries';
import { bricks, feedbackFor } from '@/bricks/installed';
import { useCanDownload } from '@/lib/useMyPolicy';
import { offline, useOfflineCopies } from '@/lib/offline/store';
import { useAdminEntry } from '../admin/useAdminEntry';
import type { ProfileFlow } from '../kids/ProfileDialog';
import type { MenuAnchor } from '../Menu';
import { toLayout } from '@/lib/uiScale';

export type NavOverlay = 'account' | 'more';

/** A screen's own title, for the address it was given on (the header shows it only there). */
export interface ScreenTitle { path: string; title: string }

interface NavState {
  rights: NavRights;
  libraries: LibraryLink[];
  /** The quota while the catalogue is open to the member (undefined: not known yet; null: failed). */
  quota: QuotaInfo | null | undefined;
  /** The ring around the avatar (null: none to draw). */
  ring: ReturnType<typeof quotaRing>;
  name: string;
  open: NavOverlay | null;
  /** Where the account menu opens from (the button that opened it, measured). */
  anchor: MenuAnchor | null;
  /** The account button now shown (the sidebar's row, or the phone's avatar). */
  accountButton: RefObject<View | null>;
  /** The "Plus" tab: the focus goes back to it. */
  moreButton: RefObject<View | null>;
  openAccount(): void;
  openMore(): void;
  /** Closes what is open; the focus goes back to the button that opened it. */
  close(): void;
  /** Measures the account button again (the layout changed under an open menu). */
  remeasure(): void;
  /** « Donner mon avis » (the rights' `feedback`), or "Signaler un problème", open over the page. */
  reporting: boolean;
  setReporting(on: boolean): void;
  /** A profile switch under way (ui/kids/ProfileDialog.tsx): to a child's, or back to the parent's. */
  profileFlow: ProfileFlow | null;
  setProfileFlow(flow: ProfileFlow | null): void;
  title: ScreenTitle | null;
}

const NavContext = createContext<NavState | null>(null);
/** Apart, and stable: a screen setting its title does not draw again with every menu. */
const TitleSetter = createContext<((title: ScreenTitle) => void) | null>(null);

type Focusable = { focus?(): void };

export function NavProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const { access } = useCatalogAccess();
  const settings = useJellyCrowdSettings();
  const admin = useAdminEntry();
  const libraries = useLibraries();
  // The bricks' entries (bricks/types.ts): their hooks, always the same ones in the same order.
  const brickEntries = bricks.flatMap((b) => b.useNavEntries?.() ?? []);
  const brickKey = brickEntries.map((e) => e.id).join(',');
  const canDownload = useCanDownload();
  const offlineHere = offline.available;
  const offlineCopies = useOfflineCopies().length;
  const visible = access.kind === 'visible';
  const [open, setOpen] = useState<NavOverlay | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [reporting, setReporting] = useState(false);
  const [profileFlow, setProfileFlow] = useState<ProfileFlow | null>(null);
  const [title, setTitle] = useState<ScreenTitle | null>(null);
  // The quota, shared with "Mes médias"; asked again on opening a menu if a minute old.
  const { quota } = useQuota(visible, open ? 60_000 : undefined);
  const accountButton = useRef<View | null>(null);
  const moreButton = useRef<View | null>(null);
  const openRef = useRef<NavOverlay | null>(null);
  openRef.current = open;

  const measure = useCallback((then?: () => void) => {
    const node = accountButton.current;
    if (!node) {
      setAnchor(null);
      then?.();
      return;
    }
    // On screen: in the page's units (the interface's size, lib/uiScale.ts).
    node.measureInWindow((x, y, width, height) => {
      setAnchor({ x: toLayout(x), y: toLayout(y), width: toLayout(width), height: toLayout(height) });
      then?.();
    });
  }, []);
  const openAccount = useCallback(() => measure(() => setOpen('account')), [measure]);
  const openMore = useCallback(() => setOpen('more'), []);
  const close = useCallback(() => {
    const back = openRef.current === 'more' ? moreButton.current : accountButton.current;
    setOpen(null);
    (back as unknown as Focusable | null)?.focus?.();
  }, []);
  const remeasure = useCallback(() => measure(), [measure]);

  const rights = useMemo<NavRights>(() => ({
    catalog: showsEntryPoints(access),
    visible,
    admin,
    // The guide is ViewLok's own (21/10/2026), for every member, unless the administrator turned it off; with the
    // catalogue out of reach (its settings unknown), it is offered all the same.
    guide: settings ? settings.guideEnabled === true : access.kind === 'unavailable' || access.kind === 'hidden',
    child: access.kind === 'visible' && access.isChild,
    viewing: visible && !(access.kind === 'visible' && access.isChild),
    bricks: brickEntries,
    feedback: feedbackFor(access) !== null,
    playlists: settings?.playlistsEnabled === true,
    // The Android app's copies (lib/offline/): for an account allowed to download, or while some are kept.
    offline: offlineHere && (canDownload || offlineCopies > 0),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the bricks' entries change with their ids (brickKey)
  }), [access, visible, admin, settings?.guideEnabled, settings?.playlistsEnabled, brickKey, canDownload, offlineCopies]);
  // Jellyfin's "Collections" under Bibliothèques only when the administrator turned them on (lib/listFeatures.ts).
  const collections = settings?.collectionsEnabled === true;
  // A brick's libraries have their icons (bricks/types.ts, useLibraryIcons: the audiobooks', a headset). Their hooks,
  // always in order.
  const libraryIcons: Readonly<Record<string, NavIcon>> = Object.assign({}, ...bricks.map((b) => b.useLibraryIcons?.() ?? {}));
  const iconsKey = JSON.stringify(libraryIcons);
  const shownLibraries = useMemo(() => (collections ? libraries : libraries.filter((l) => l.href !== '/collections'))
    .map((l) => {
      const icon = libraryIcons[l.id.replace(/-/g, '').toLowerCase()];
      return icon ? { ...l, icon } : l;
    }),
  [libraries, collections, iconsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- the icons change with iconsKey

  const value = useMemo<NavState>(() => ({
    rights, libraries: shownLibraries, quota: visible ? quota : undefined, ring: visible ? quotaRing(quota) : null, name: session?.user.name ?? '',
    open, anchor, accountButton, moreButton, openAccount, openMore, close, remeasure, reporting, setReporting, profileFlow, setProfileFlow, title,
  }), [rights, shownLibraries, visible, quota, session?.user.name, open, anchor, openAccount, openMore, close, remeasure, reporting, profileFlow, title]);

  return (
    <TitleSetter.Provider value={setTitle}>
      <NavContext.Provider value={value}>{children}</NavContext.Provider>
    </TitleSetter.Provider>
  );
}

export function useNav(): NavState {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav outside NavProvider');
  return nav;
}

/** How a screen gives its title to the phone's header (null outside the signed-in area). */
export const useTitleSetter = () => useContext(TitleSetter);
