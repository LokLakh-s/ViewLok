// /admin/stats?days=7|30|90|365|0 : the server's statistics (GET /JellyCrowd/Stats/Overview),
// who is watching now (Stats/Sessions), a member's page, the Playback Reporting import.

import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { adminStatsUserHref } from '@/lib/jellycrowd/admin/routes';
import { DEFAULT_PERIOD, parsePeriod, watchHours } from '@/lib/jellycrowd/admin/stats';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Meta, SelectMenu } from '@/ui/admin/controls';
import { useNotice } from '@/ui/admin/Notice';
import {
  ActivityChart, Columns, ImportPlaybackReporting, memberHref, NowPlaying, PeriodChips, RankList, RecentList, sinceLine, StatCards,
} from '@/ui/admin/sections/Stats';
import { AdminPage, LoadError, useMembers } from '@/ui/admin/Shell';
import { Loading } from '@/ui/kit';
import { space } from '@/ui/theme';

export default function AdminStats() {
  const { days } = useLocalSearchParams<{ days?: string }>();
  const router = useRouter();
  const period = parsePeriod(days);
  const overview = useAsync((signal) => adminApi.statsOverview(jellyfin, period, signal), [period]);
  const { members } = useMembers();
  const notice = useNotice();
  const o = overview.data;
  return (
    <AdminPage title={t('admin.sections.stats')}>
      <NowPlaying />
      <PeriodChips value={period} onChange={(p) => router.setParams({ days: p === DEFAULT_PERIOD ? undefined : String(p) })} />
      {!o ? (overview.error ? <LoadError error={overview.error} onRetry={overview.reload} /> : <Loading />) : (
        <View style={{ gap: space.xl }}>
          {sinceLine(o.DataSinceUtc) && <Meta>{sinceLine(o.DataSinceUtc)}</Meta>}
          <StatCards cards={[
            { value: String(o.TotalPlays ?? 0), label: t('admin.stats.plays') },
            { value: t('admin.stats.hours', { h: watchHours(o.TotalMinutes) }), label: t('admin.stats.watchTime') },
            { value: String(o.UniqueUsers ?? 0), label: t('admin.stats.viewers') },
            { value: `${o.LibraryMovies ?? 0} · ${o.LibraryShows ?? 0} · ${o.LibraryEpisodes ?? 0}`, label: t('admin.stats.library') },
          ]} />
          <ActivityChart daily={o.Daily ?? []} />
          <Columns>
            <RankList title={t('admin.stats.topMovies')} rows={o.TopMovies ?? []} />
            <RankList title={t('admin.stats.topShows')} rows={o.TopShows ?? []} />
            <RankList title={t('admin.stats.topUsers')} rows={o.TopUsers ?? []} linkFor={memberHref(period)} />
          </Columns>
          <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
            <Meta>{t('admin.stats.viewUser')}</Meta>
            <SelectMenu label={t('admin.stats.viewUser')} placeholder={t('admin.stats.chooseMember')} value={null} minWidth={240}
              options={members.map((m) => ({ value: m.id, label: m.name }))} onChange={(id) => router.push(adminStatsUserHref(id, period))} />
          </View>
          <RecentList rows={o.Recent ?? []} />
          <ImportPlaybackReporting show={notice.show} onImported={overview.reload} />
        </View>
      )}
      {notice.element}
    </AdminPage>
  );
}
