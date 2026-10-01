// "À voir": the titles the member follows (GET Watchlist), newest first, as cards of the
// catalogue (JellyCrowd's "Ma liste" view of its catalogue, Web/catalog.js). Each opens
// its page, where it is taken out of the list.

import { useCallback } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { formatDate } from '@/lib/jellycrowd/format';
import { calendarHref, discoverHref } from '@/lib/jellycrowd/routes';
import { cardState, titleKey } from '@/lib/jellycrowd/status';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { useWatchlist } from '@/lib/jellycrowd/useWatchlist';
import { entryAsItem } from '@/lib/jellycrowd/watchlist';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { CatalogCard } from '@/ui/jellycrowd/CatalogCard';
import { useGridColumns } from '@/ui/jellycrowd/CatalogGrid';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { Body, ErrorBox, Loading } from '@/ui/kit';
import { colors, space } from '@/ui/theme';

function List({ access }: { access: Extract<CatalogAccess, { kind: 'visible' }> }) {
  // The list as it is now (another device may have changed it), then shared with the cards' bookmarks.
  const watchlist = useWatchlist(true, 0);
  const mine = useMyRequests(true);
  const { cardWidth, gap } = useGridColumns();
  // Requested or not; never "À demander" on a guess (the entry does not say if it is in the library now).
  const stateOf = useCallback((item: CatalogItem) => {
    const base = cardState(item, mine.index, access.scope);
    return base.kind === 'requestable' ? { kind: 'none' as const } : base;
  }, [mine.index, access.scope]);

  if (!watchlist.loaded) {
    return watchlist.error ? <ErrorBox message={catalogErrorMessage(watchlist.error)} onRetry={watchlist.reload} /> : <Loading />;
  }
  if (!watchlist.entries.length) {
    return (
      <View style={{ gap: space.md, alignItems: 'flex-start' }}>
        <Body dim>{t('member.watchlist.empty')}</Body>
        <ButtonLink href={discoverHref()} icon="compass-outline" title={t('catalog.requests.toCatalog')} />
      </View>
    );
  }
  return (
    <View role="list" aria-label={t('member.watchlist.list')} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
      {watchlist.entries.map((entry) => {
        const item = entryAsItem(entry);
        return (
          <View role="listitem" key={titleKey(entry.MediaType, entry.TmdbId)} style={{ gap: 2 }}>
            <CatalogCard item={item} width={cardWidth} state={stateOf(item)} />
            {entry.AddedAt ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{t('member.watchlist.addedOn', { date: formatDate(entry.AddedAt) })}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

export default function WatchlistScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('member.watchlist.title')} intro={t('member.watchlist.intro')} access={access} retry={retry}
      links={[{ href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }, { href: calendarHref, title: t('member.nav.calendar'), icon: 'calendar-outline' }]}>
      {access.kind === 'visible' ? <List access={access} /> : null}
    </MemberPage>
  );
}
