// Moving with the arrows in the TV mode (lib/tvMode.ts): from what is chosen, the nearest element in that direction,
// as Android chooses on a TV (its FocusFinder, which the Android app on a TV already follows): the candidates lie that
// way; those across from it (overlapping it across the move: its "beam") come first; then the nearest, 13 × the
// distance along the move squared plus the distance across it squared. The same rule makes the page move as the
// Android app does. Pure: boxes in, an index out (ui/TvRemote.tsx gives the page's).

export type Direction = 'up' | 'down' | 'left' | 'right';

/** A box on the screen, in pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Whether `to` lies that way from `from` (Android's isCandidate: overlapping boxes count when they reach past it). */
function isCandidate(from: Box, to: Box, dir: Direction): boolean {
  switch (dir) {
    case 'left': return (from.right > to.right || from.left >= to.right) && from.left > to.left;
    case 'right': return (from.left < to.left || from.right <= to.left) && from.right < to.right;
    case 'up': return (from.bottom > to.bottom || from.top >= to.bottom) && from.top > to.top;
    case 'down': return (from.top < to.top || from.bottom <= to.top) && from.bottom < to.bottom;
  }
}

/** Whether `to` overlaps `from` across the move. */
function inBeam(from: Box, to: Box, dir: Direction): boolean {
  return dir === 'left' || dir === 'right'
    ? to.bottom > from.top && to.top < from.bottom
    : to.right > from.left && to.left < from.right;
}

/** Whether `to` lies wholly that way from `from`. */
function wholly(from: Box, to: Box, dir: Direction): boolean {
  switch (dir) {
    case 'left': return from.left >= to.right;
    case 'right': return from.right <= to.left;
    case 'up': return from.top >= to.bottom;
    case 'down': return from.bottom <= to.top;
  }
}

/** The distance along the move to `to`'s near edge (0 when they overlap). */
function along(from: Box, to: Box, dir: Direction): number {
  switch (dir) {
    case 'left': return Math.max(0, from.left - to.right);
    case 'right': return Math.max(0, to.left - from.right);
    case 'up': return Math.max(0, from.top - to.bottom);
    case 'down': return Math.max(0, to.top - from.bottom);
  }
}

/** The distance along the move to `to`'s far edge (at least 1). */
function alongToFarEdge(from: Box, to: Box, dir: Direction): number {
  switch (dir) {
    case 'left': return Math.max(1, from.left - to.left);
    case 'right': return Math.max(1, to.right - from.right);
    case 'up': return Math.max(1, from.top - to.top);
    case 'down': return Math.max(1, to.bottom - from.bottom);
  }
}

/** The distance across the move, between the boxes' middles. */
function across(from: Box, to: Box, dir: Direction): number {
  return dir === 'left' || dir === 'right'
    ? Math.abs((from.top + from.bottom) / 2 - (to.top + to.bottom) / 2)
    : Math.abs((from.left + from.right) / 2 - (to.left + to.right) / 2);
}

const weight = (from: Box, to: Box, dir: Direction) => 13 * along(from, to, dir) ** 2 + across(from, to, dir) ** 2;

/** Whether `a`, in the beam, beats `b`, out of it (Android's beamBeats). */
function beamBeats(from: Box, a: Box, b: Box, dir: Direction): boolean {
  if (inBeam(from, b, dir) || !inBeam(from, a, dir)) return false;
  if (!wholly(from, b, dir)) return true;
  if (dir === 'left' || dir === 'right') return true;
  return along(from, a, dir) < alongToFarEdge(from, b, dir);
}

/** Whether candidate `a` is better than `b` (Android's isBetterCandidate). */
function better(from: Box, a: Box, b: Box, dir: Direction): boolean {
  if (beamBeats(from, a, b, dir)) return true;
  if (beamBeats(from, b, a, dir)) return false;
  return weight(from, a, dir) < weight(from, b, dir);
}

/** The index of the box to move to from `from` that way, or -1 when none lies there. */
export function nextIn(from: Box, boxes: readonly Box[], dir: Direction): number {
  let best = -1;
  boxes.forEach((box, i) => {
    if (!isCandidate(from, box, dir)) return;
    if (best === -1 || better(from, box, boxes[best]!, dir)) best = i;
  });
  return best;
}

/** Where to start when nothing is chosen: the box nearest the top left corner (reading order). */
export function firstIn(boxes: readonly Box[]): number {
  let best = -1;
  boxes.forEach((box, i) => {
    if (best === -1) { best = i; return; }
    const b = boxes[best]!;
    // A row is the same row when the tops are within a few pixels.
    if (box.top < b.top - 8 || (Math.abs(box.top - b.top) <= 8 && box.left < b.left)) best = i;
  });
  return best;
}
