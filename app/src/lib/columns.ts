// How many columns fit (asked 02/10/2026: the lists side by side on wide screens): as many as hold `min` each with
// their gaps, `max` at most, one at least. Widths in the page's units (lib/uiScale.ts).

export function columnCount(width: number, min: number, gap: number, max: number): number {
  if (!(width > 0) || !(min > 0)) return 1;
  return Math.max(1, Math.min(max, Math.floor((width + gap) / (min + gap))));
}

/** Each column's width once `count` share `width` with their gaps (floored: never a pixel too many). */
export const columnWidth = (width: number, count: number, gap: number) => Math.floor((width - gap * (count - 1)) / count);
