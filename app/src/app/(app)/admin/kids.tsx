// /admin/kids (ui/admin/sections/Kids.tsx).

import { t } from '@/i18n';
import { Kids } from '@/ui/admin/sections/Kids';
import { AdminPage } from '@/ui/admin/Shell';

export default function AdminKids() {
  return (
    <AdminPage title={t('admin.sections.kids')}>
      <Kids />
    </AdminPage>
  );
}
