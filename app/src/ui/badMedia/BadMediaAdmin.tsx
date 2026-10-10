// Modération › Signalements, at its head (12/11/2026, the administrator's choice: an existing tab, where the members'
// problems are dealt with): everyone's bad media reported (lib/badMedia.ts), those still looked for by default, all of
// them on demand; the torrent banned, a deletion still to come, an error; each undone from its card.

import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { t } from '@/i18n';
import { badMediaApi, type BadMediaReport } from '@/lib/badMedia';
import { useAsync } from '@/lib/useAsync';
import { Loading } from '../kit';
import { ChoiceChips, Heading } from '../admin/controls';
import { useNotice } from '../admin/Notice';
import { Empty, LoadError } from '../admin/Shell';
import { space } from '../theme';
import { BadMediaList } from './BadMediaList';

type Filter = 'open' | 'all';

/** Shown while ViewLok's server offers « Mauvais média » (Settings/Visibility: app/(app)/admin/moderation.tsx). */
export function BadMediaAdmin() {
  const load = useAsync((signal) => badMediaApi.admin(signal), []);
  const [reports, setReports] = useState<BadMediaReport[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const notice = useNotice();
  useEffect(() => { if (load.data) setReports(load.data.Reports); }, [load.data]);
  const open = useMemo(() => (reports ?? []).filter((r) => r.Status === 'searching'), [reports]);
  const shown = filter === 'open' ? open : reports ?? [];
  return (
    <View style={{ gap: space.md }}>
      <Heading>{t('badMedia.admin.title')}</Heading>
      {!reports ? (load.error ? <LoadError error={load.error} onRetry={load.reload} /> : <Loading />) : (
        <>
          <ChoiceChips<Filter> label={t('badMedia.admin.filterLabel')} value={filter} onChange={setFilter}
            options={[{ value: 'open', label: `${t('badMedia.admin.filters.open')} (${open.length})` }, { value: 'all', label: `${t('badMedia.admin.filters.all')} (${reports.length})` }]} />
          {shown.length === 0 ? <Empty>{t(filter === 'open' && reports.length ? 'badMedia.admin.emptyOpen' : 'badMedia.admin.empty')}</Empty>
            : <BadMediaList reports={shown} notify={notice.show} onChanged={(r) => setReports((list) => (list ?? []).map((x) => (x.Id === r.Id ? r : x)))} />}
        </>
      )}
      {notice.element}
    </View>
  );
}

