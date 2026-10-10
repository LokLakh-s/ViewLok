// The signed-in area's frame, in a music app's layout: the sidebar beside the screens on a wide
// window; on a phone, the header row over them and the tab bar under them. The screens'
// Stack keeps its place in the tree whichever is shown, so crossing from one layout to the
// other neither reloads a screen nor loses its state; the menus and panels, mounted once
// above, stay open through it.
//
// Phone or computer: from SIDEBAR_FROM_HERE on (lib/nav.ts: sooner with a mouse than with a
// finger, as a music app), and once a layout is shown the window must go LAYOUT_HYSTERESIS points
// back past the line to switch (a scrollbar that comes and goes there makes no flicker).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@/i18n';
import { APP_VERSION } from '@/lib/config';
import { TV_LAYOUT } from '@/lib/auth/onTv';
import { sidebarLayout } from '@/lib/nav';
import { takeUpdatedMark } from '@/lib/webUpdate';
import { MemberBarProvider, MemberOverlays } from '../jellycrowd/member/MemberBar';
import { NavFrameContext, SIDEBAR_FROM_HERE, useSidebarWidth, type NavFrame } from '../layout';
import { colors } from '../theme';
import { useNav } from './NavState';
import { NavOverlays } from './Overlays';
import { HEADER_HEIGHT, PhoneHeader, TAB_BAR_HEIGHT, TabBar } from './PhoneBars';
import { Sidebar } from './Sidebar';
import { DesktopUpdateBanner } from './DesktopUpdateBanner';
import { Toast, type ToastMessage } from '../Toast';
import { dismissFlash, useFlash } from '@/lib/flash';
import { OverlayHost } from '../OverlayHost';
import { useViewport } from '@/lib/uiScale';

/** Whether the sidebar shows, kept from one render to the next (the hysteresis needs what was shown). */
function useSidebarShown(): boolean {
  const { width } = useViewport();
  const shown = useRef<boolean | null>(null);
  // A TV, always (21/11/2026, the administrator's choice, after the TV bench): its remote never leaves the screens for
  // the phone's header row and tab bar (fixed above and under them), while it reaches a column on the left with ⬅.
  shown.current = TV_LAYOUT || sidebarLayout(shown.current, width, SIDEBAR_FROM_HERE);
  return shown.current;
}

export function AppFrame({ children }: { children: ReactNode }) {
  const sidebar = useSidebarShown();
  const sidebarWidth = useSidebarWidth();
  const insets = useSafeAreaInsets();
  const nav = useNav();
  const frame = useMemo<NavFrame>(() => (sidebar
    ? { left: sidebarWidth, top: 0, bottom: 0 }
    : { left: 0, top: HEADER_HEIGHT + insets.top, bottom: TAB_BAR_HEIGHT + insets.bottom }), [sidebar, sidebarWidth, insets.top, insets.bottom]);

  // The site took its new version by itself (lib/webUpdate.ts): said once. Its own message's place only then (the
  // screens have theirs), empty first so that a screen reader hears the words come.
  const [afterUpdate, setAfterUpdate] = useState(takeUpdatedMark);
  const [updated, setUpdated] = useState<ToastMessage | null>(null);
  useEffect(() => {
    if (afterUpdate) setUpdated({ text: t('nav.update.done', { version: APP_VERSION }), tone: 'ok', id: 1 });
  }, [afterUpdate]);
  const dismissUpdated = useCallback(() => { setUpdated(null); setAfterUpdate(false); }, []);
  // A word whose page is gone (lib/flash.ts).
  const flashed = useFlash();

  // "Plus" belongs to the phone's tabs: it goes with them (its entries are in the sidebar).
  const { open, close } = nav;
  useEffect(() => { if (sidebar && open === 'more') close(); }, [sidebar, open, close]);

  return (
    <NavFrameContext.Provider value={frame}>
      <OverlayHost>
        <MemberBarProvider enabled={nav.rights.visible}>
          <View style={{ flex: 1, backgroundColor: colors.bg }}>
            {/* The desktop app's next version, when it waits for a restart (empty otherwise: the screens keep their place). */}
            <DesktopUpdateBanner />
            <View style={{ flex: 1, flexDirection: sidebar ? 'row' : 'column' }}>
              {sidebar ? <Sidebar /> : <PhoneHeader />}
              <View role="main" style={{ flex: 1, minWidth: 0 }}>{children}</View>
              {sidebar ? null : <TabBar />}
            </View>
          </View>
          <MemberOverlays />
          <NavOverlays />
          {afterUpdate ? <Toast message={updated} onDismiss={dismissUpdated} dismissLabel={t('nav.update.dismiss')} /> : null}
          {flashed ? <Toast message={flashed} onDismiss={dismissFlash} dismissLabel={t('nav.update.dismiss')} /> : null}
        </MemberBarProvider>
      </OverlayHost>
    </NavFrameContext.Provider>
  );
}
