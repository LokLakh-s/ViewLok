// /admin/stats/[userId]?days= : one member's statistics (GET /JellyCrowd/Stats/User/{userId}),
// what JellyCrowd's admin page shows for them: watch time, plays, requests, top titles,
// recent plays.

import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { DEFAULT_PERIOD, parsePeriod, watchHours } from '@/lib/jellycrowd/admin/stats';
import { jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Meta } from '@/ui/admin/controls';
import { Columns, PeriodChips, RankList, RecentList, sinceLine, StatCards } from '@/ui/admin/sections/Stats';
import { AdminPage, LoadError, useMembers } from '@/ui/admin/Shell';
import { Loading } from '@/ui/kit';
import { LinkBox } from '@/ui/LinkBox';
import { colors, font, space } from '@/ui/theme';

export default function AdminMemberStats() {
  const { userId, days } = useLocalSearchParams<{ userId: string; days?: string }>();
  const router = useRouter();
  const period = parsePeriod(days);
  const dashboard = useAsync((signal) => adminApi.statsUser(jellyfin, userId, period, signal), [userId, period]);
  const { nameOf, loaded } = useMembers();
  const name = loaded ? nameOf(userId) : '…';
  const d = dashboard.data;
  const back = (period === DEFAULT_PERIOD ? '/admin/stats' : `/admin/stats?days=${period}`) as Href;
  return (
    <AdminPage title={t('admin.stats.memberTitle', { name })}>
      <View style={{ alignItems: 'flex-start' }}>
        <LinkBox href={back} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingVertical: space.xs }}>
          <Ionicons name="arrow-back" size={16} color={colors.accent} />
          <Text style={{ color: colors.accent, fontSize: font.body }}>{t('admin.stats.back')}</Text>
        </LinkBox>
      </View>
      <PeriodChips value={period} onChange={(p) => router.setParams({ days: p === DEFAULT_PERIOD ? undefined : String(p) })} />
      {!d ? (dashboard.error ? <LoadError error={dashboard.error} onRetry={dashboard.reload} /> : <Loading />) : (
        <View style={{ gap: space.xl }}>
          {sinceLine(d.DataSinceUtc) && <Meta>{sinceLine(d.DataSinceUtc)}</Meta>}
          <StatCards cards={[
            { value: t('admin.stats.hours', { h: watchHours(d.TotalMinutes) }), label: t('admin.stats.watchTime') },
            { value: String(d.TotalPlays ?? 0), label: t('admin.stats.plays') },
            { value: String(d.RequestsTotal ?? 0), label: t('admin.stats.requestsTotal') },
            { value: String(d.RequestsAvailable ?? 0), label: t('admin.stats.requestsAvailable') },
          ]} />
          <Columns>
            <RankList title={t('admin.stats.topMovies')} rows={d.TopMovies ?? []} />
            <RankList title={t('admin.stats.topShows')} rows={d.TopShows ?? []} />
          </Columns>
          <RecentList rows={d.Recent ?? []} />
        </View>
      )}
    </AdminPage>
  );
}
