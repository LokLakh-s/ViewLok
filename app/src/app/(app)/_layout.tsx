// The signed-in area: the navigation around the screens (ui/nav/: the sidebar on a wide
// window, the header row and the tab bar on a phone). Nothing mounts before the session is
// open, so no screen ever asks Jellyfin anonymously. The player and the sign-in pages are
// outside this area: full screen, without navigation. The request dialog a catalogue card opens is
// mounted here, once (ui/jellycrowd/RequestLauncher.tsx). A screen that breaks shows ScreenError (and is
// reported) under the root layout, the session kept.

import { View } from 'react-native';
import { Stack } from 'expo-router';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { RequestLauncherProvider } from '@/ui/jellycrowd/RequestLauncher';
import { brickBands, bricks } from '@/bricks/installed';
import { OfflineBand } from '@/ui/offline/OfflineBand';
import { KeepPage, useKeptPage } from '@/ui/KeepPage';
import { AppFrame } from '@/ui/nav/AppFrame';
import { NavProvider } from '@/ui/nav/NavState';
import { colors } from '@/ui/theme';
import { ScreenError } from '@/ui/ScreenError';

export const ErrorBoundary = ScreenError;

export default function AppLayout() {
  const { status } = useSession();
  // A new colour theme draws the area again, in its colours (a new key: lib/theme.tsx, as a music app).
  const { version } = useTheme();
  // A new theme draws the screens anew: on the same page (ui/KeepPage.tsx).
  const kept = useKeptPage(String(version));
  if (status !== 'signedIn') return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <View key={version} style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeepPage to={kept} />
      <NavProvider>
        <AppFrame>
          <RequestLauncherProvider>
            <OfflineBand />
            {/* The bricks' bands (bricks/types.ts, BrickBand: the shared theme's notice, the e-mail's…), then their notices. */}
            {brickBands().map(({ name, Band }) => <Band key={name} />)}
            {bricks.map(({ name, Notice }) => (Notice ? <Notice key={name} /> : null))}
            <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.bg } }} />
            {/* What the bricks keep over the screens (bricks/types.ts, Overlay: the audiobook playing…). */}
            {bricks.map(({ name, Overlay }) => (Overlay ? <Overlay key={name} /> : null))}
          </RequestLauncherProvider>
        </AppFrame>
      </NavProvider>
    </View>
  );
}
