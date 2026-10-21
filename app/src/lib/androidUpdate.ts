// The Android app's own update, where no app manager brings it (lib/appsSource.ts): the version published is looked for a
// moment after the start, then when the app comes back to the front, a few hours apart at least. A newer one is offered in
// a banner (ui/nav/DesktopUpdateBanner.tsx), whose click opens its download: Android asks before installing it over this one.
// Not on a TV, which has no browser to download it: there, Réglages says it.

import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { updateFrom } from './apps';
import { appsSource, publishedAndroid } from './appsSource';
import { APP_VERSION, TEST_BUILD } from './config';
import { deviceKind } from './deviceKind';

const FIRST_AFTER_MS = 20_000;
const EVERY_MS = 6 * 3600_000;

type AndroidUpdate = ReturnType<typeof updateFrom>;

const looks = () => Platform.OS === 'android' && !TEST_BUILD && deviceKind() !== 'tv' && !appsSource().manager;

export function useAndroidUpdate(): AndroidUpdate {
  const [update, setUpdate] = useState<AndroidUpdate>(null);
  useEffect(() => {
    if (!looks()) return undefined;
    let over = false;
    let at = 0;
    const look = async () => {
      if (Date.now() - at < EVERY_MS) return;
      at = Date.now();
      const found = updateFrom(await publishedAndroid(), APP_VERSION);
      if (found && !over) setUpdate(found);
    };
    const first = setTimeout(() => void look(), FIRST_AFTER_MS);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void look(); });
    return () => { over = true; clearTimeout(first); sub.remove(); };
  }, []);
  return update;
}
