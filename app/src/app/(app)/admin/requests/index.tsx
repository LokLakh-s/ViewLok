// /admin/requests?status=…&member=… : the requests (ui/admin/sections/Requests.tsx), in rows since 20/10/2026. Who owns what moved to "Médias"
// (16/10/2026): the former view=ownership and view=assign open it.

import { useEffect } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { isStatusFilter } from '@/lib/jellycrowd/admin/requests';
import { RequestsList } from '@/ui/admin/sections/Requests';

export default function AdminRequests() {
  const params = useLocalSearchParams<{ view?: string; status?: string; member?: string }>();
  const router = useRouter();
  const moved = params.view === 'ownership' || params.view === 'assign';
  useEffect(() => { if (moved) router.replace('/admin/media' as Href); }, [moved, router]);
  // No tab in the address: what waits for a decision, else all (RequestsList).
  const filter = { status: isStatusFilter(params.status) ? params.status : null, member: params.member || null };
  return <RequestsList filter={filter} onFilter={(next) => router.setParams({ status: next.status, member: next.member ?? undefined })} />;
}
