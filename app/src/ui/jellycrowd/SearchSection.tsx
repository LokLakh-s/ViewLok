// The catalogue's part of Recherche, under the server's own results: the same words
// searched in JellyCrowd's catalogue, titles not in the library yet only (those in it are
// already above). Nothing when the catalogue is hidden from this member or has nothing;
// a short note when it does not answer.

import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import { cardKey, cardState } from '@/lib/jellycrowd/status';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { useAsync } from '@/lib/useAsync';
import { Body } from '../kit';
import { useCardSizes, useGutter } from '../layout';
import { Row } from '../Row';
import { colors, space } from '../theme';
import { CatalogCard } from './CatalogCard';

function Unavailable() {
  const gutter = useGutter();
  return (
    <View role="status" style={{ paddingHorizontal: gutter, flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
      <Ionicons name="cloud-offline-outline" size={18} color={colors.textDim} />
      <Body dim>{t('catalog.search.unavailable')}</Body>
    </View>
  );
}

function Results({ term, access }: { term: string; access: Extract<CatalogAccess, { kind: 'visible' }> }) {
  const { poster } = useCardSizes();
  const mine = useMyRequests(true);
  const found = useAsync((signal) => jellycrowdApi.search(jellycrowd, term, 1, catalogLocale(), signal), [term]);
  if (found.error) return <Unavailable />;
  if (!found.data || found.loading) return null;
  const items = found.data.filter((i) => !i.Available);
  if (!items.length) return null;
  return (
    <Row title={t('catalog.search.section')}>
      {items.map((item) => (
        <CatalogCard key={cardKey(item)} item={item} width={poster} state={cardState(item, mine.index, access.scope)} />
      ))}
    </Row>
  );
}

export function CatalogSearchSection({ term }: { term: string }) {
  const { access } = useCatalogAccess();
  if (access.kind === 'unavailable') return <Unavailable />;
  if (access.kind !== 'visible') return null;
  return <Results term={term} access={access} />;
}
