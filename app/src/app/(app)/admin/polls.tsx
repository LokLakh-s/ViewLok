// /admin/polls (ui/admin/sections/Polls.tsx).

import { t } from '@/i18n';
import { Polls } from '@/ui/admin/sections/Polls';
import { AdminPage } from '@/ui/admin/Shell';

export default function AdminPolls() {
  return (
    <AdminPage title={t('admin.sections.polls')}>
      <Polls />
    </AdminPage>
  );
}
