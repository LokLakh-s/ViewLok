// Whether the navigation offers "Administration": only to a Jellyfin administrator, unless
// JellyCrowd says otherwise (lib/jellycrowd/admin/access.ts). A member's session asks
// JellyCrowd nothing.

import { useEffect, useState } from 'react';
import { showAdminEntry } from '@/lib/jellycrowd/admin/access';
import type { VisibilitySettingDto } from '@/lib/jellycrowd/admin/types';
import { loadVisibility } from '@/lib/jellycrowd/admin/visibility';
import { useSession } from '@/lib/session';

export function useAdminEntry(): boolean {
  const { session } = useSession();
  const isAdmin = session?.user.isAdmin === true;
  const token = session?.accessToken;
  const [visibility, setVisibility] = useState<VisibilitySettingDto | null>(null);
  useEffect(() => {
    setVisibility(null);
    if (!isAdmin) return;
    let live = true;
    loadVisibility().then((v) => { if (live) setVisibility(v); }, () => {});
    return () => { live = false; };
  }, [isAdmin, token]);
  return showAdminEntry(isAdmin, visibility);
}
