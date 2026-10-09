// /admin/media?orphans=1|owned : the library's movies and shows with their owners - giving, taking away and deleting
// (ui/admin/sections/Media.tsx; "Appartenance" and the former "Médias" in one screen since 16/10/2026).

import { MediaPage } from '@/ui/admin/sections/Media';

export default function AdminMedia() {
  return <MediaPage />;
}
