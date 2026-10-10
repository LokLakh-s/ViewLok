// How the picture fills the screen (asked 02/10/2026, as jellyfin-web's "Aspect ratio"): whole, letterboxed
// (Auto), filling the screen and cropping what overflows, or stretched to it. The device's choice, kept in local
// storage as the quality is.

import { persistentStore, type KeyValueStore } from '../storage';

export type PictureFit = 'contain' | 'cover' | 'fill';
export const PICTURE_FITS: readonly PictureFit[] = ['contain', 'cover', 'fill'];

const KEY = 'lokview.pictureFit';

export function readPictureFit(store: KeyValueStore = persistentStore): PictureFit {
  const value = store.get(KEY);
  return (PICTURE_FITS as readonly string[]).includes(value ?? '') ? (value as PictureFit) : 'contain';
}

export function writePictureFit(fit: PictureFit, store: KeyValueStore = persistentStore): void {
  if (fit === 'contain') store.remove(KEY); else store.set(KEY, fit);
}

/**
 * The picture on screen and the black bands around it, for the subtitles to sit in the picture: Auto shows it whole
 * (bands under and above, or on the sides), the other fits fill the screen.
 */
export function pictureBox(fit: PictureFit, video: { width: number; height: number }, screen: { width: number; height: number }) {
  if (fit !== 'contain') return { width: screen.width, height: screen.height, below: 0, aside: 0 };
  const scale = Math.min(screen.width / video.width, screen.height / video.height);
  const width = video.width * scale;
  const height = video.height * scale;
  return { width, height, below: (screen.height - height) / 2, aside: (screen.width - width) / 2 };
}

/** Where the picture is on screen as each fit puts it: whole, or past the screen's edges where it fills it and crops. */
export function pictureRect(fit: PictureFit, video: { width: number; height: number }, screen: { width: number; height: number }) {
  if (fit === 'fill' || !video.width || !video.height) return { x: 0, y: 0, width: screen.width, height: screen.height };
  const scale = (fit === 'contain' ? Math.min : Math.max)(screen.width / video.width, screen.height / video.height);
  const width = video.width * scale;
  const height = video.height * scale;
  return { x: (screen.width - width) / 2, y: (screen.height - height) / 2, width, height };
}

/** "dans 1 h 05 · fin à 22:45": when the video ends if played on from here, in the reader's clock. */
export function endsAt(now: Date, remainingSeconds: number): Date {
  return new Date(now.getTime() + Math.max(0, remainingSeconds) * 1000);
}
