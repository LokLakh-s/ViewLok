// The rows at the top of "Découvrir", in order. Each loads on its own; a row that comes
// back empty is left out (Recommendations has nothing without seeds, Popular without
// requests, "À voir" until the member follows something).

import { t } from '@/i18n';
import { jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import type { ContentLocale } from '@/lib/jellycrowd/locale';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { entryAsItem, watchlistApi } from '@/lib/jellycrowd/watchlist';

export interface CatalogRowDef {
  id: string;
  title(): string;
  load(locale: ContentLocale, signal: AbortSignal): Promise<CatalogItem[]>;
  /** What its cards say, when the row knows less than the catalogue (an "À voir" entry does not say if it is in the library). */
  state?(base: CardState): CardState;
}

export const CATALOG_ROWS: CatalogRowDef[] = [
  // The member's "À voir" (JellyCrowd's "Ma liste", Web/catalog.js): requested or not, never "À demander" on a guess.
  {
    id: 'watchlist',
    title: () => t('member.watchlist.title'),
    load: (_l, s) => watchlistApi.list(jellycrowd, s).then((entries) => entries.map(entryAsItem)),
    state: (base) => (base.kind === 'requestable' ? { kind: 'none' } : base),
  },
  { id: 'trending', title: () => t('catalog.discover.trending'), load: (l, s) => jellycrowdApi.trending(jellycrowd, l, s) },
  { id: 'popular', title: () => t('catalog.discover.popular'), load: (l, s) => jellycrowdApi.popular(jellycrowd, l, s) },
  { id: 'forYou', title: () => t('catalog.discover.forYou'), load: (l, s) => forYou(l, s) },
];

/** "Pour toi": ideas from the member's watchlist, requests and, since 15/10/2026, likes (lib/likes.ts): ViewLok's server has them all. */
async function forYou(l: ContentLocale, signal: AbortSignal): Promise<CatalogItem[]> {
  return jellycrowdApi.recommendations(jellycrowd, l, signal);
}
