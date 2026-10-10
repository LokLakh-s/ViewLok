// "Mon activité": JellyCrowd's personal dashboard (Web/dashboard.js), an overview and a
// history. Overview (GET Stats/Me): a period, the storage, watch time and plays, the rank,
// the activity day by day, the most watched films and series, by library, the recent
// plays, the requests. History (GET History/Mine): searched and filtered by day, one entry
// or all of it erased, hidden or shown (the server keeps recording for its statistics).
// Each title with its poster, an episode with its series' (lib/historyPictures.ts, asked 15/10/2026).

import { useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { num, t, type Key } from '@/i18n';
import { itemHref } from '@/lib/routes';
import { jellycrowd } from '@/lib/jellycrowd';
import {
  activityApi, dailyBars, DEFAULT_STATS_PERIOD, filterHistory, historyEntryLabel, hours, STATS_PERIODS, type HistoryFilters, type PlaybackHistoryEntryDto,
  type StatsItemDto, type StatsRecentDto, type UserDashboardDto,
} from '@/lib/jellycrowd/activity';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { formatDate } from '@/lib/jellycrowd/format';
import { myMediaHref } from '@/lib/jellycrowd/routes';
import type { QuotaInfo } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { historyPicture, libraryByName, libraryNamesQuery, needsNames, seriesOfLabel, type PictureSubject } from '@/lib/historyPictures';
import { api, jellyfin } from '@/lib/jellyfin';
import { useAsync } from '@/lib/useAsync';
import { Chips } from '@/ui/jellycrowd/Controls';
import { Confirm } from '@/ui/jellycrowd/member/Confirm';
import { DateField, Message, TextButton, TextField, type Tone } from '@/ui/jellycrowd/member/Fields';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { QuotaMeter } from '@/ui/jellycrowd/Quota';
import { ItemImage } from '@/ui/ItemImage';
import { Body, ErrorBox, Loading, SectionTitle, type PressState } from '@/ui/kit';
import { LinkBox } from '@/ui/LinkBox';
import { useWide } from '@/ui/layout';
import { colors, font, radius, space } from '@/ui/theme';

type Tab = 'overview' | 'history';

/** A line's poster. */
const THUMB = { width: 36, height: 54 };

/** The library's titles by name, asked only when some line has no id (JellyCrowd's answers); null meanwhile or failing. */
function useLibraryNames(subjects: readonly PictureSubject[]) {
  const needed = subjects.some(needsNames);
  const names = useAsync((signal) => (needed ? api.items(jellyfin, libraryNamesQuery(), signal).then((r) => libraryByName(r.Items)) : Promise.resolve(null)), [needed]);
  return names.data ?? null;
}

function Thumb({ subject, byName }: { subject: PictureSubject; byName: ReturnType<typeof useLibraryNames> }) {
  return <ItemImage image={historyPicture(subject, byName)} width={THUMB.width} height={THUMB.height} />;
}

function StatCard({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ minWidth: 120, flexGrow: 1, flexBasis: 120, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 2 }}>
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: colors.textDim, fontSize: font.small }}>{label}</Text>
    </View>
  );
}

function Cards({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>{children}</View>;
}

/** The day by day bars, minutes or plays (dashboard.js, dashChart). */
function Chart({ daily }: { daily: UserDashboardDto['Daily'] }) {
  const [metric, setMetric] = useState<'minutes' | 'plays'>('minutes');
  const bars = dailyBars(daily, metric);
  const total = metric === 'plays' ? daily.reduce((n, d) => n + d.Plays, 0) : hours(daily.reduce((n, d) => n + d.Minutes, 0));
  return (
    <View style={{ gap: space.md }}>
      <SectionTitle>{t('member.activity.chart')}</SectionTitle>
      <Chips<'minutes' | 'plays'> label={t('member.activity.metric')} value={metric} onChange={setMetric}
        options={[{ value: 'minutes', label: t('member.activity.watchTime') }, { value: 'plays', label: t('member.activity.plays') }]} />
      <View role="img" aria-label={`${t('member.activity.chart')} : ${metric === 'plays' ? t('member.activity.playsUnit', { count: total }) : t('member.activity.hours', { h: total })}`}
        style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 120, padding: space.sm, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
        {daily.map((d, i) => (
          <View key={d.Date} aria-hidden style={{ flex: 1, height: `${Math.max(bars[i]! * 100, (metric === 'plays' ? d.Plays : d.Minutes) > 0 ? 2 : 0)}%`,
            backgroundColor: colors.accent, borderTopLeftRadius: 2, borderTopRightRadius: 2 } as object}
            {...({ title: t('member.activity.day', { date: formatDate(d.Date), hours: hours(d.Minutes), plays: t('member.activity.playsUnit', { count: d.Plays }) }) } as object)} />
        ))}
      </View>
    </View>
  );
}

/** A top list's line, as its picture goes: a movie, or a series (its id, else its name). */
const rankSubject = (r: StatsItemDto, kind: 'Movie' | 'Series'): PictureSubject => ({ itemId: r.ItemId || null, type: kind, name: r.Name });

function RankTable({ title, rows, link = false, kind, byName = null }: {
  title: string;
  rows: StatsItemDto[];
  link?: boolean;
  /** Films or series: each with its poster. */
  kind?: 'Movie' | 'Series';
  byName?: ReturnType<typeof useLibraryNames>;
}) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 320, gap: space.sm }}>
      <SectionTitle>{title}</SectionTitle>
      {rows.length ? (
        <View role="list" aria-label={title}>
          {rows.map((r, i) => {
            const name = r.Name || t('member.activity.otherLibrary');
            return (
              <View key={`${r.ItemId}:${i}`} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ color: colors.textDim, fontSize: font.small, width: 28 }}>#{i + 1}</Text>
                {kind ? <Thumb subject={rankSubject(r, kind)} byName={byName} /> : null}
                <View style={{ flex: 1 }}>
                  {link && r.ItemId ? (
                    <LinkBox href={itemHref(r.ItemId)}>
                      {({ hovered }) => <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, textDecorationLine: hovered ? 'underline' : 'none' }}>{name}</Text>}
                    </LinkBox>
                  ) : <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body }}>{name}</Text>}
                </View>
                <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.activity.playsUnit', { count: r.Plays })}</Text>
                <Text style={{ color: colors.textDim, fontSize: font.small, minWidth: 48, textAlign: 'right' }}>{t('member.activity.hours', { h: hours(r.Minutes) })}</Text>
              </View>
            );
          })}
        </View>
      ) : <Body dim>{t('member.activity.empty')}</Body>}
    </View>
  );
}

/** A recent play, as its picture goes (JellyCrowd says only "Dune" or "The Office · S2E5"). */
const recentSubject = (r: StatsRecentDto): PictureSubject => ({
  itemId: r.ItemId, seriesId: r.SeriesId, type: r.Type, name: r.Label, seriesName: seriesOfLabel(r.Label),
});

/** A history line, as its picture goes. */
const historySubject = (e: PlaybackHistoryEntryDto): PictureSubject => ({
  itemId: e.ItemId, seriesId: e.SeriesId, type: e.ItemType, name: e.Title, seriesName: e.SeriesName,
});

function Overview() {
  const wide = useWide();
  const [period, setPeriod] = useState<number>(DEFAULT_STATS_PERIOD);
  const stats = useAsync((signal) => activityApi.stats(jellycrowd, period, signal), [period]);
  const d = stats.data;
  const subjects = useMemo<PictureSubject[]>(() => (d ? [
    ...(d.TopMovies ?? []).map((r) => rankSubject(r, 'Movie')),
    ...(d.TopShows ?? []).map((r) => rankSubject(r, 'Series')),
    ...(d.Recent ?? []).map(recentSubject),
  ] : []), [d]);
  const byName = useLibraryNames(subjects);
  const quota: QuotaInfo | null = d ? {
    UsedBytes: d.QuotaUsedBytes, ReservedBytes: 0, QuotaBytes: d.QuotaTotalBytes, Unlimited: d.QuotaUnlimited || !d.QuotaTotalBytes,
  } : null;
  return (
    <View style={{ gap: space.xl }}>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg, alignItems: wide ? 'flex-start' : 'stretch' }}>
        <View style={{ flex: 1, gap: space.sm }}>
          <Chips<number> label={t('member.activity.periodChoice')} value={period} onChange={setPeriod}
            options={STATS_PERIODS.map((p) => ({ value: p, label: t(`member.activity.periods.${p}` as Key) }))} />
          {d?.DataSinceUtc ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.activity.since', { date: formatDate(d.DataSinceUtc) })}</Text> : null}
        </View>
        {quota ? (
          <View style={{ minWidth: wide ? 320 : undefined, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: space.xs }}>
            <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('member.activity.storage')}</Text>
            <QuotaMeter quota={quota} />
          </View>
        ) : null}
      </View>
      {!d ? (stats.error ? <ErrorBox message={catalogErrorMessage(stats.error)} onRetry={stats.reload} /> : <Loading />) : (
        <>
          <View style={{ gap: space.md }}>
            <SectionTitle>{t('member.activity.viewing')}</SectionTitle>
            <Cards>
              <StatCard value={t('member.activity.hours', { h: hours(d.TotalMinutes) })} label={t('member.activity.watchTime')} />
              <StatCard value={num(d.TotalPlays || 0)} label={t('member.activity.plays')} />
            </Cards>
            {d.RankByMinutes > 0 && d.RankedUsers > 1 ? (
              <Text style={{ color: colors.text, fontSize: font.body }}>
                {d.RankByMinutes === 1 ? t('member.activity.rankFirst', { total: d.RankedUsers }) : t('member.activity.rank', { rank: d.RankByMinutes, total: d.RankedUsers })}
              </Text>
            ) : null}
          </View>
          {d.Daily?.length ? <Chart daily={d.Daily} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl }}>
            <RankTable title={t('member.activity.topMovies')} rows={d.TopMovies ?? []} link kind="Movie" byName={byName} />
            <RankTable title={t('member.activity.topShows')} rows={d.TopShows ?? []} link kind="Series" byName={byName} />
          </View>
          {d.ByLibrary?.length ? <RankTable title={t('member.activity.byLibrary')} rows={d.ByLibrary} /> : null}
          <View style={{ gap: space.sm }}>
            <SectionTitle>{t('member.activity.recent')}</SectionTitle>
            {d.Recent?.length ? (
              <View role="list" aria-label={t('member.activity.recent')}>
                {d.Recent.map((r, i) => (
                  <View key={`${r.PlayedAtUtc}:${i}`} role="listitem" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <Thumb subject={recentSubject(r)} byName={byName} />
                    <Text style={{ flex: 1, color: colors.text, fontSize: font.body }}>{r.Label}</Text>
                    <Text style={{ color: colors.textDim, fontSize: font.small }}>{new Date(r.PlayedAtUtc).toLocaleString()}</Text>
                  </View>
                ))}
              </View>
            ) : <Body dim>{t('member.activity.empty')}</Body>}
          </View>
          <View style={{ gap: space.md }}>
            <SectionTitle>{t('member.activity.requests')}</SectionTitle>
            <Cards>
              <StatCard value={num(d.RequestsTotal || 0)} label={t('member.activity.requestsTotal')} />
              <StatCard value={num(d.RequestsPending || 0)} label={t('member.activity.requestsPending')} />
              <StatCard value={num(d.RequestsApproved || 0)} label={t('member.activity.requestsProgress')} />
              <StatCard value={num(d.RequestsAvailable || 0)} label={t('member.activity.requestsAvailable')} />
              <StatCard value={num(d.RequestsDenied || 0)} label={t('member.activity.requestsDenied')} />
            </Cards>
          </View>
        </>
      )}
    </View>
  );
}

function History() {
  const history = useAsync((signal) => activityApi.history(jellycrowd, signal), []);
  const [filters, setFilters] = useState<HistoryFilters>({ query: '', from: '', to: '' });
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const entries = useMemo(() => (history.data?.Entries ?? []).filter((e) => !removed.has(e.Id)), [history.data, removed]);
  const byName = useLibraryNames(useMemo(() => entries.map(historySubject), [entries]));
  const shown = useMemo(() => filterHistory(entries, filters), [entries, filters]);

  const act = async (fn: () => Promise<unknown>, done?: (r: unknown) => string | null) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      const text = done?.(r);
      if (text) setMessage({ text, tone: 'ok' });
      setRemoved(new Set());
      history.reload();
    } catch {
      setMessage({ text: t('member.common.failed'), tone: 'error' });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await activityApi.deleteOne(jellycrowd, id);
      setRemoved((s) => new Set(s).add(id));
    } catch {
      setMessage({ text: t('member.common.failed'), tone: 'error' });
    }
  };

  if (!history.data) return history.error ? <ErrorBox message={catalogErrorMessage(history.error)} onRetry={history.reload} /> : <Loading />;
  const hidden = history.data.Hidden;
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 200 }}><SectionTitle>{t('member.activity.history.title')}</SectionTitle></View>
        <TextButton icon={hidden ? 'eye-outline' : 'eye-off-outline'} title={t(hidden ? 'member.activity.history.show' : 'member.activity.history.hide')} disabled={busy}
          onPress={() => void act(() => activityApi.setHidden(jellycrowd, !hidden))} />
        {!hidden && entries.length > 0 && (
          <TextButton icon="trash-outline" danger title={t('member.activity.history.clear')} disabled={busy} onPress={() => setConfirming(true)} />
        )}
      </View>
      <Message text={message?.text ?? null} tone={message?.tone} />
      {hidden ? <Body dim>{t('member.activity.history.hidden')}</Body> : !entries.length ? <Body dim>{t('member.activity.history.empty')}</Body> : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end' }}>
            <View style={{ flexGrow: 1, flexBasis: 240 }}>
              <TextField label={t('member.activity.history.search')} value={filters.query} onChange={(query) => setFilters((f) => ({ ...f, query }))} />
            </View>
            <DateField label={t('member.activity.history.from')} value={filters.from} onChange={(from) => setFilters((f) => ({ ...f, from }))} />
            <DateField label={t('member.activity.history.to')} value={filters.to} onChange={(to) => setFilters((f) => ({ ...f, to }))} />
          </View>
          {shown.length ? (
            <View role="list" aria-label={t('member.activity.history.list')}>
              {shown.map((e) => {
                const label = historyEntryLabel(e);
                const when = new Date(e.PlayedAtUtc);
                const meta = [Number.isNaN(when.getTime()) ? null : `${formatDate(e.PlayedAtUtc)} ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, e.LibraryName || null]
                  .filter(Boolean).join(' · ');
                return (
                  <View key={e.Id} role="listitem" aria-label={label} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <Thumb subject={historySubject(e)} byName={byName} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: colors.text, fontSize: font.body }}>{label}</Text>
                      {meta ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{meta}</Text> : null}
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('member.activity.history.removeOne', { title: label })} onPress={() => void remove(e.Id)}
                      style={({ hovered }: PressState) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
                      <Ionicons name="close" size={18} color={colors.textDim} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : <Body dim>{t('member.activity.history.noMatch')}</Body>}
        </>
      )}
      {confirming && (
        <Confirm title={t('member.activity.history.clearTitle')} text={t('member.activity.history.clearConfirm')} confirm={t('member.activity.history.clear')} busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void act(() => activityApi.clear(jellycrowd), (n) => t('member.activity.history.cleared', { count: Number(n) || 0 }))} />
      )}
    </View>
  );
}

export default function ActivityScreen() {
  const { access, retry } = useCatalogAccess();
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <MemberPage title={t('member.activity.title')} access={access} retry={retry}
      links={[{ href: myMediaHref, title: t('member.nav.myMedia'), icon: 'library-outline' }]}>
      {access.kind === 'visible' ? (
        <View style={{ gap: space.xl }}>
          <Chips<Tab> label={t('member.activity.tabChoice')} value={tab} onChange={setTab}
            options={[{ value: 'overview', label: t('member.activity.tabs.overview') }, { value: 'history', label: t('member.activity.tabs.history') }]} />
          {tab === 'overview' ? <Overview /> : <History />}
        </View>
      ) : null}
    </MemberPage>
  );
}
