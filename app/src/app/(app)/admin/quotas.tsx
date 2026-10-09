// /admin/quotas: the Quotas page went into Utilisateurs on 20/10/2026 (its "Stockage" column, the over-quota filter);
// the old address opens it with the most storage first.

import { Redirect, type Href } from 'expo-router';

export default function AdminQuotas() {
  return <Redirect href={'/admin/users?sort=usage' as Href} />;
}
