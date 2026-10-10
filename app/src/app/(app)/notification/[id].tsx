// A notification tapped on the phone (org.loklakh.viewlok://notification/<id>, posted by the app manager as ViewLok: the
// administrator's idea #28, 24/11/2026): the bell's entry read, then where a tap in the bell goes (lib/notificationLink.ts).

import { useEffect } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { jellycrowd } from '@/lib/jellycrowd';
import { jellycrowdApi } from '@/lib/jellycrowd/api';
import { notificationsApi } from '@/lib/jellycrowd/notifications';
import type { RequestRecord } from '@/lib/jellycrowd/types';
import { requestBell, tappedWay } from '@/lib/notificationLink';
import { Loading } from '@/ui/kit';

export default function NotificationLink() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    const ctl = new AbortController();
    void (async () => {
      const [list, requests] = await Promise.all([
        notificationsApi.mine(jellycrowd, ctl.signal).catch(() => null),
        jellycrowdApi.mine(jellycrowd, ctl.signal).catch(() => [] as RequestRecord[]),
      ]);
      if (ctl.signal.aborted) return;
      const n = list?.Items.find((x) => x.Id === id);
      // Read here: read at a relay too (the gateway's relay), no phone shows it any more.
      if (n && !n.Read) notificationsApi.markRead(jellycrowd, n.Id).catch(() => {});
      const way = tappedWay(n, requests);
      if ('page' in way) router.replace(way.page.href);
      else {
        requestBell(way.bell);
        router.replace('/' as Href);
      }
    })();
    return () => ctl.abort();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Loading />;
}
