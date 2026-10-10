// The kind of device the interface's size is kept for (the member's apps', decided 15/10/2026: the account's size per
// kind): a TV by its platform or browser, a phone by its screen's shorter
// side (under 600 points), a computer otherwise (tablets included). The same rule in every one of the member's apps. The desktop app in
// its TV mode (a Steam Deck on the TV, lib/tvMode.ts) is a TV.

import { Dimensions, Platform } from 'react-native';
import { WEB_TV } from './tvMode';

export type DeviceKind = 'phone' | 'computer' | 'tv';

const TV_BROWSER = /\b(smart-?tv|android ?tv|googletv|bravia|tizen|web0s|webos|crkey|aft\w+)\b/i;

export function deviceKind(): DeviceKind {
  if (Platform.isTV) return 'tv';
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && TV_BROWSER.test(navigator.userAgent)) return 'tv';
  if (WEB_TV) return 'tv';
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) < 600 ? 'phone' : 'computer';
}
