// The platform and system a report comes from, in the native app: Android's version and the phone ("Android 11 ·
// OnePlus ONEPLUS A6013").

import { Platform } from 'react-native';

export function system(): { platform: string; os: string } {
  const c = Platform.constants as { Release?: string; Brand?: string; Model?: string };
  const phone = [c.Brand, c.Model].filter(Boolean).join(' ');
  const os = Platform.OS === 'android' ? `Android ${c.Release ?? Platform.Version}` : `${Platform.OS} ${Platform.Version}`;
  return { platform: Platform.OS, os: phone ? `${os} · ${phone}` : os };
}
