// "À voir" on a title's page: add it to the member's list, or take it out
// (Web/catalog.js, watchlistStar). A round button of the action row, gold when on.

import { t } from '@/i18n';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import type { useWatchlist } from '@/lib/jellycrowd/useWatchlist';
import { colors } from '../../theme';
import { ActionIcon } from '../../title/Actions';

export function WatchlistToggle({ item, watchlist }: { item: CatalogItem; watchlist: ReturnType<typeof useWatchlist> }) {
  const on = watchlist.has(item);
  return (
    <ActionIcon icon={on ? 'bookmark' : 'bookmark-outline'} label={t(on ? 'member.watchlist.added' : 'member.watchlist.add')}
      accessibilityLabel={t(on ? 'member.watchlist.removeLabel' : 'member.watchlist.addLabel')} pressed={on} tint={on ? colors.gold : null}
      busy={watchlist.isBusy(item)} disabled={!watchlist.loaded} onPress={() => void watchlist.toggle(item)} />
  );
}
