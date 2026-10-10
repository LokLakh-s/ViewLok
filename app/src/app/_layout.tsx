// Root layout: the session, and where it sends the member. Signed out, every address
// leads to the sign-in screen; signed in, the sign-in pages lead back to where the
// member was going. Until the session is known (start-up, a silent sign-in on its way),
// the ViewLok mark covers everything: no sign-in screen flashes by. What breaks or fails is reported to the
// gateway's log (lib/report): uncaught errors from the start, and a screen that broke shows ScreenError.

// First: what the native app's engine lacks (crypto), before any module uses it.
import '@/lib/polyfills';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, usePathname, useRouter, useSegments, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TvFrame } from '@/ui/TvFrame';
import { TvRemote } from '@/ui/TvRemote';
import { t } from '@/i18n';
import { SessionProvider, useSession } from '@/lib/session';
import { bricks, brickSignIn } from '@/bricks/installed';
import { useOfflineUpkeep } from '@/lib/offline/store';
import { Mark } from '@/ui/Brand';
import { colors, isLight, space } from '@/ui/theme';
import { startUiScale } from '@/lib/uiScale';
import { applySavedTheme, ThemeProvider, useTheme } from '@/lib/theme';
import { startWebUpdates } from '@/lib/webUpdate';
import { setReportRoute } from '@/lib/report';
import { loadSiteBrand } from '@/lib/siteBrand';
import { installGlobalReporting } from '@/lib/report/global';
import { ScreenError } from '@/ui/ScreenError';
import { useServerLink } from '@/lib/serverSocket';
import { ServerMessageCard } from '@/ui/ServerMessageCard';

installGlobalReporting();
// The colour theme last used on this device (and the page's styles in its colours), before the first render.
applySavedTheme();
// The site's new versions, taken by themselves at a quiet moment (web only: lib/webUpdate.ts).
startWebUpdates();
// The interface's size on this device, before the first render (lib/uiScale.ts).
startUiScale();

/** A screen that breaks: ScreenError rather than the app stopping. */
export const ErrorBoundary = ScreenError;

/** Screens reachable signed out: the sign-in screen and the return from an identity provider. */
const PUBLIC = new Set(['login', 'auth']);

/** Each report says on which screen it happened. */
function RouteTracker() {
  const pathname = usePathname();
  useEffect(() => setReportRoute(pathname), [pathname]);
  return null;
}

function Guard() {
  const { status, returnTo } = useSession();
  // The Android app's copies kept up (lib/offline/).
  useOfflineUpkeep(status === 'signedIn');
  const segments = useSegments();
  const router = useRouter();
  const first = segments[0] ?? '';

  useEffect(() => {
    if (status === 'signedOut' && first !== 'login') router.replace('/login');
    else if (status === 'signedIn' && PUBLIC.has(first)) router.replace(returnTo as Href);
  }, [status, first, returnTo, router]);

  // A sign-in with a screen of its own while it runs (SignInSource.Waiting on /login: a TV's code) is never under this spinner
  // (21/11/2026, ViewLok 0.81.0: the code was asked for behind it, out of sight).
  if (status === 'signedIn' || status === 'signedOut' || (status === 'redirecting' && brickSignIn()?.Waiting)) return null;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t('auth.inProgress')}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg,
      alignItems: 'center', justifyContent: 'center', gap: space.xl }}>
      <Mark height={72} />
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

/** The site's brand read from the server (lib/siteBrand.ts): at the start, before the sign-in page, and once signed in
 * (the native app knows its server by then). */
function SiteBrandReader() {
  const { status } = useSession();
  useEffect(() => {
    const controller = new AbortController();
    void loadSiteBrand(fetch, controller.signal);
    return () => controller.abort();
  }, [status === 'signedIn']);
  return null;
}

/** Signed in: the link with the server (its socket, what the app can do: lib/serverSocket.ts) and its messages, over
 * every screen (ui/ServerMessageCard.tsx). */
function ServerLink() {
  const { status, session } = useSession();
  const signedIn = status === 'signedIn';
  useServerLink(signedIn ? session?.accessToken ?? null : null);
  return signedIn ? <ServerMessageCard /> : null;
}

/** The screens' stack on the theme's background; a new theme gives it its colours (lib/theme.tsx). */
function Screens() {
  useTheme();
  return (
    <>
      <StatusBar style={isLight() ? 'dark' : 'light'} />
      {/* On a TV, clear of the edges it crops (ui/TvFrame.tsx). */}
      <TvFrame>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
      </TvFrame>
    </>
  );
}

/** Each brick's Provider around the screens, the first brick's outermost. */
function BrickProviders({ children }: { children: ReactNode }) {
  return bricks.reduceRight<ReactNode>((inner, { name, Provider }) => (Provider ? <Provider key={name}>{inner}</Provider> : inner), children);
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <ThemeProvider>
          {/* The bricks' state shared by every screen (bricks/types.ts, Provider: the audiobook playing…). */}
          <BrickProviders>
            <Screens />
            <Guard />
            <ServerLink />
            <SiteBrandReader />
            <RouteTracker />
            {/* The TV mode's remote and controller (a Steam Deck on the TV): nothing elsewhere. */}
            <TvRemote />
          </BrickProviders>
        </ThemeProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
