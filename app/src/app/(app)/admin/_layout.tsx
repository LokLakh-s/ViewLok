// The administration area (JellyCrowd's admin features, through its HTTP API). Only for
// a Jellyfin administrator: the session says so, and JellyCrowd confirms it (GET
// Settings/Visibility, IsAdmin). Anyone else who opens an /admin address gets the
// refusal page, without a single call to JellyCrowd.

import { View } from 'react-native';
import { Slot } from 'expo-router';
import { adminAccess } from '@/lib/jellycrowd/admin/access';
import { loadVisibility } from '@/lib/jellycrowd/admin/visibility';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '@/ui/kit';
import { NavFrameContext, useContentWidth, useGutter, useNavFrame } from '@/ui/layout';
import { AdminTip } from '@/ui/admin/AdminTip';
import { AdminMenu, MENU_BESIDE_FROM, MENU_WIDTH, MenuBesideContext } from '@/ui/admin/AdminMenu';
import { LoadError, Refusal } from '@/ui/admin/Shell';
import { colors } from '@/ui/theme';

function Granted() {
  const gutter = useGutter();
  const visibility = useAsync(() => loadVisibility(), []);
  if (!visibility.data) {
    return visibility.error
      ? <View style={{ padding: gutter }}><LoadError error={visibility.error} onRetry={visibility.reload} /></View>
      : <Loading />;
  }
  if (adminAccess(true, visibility.data) === 'refused') return <Refusal />;
  return <Frame />;
}

/**
 * The menu beside the pages when there is room (the pages then have that much less), else the pages alone. The
 * same tree either way: a page is never mounted again when the menu comes or goes (a window resized, a phone
 * turned), so it keeps its data and what is being edited.
 */
function Frame() {
  const beside = useContentWidth() >= MENU_BESIDE_FROM;
  const frame = useNavFrame();
  return (
    <View style={{ flex: 1 }}>
      <AdminTip />
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {beside ? <AdminMenu /> : null}
        <NavFrameContext.Provider value={beside ? { ...frame, left: frame.left + MENU_WIDTH } : frame}>
          <MenuBesideContext.Provider value={beside}>
            <View style={{ flex: 1 }}>
              <Slot />
            </View>
          </MenuBesideContext.Provider>
        </NavFrameContext.Provider>
      </View>
    </View>
  );
}

export default function AdminLayout() {
  const { session } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {session?.user.isAdmin ? <Granted /> : <Refusal />}
    </View>
  );
}
