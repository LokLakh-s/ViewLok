// /admin/moderation?view=reports|reviews&filter=open|resolved|all (ui/admin/sections/Moderation.tsx).
// Signalements opens on the bad media reported (ui/badMedia/BadMediaAdmin.tsx, 12/11/2026), then the problems reported.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { isReportFilter } from '@/lib/jellycrowd/admin/moderation';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { feedbackFor } from '@/bricks/installed';
import { Heading, SubTabs } from '@/ui/admin/controls';
import { Reports, Reviews } from '@/ui/admin/sections/Moderation';
import { AdminPage } from '@/ui/admin/Shell';
import { BadMediaAdmin } from '@/ui/badMedia/BadMediaAdmin';

const VIEWS = ['reports', 'reviews'] as const;
type View = (typeof VIEWS)[number];

export default function AdminModeration() {
  const params = useLocalSearchParams<{ view?: string; filter?: string }>();
  const router = useRouter();
  const view: View = params.view === 'reviews' ? 'reviews' : 'reports';
  const { access } = useCatalogAccess();
  const badMedia = access.kind === 'visible' && access.badMedia === true;
  return (
    <AdminPage title={t('admin.sections.moderation')}>
      <SubTabs label={t('admin.moderation.viewsLabel')} value={view} tabs={VIEWS.map((v) => ({ value: v, label: t(`admin.moderation.views.${v}`) }))}
        onChange={(v) => router.setParams({ view: v === 'reports' ? undefined : v, filter: undefined })} />
      {view === 'reports' ? (
        <>
          {badMedia ? <BadMediaAdmin /> : null}
          {badMedia ? <Heading>{t('badMedia.admin.problems')}</Heading> : null}
          <Reports Elsewhere={feedbackFor(access)?.Elsewhere} filter={isReportFilter(params.filter) ? params.filter : 'open'} onFilter={(f) => router.setParams({ filter: f === 'open' ? undefined : f })} />
        </>
      ) : <Reviews />}
    </AdminPage>
  );
}
