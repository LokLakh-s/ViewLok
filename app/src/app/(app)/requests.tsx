// « Mes demandes » joined « Mes médias » (22/10/2026, app/(app)/my-media.tsx: its « En cours »). Its address stays for
// the links already out (a notification, an e-mail, a bookmark) and leads there, ?focus=<request id> kept.

import { Redirect, useLocalSearchParams, type Href } from 'expo-router';
import { requestFocusHref } from '@/lib/jellycrowd/routes';

export default function MyRequestsScreen() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  return <Redirect href={requestFocusHref(focus ?? null) as Href} />;
}
