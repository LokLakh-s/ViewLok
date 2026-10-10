// « Cette vidéo est convertie pour Firefox » (asked 23/10/2026): Firefox on Windows often cannot decode HEVC (most of the
// library) where Chrome and the desktop app (Chromium) decode it through the graphics card; the server then converts
// the picture while the member watches. 88 % of the pictures converted for ViewLok from 16/10 to 23/10 were for
// Firefox on Windows. A tip, once per device, the first time it happens: the desktop app, or Chrome.

import { persistentStore, type KeyValueStore } from '../storage';

const KEY = 'lokview.tip.browserVideo';

/** Jellyfin's reasons that mean the picture itself is converted for this browser (not its size nor its sound). */
const PICTURE_REASONS = ['VideoCodecNotSupported', 'VideoProfileNotSupported', 'VideoBitDepthNotSupported'];

/** The reasons Jellyfin gives for a conversion, read from its stream's address (TranscodeReasons=…). */
export function transcodeReasons(transcodingUrl: string | null | undefined): string[] {
  if (!transcodingUrl) return [];
  const value = new URL(transcodingUrl, 'http://relative.invalid').searchParams.get('TranscodeReasons') ?? '';
  return value.split(',').map((r) => r.trim()).filter(Boolean);
}

/** Firefox on Windows, its picture converted by the server. */
export function needsBrowserTip(o: { userAgent: string; method: string | null; transcodingUrl: string | null | undefined }): boolean {
  if (o.method !== 'Transcode' || !/\bFirefox\/\d+/.test(o.userAgent) || !/\bWindows\b/.test(o.userAgent)) return false;
  return transcodeReasons(o.transcodingUrl).some((r) => PICTURE_REASONS.includes(r));
}

export function browserTipSeen(store: KeyValueStore = persistentStore): boolean {
  return store.get(KEY) !== null;
}

export function markBrowserTipSeen(store: KeyValueStore = persistentStore): void {
  store.set(KEY, '1');
}
