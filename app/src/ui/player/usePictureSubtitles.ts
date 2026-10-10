// The PGS subtitles on screen (lib/playback/pgs.ts), for both players: the set showing at the video's position (asked
// ten times a second: a set lasts a second or more), its pictures decoded once, and where they go over the picture.
// While the controls show, a picture they would cover moves up above them, as the text lines do.

import { useEffect, useMemo, useState } from 'react';
import { pictureRect, type PictureFit } from '@/lib/playback/display';
import { pgsDisplayAt, pgsImages, placePgs, type PgsDisplay, type PgsTrack, type Rect } from '@/lib/playback/pgs';

const TICK_MS = 100;

export interface PictureSubtitle {
  uri: string;
  rect: Rect;
}

export function usePictureSubtitles(o: {
  track: PgsTrack | null;
  /** The video's position now, in seconds (read on each tick). */
  position: () => number;
  /** The subtitles' shift (later when positive). */
  offset: number;
  fit: PictureFit;
  /** The video's size in pixels, when known. */
  video: { width: number; height: number } | null;
  screen: { width: number; height: number };
  /** The lowest a picture may reach (the top of the controls while they show). */
  floor: number;
}): PictureSubtitle[] {
  const { track, position, offset } = o;
  const [display, setDisplay] = useState<PgsDisplay | null>(null);
  useEffect(() => {
    if (!track) {
      setDisplay(null);
      return undefined;
    }
    const tick = () => setDisplay(pgsDisplayAt(track, position() - offset));
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, [track, position, offset]);

  const { fit, video, screen, floor } = o;
  const width = video?.width || track?.width || 0;
  const height = video?.height || track?.height || 0;
  return useMemo(() => {
    if (!display || !track) return [];
    const images = pgsImages(display);
    const area = { width: screen.width, height: screen.height };
    const rects = placePgs(images, track, pictureRect(fit, { width, height }, area), area);
    return images.map((image, i) => {
      const rect = rects[i]!;
      return { uri: image.uri, rect: { ...rect, y: Math.max(0, Math.min(rect.y, floor - rect.height)) } };
    });
  }, [display, track, fit, width, height, screen.width, screen.height, floor]);
}
