// The Android app on a TV: its sign-in is a code to approve on a phone (app/login.tsx), its navigation the sidebar, on the
// left, where the remote reaches it (ui/nav/AppFrame.tsx). The desktop app's TV mode (lib/tvMode.ts, a Steam Deck on
// the TV) has the same layout and sign-in; Android's own focus (ON_TV) stays the Android app's.

import { deviceKind } from '../deviceKind';
import { isNative } from '../platform';
import { WEB_TV } from '../tvMode';

export const ON_TV = isNative && deviceKind() === 'tv';
/** The TV's layout: the Android app on a TV, the desktop app in its TV mode. */
export const TV_LAYOUT = ON_TV || WEB_TV;
