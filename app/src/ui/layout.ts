// Screen sizes. A phone keeps one narrow column and small cards; a computer or a
// tablet gets larger cards and the room it has: the whole window, less the sidebar
// once the navigation is one (ui/nav/, a music app's layout).

import { createContext, useContext, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { clampSidebarWidth, readSidebarWidth, SIDEBAR_FROM, sidebarWidthIn, writeSidebarWidth } from '@/lib/nav';
import { persistentStore } from '@/lib/storage';
import { useViewport } from '@/lib/uiScale';
import { space } from './theme';

/** From this width on, a "wide" layout: larger cards, wider margins, scroll arrows. */
export const WIDE_FROM = 800;

export function useWide(): boolean {
  return useViewport().width >= WIDE_FROM;
}

/** The space between a grid's columns (useGridColumns); a wide poster card spans two columns and this space. */
export function useGridGap(): number {
  return useWide() ? space.lg : space.md;
}

/** A mouse or a trackpad (a computer): known once, as a music app does. */
export const finePointer = Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches === true;

/** From this window width on, the sidebar replaces the phone's tabs on this device (lib/nav.ts). */
export const SIDEBAR_FROM_HERE = finePointer ? SIDEBAR_FROM.pointer : SIDEBAR_FROM.touch;

// The sidebar's width: dragged by its edge, kept on this device (localStorage, every access guarded).
let chosenWidth = readSidebarWidth(persistentStore);
const widthListeners = new Set<() => void>();

/** A new width; `save` false while it is being dragged (kept once dropped). */
export function setSidebarWidth(w: number, save = true): void {
  chosenWidth = clampSidebarWidth(w);
  if (save) writeSidebarWidth(persistentStore, chosenWidth);
  for (const l of widthListeners) l();
}

/** The sidebar's width as drawn: the one chosen, unless the window is too narrow for it. */
export function useSidebarWidth(): number {
  const chosen = useSyncExternalStore((l) => { widthListeners.add(l); return () => widthListeners.delete(l); }, () => chosenWidth, () => chosenWidth);
  return sidebarWidthIn(chosen, useViewport().width);
}

/** What the navigation takes from the window, as the signed-in layout draws it. */
export interface NavFrame {
  /** The width the sidebar takes on the left (0: no sidebar). */
  left: number;
  /** The height of the phone's header row (0: none); it shows the screen's title (ui/nav/ScreenHeader). */
  top: number;
  /** The height the tab bar takes at the bottom: notices fixed to the window sit above it. */
  bottom: number;
}

/** Outside the signed-in area (the player, sign-in): nothing around the screen. */
export const NavFrameContext = createContext<NavFrame>({ left: 0, top: 0, bottom: 0 });

export const useNavFrame = () => useContext(NavFrameContext);

/** The width the screens really have: the window less the sidebar. */
export function useContentWidth(): number {
  const { width } = useViewport();
  return width - useNavFrame().left;
}

/** Side margin of the content. */
export function useGutter(): number {
  const width = useContentWidth();
  return width >= 1400 ? 48 : width >= WIDE_FROM ? 32 : 16;
}

/** Card widths, as the room allows: posters (2:3) and wide cards (16:9). */
export function useCardSizes(): { poster: number; wide: number } {
  const width = useContentWidth();
  if (width >= 1600) return { poster: 180, wide: 320 };
  if (width >= WIDE_FROM) return { poster: 160, wide: 280 };
  return { poster: 116, wide: 230 };
}
