// Choices on a series' page.

import type { BaseItem } from './jellyfin/types';

/**
 * The season to open on: the one asked for, when it is there; else the next episode's, else the first regular one (the specials,
 * season 0, only when there is nothing else).
 */
export function defaultSeason(seasons: BaseItem[], nextUp: BaseItem | null, asked: string | null = null): string | null {
  if (asked && seasons.some((s) => s.Id === asked)) return asked;
  const ofNext = nextUp?.SeasonId ? seasons.find((s) => s.Id === nextUp.SeasonId) : undefined;
  if (ofNext) return ofNext.Id;
  return (seasons.find((s) => (s.IndexNumber ?? 0) >= 1) ?? seasons[0])?.Id ?? null;
}
