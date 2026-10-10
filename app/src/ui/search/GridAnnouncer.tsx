// What a screen reader hears when a grid grows by itself (the next page, asked as the end
// of the page comes near): how many titles came, and how many there are now. JellyCrowd puts
// its catalogue's feed in an aria-live region (Web/catalog.html; A-135); one short sentence
// per page says the same without reading every new card. Silent for the first page and when
// the grid starts over.

import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { t } from '@/i18n';
import { gridAnnouncement } from '@/lib/jellycrowd/catalogExtras';

const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as object;

export function GridAnnouncer({ count, loading }: { count: number; loading: boolean }) {
  const [said, setSaid] = useState('');
  const before = useRef(0);
  useEffect(() => {
    // Started over (other filters, another sort): the next first page is no news.
    if (count < before.current) {
      before.current = count;
      setSaid('');
      return;
    }
    if (loading) return;
    const news = gridAnnouncement(before.current, count);
    before.current = count;
    setSaid(news ? t('explore.grid.more', { count: news.added, total: news.total }) : '');
  }, [count, loading]);
  return (
    <View aria-live="polite" style={srOnly}>
      <Text>{said}</Text>
    </View>
  );
}
