// "Statistiques": the overview (plays, watch time, viewers, library, top titles and
// members, recent activity, plays per day), one member's page, who is watching now, and
// the one-time import of Playback Reporting's history. As JellyCrowd's admin page
// (Web/admin.js renderStats).

import { useEffect, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { Href } from 'expo-router';
import { t } from '@/i18n';
import { adminApi } from '@/lib/jellycrowd/admin/api';
import { formatDay, formatDayTime } from '@/lib/jellycrowd/admin/dates';
import { adminStatsUserHref } from '@/lib/jellycrowd/admin/routes';
import { chartBars, STATS_PERIODS, watchHours, type StatsPeriod } from '@/lib/jellycrowd/admin/stats';
import type { StatsDayDto, StatsItemDto, StatsRecentDto, StatsSessionDto, StatsUserDto } from '@/lib/jellycrowd/admin/types';
import { jellyfin } from '@/lib/jellyfin';
import { LinkBox } from '../../LinkBox';
import { useWide } from '../../layout';
import { colors, font, radius, space } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { Card, ChoiceChips, Heading, Meta, SmallButton } from '../controls';
import type { NoticeTone } from '../Notice';
import { useActions } from '../useActions';

const PERIOD_KEYS: Record<StatsPeriod, 'd7' | 'd30' | 'd90' | 'd365' | 'all'> = { 7: 'd7', 30: 'd30', 90: 'd90', 365: 'd365', 0: 'all' };

export function PeriodChips({ value, onChange }: { value: StatsPeriod; onChange(p: StatsPeriod): void }) {
  return (
    <ChoiceChips label={t('admin.stats.periodLabel')} value={value} onChange={onChange}
      options={STATS_PERIODS.map((p) => ({ value: p, label: t(`admin.stats.periods.${PERIOD_KEYS[p]}`) }))} />
  );
}

export function StatCards({ cards }: { cards: { value: string; label: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
      {cards.map((c) => (
        <View key={c.label} role="group" aria-label={`${c.label} : ${c.value}`}
          style={{ flexGrow: 1, flexBasis: 150, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.xs }}>
          <Text style={{ color: colors.text, fontSize: font.hero - 4, fontWeight: '800' }}>{c.value}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{c.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Blocks side by side on a wide screen, one under the other on a phone. */
export function Columns({ children }: { children: ReactNode[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl }}>
      {children.map((child, i) => <View key={i} style={{ flexGrow: 1, flexBasis: 300 }}>{child}</View>)}
    </View>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View role="region" aria-label={title} style={{ gap: space.sm }}>
      <Heading level={3}>{title}</Heading>
      {children}
    </View>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      {children}
    </View>
  );
}

/** A ranked list: rank, name, plays, hours; members' rows open their page. */
export function RankList({ title, rows, linkFor }: { title: string; rows: (StatsItemDto | StatsUserDto)[]; linkFor?(row: StatsUserDto): Href }) {
  return (
    <Block title={title}>
      {rows.length === 0 ? <Meta>{t('admin.stats.empty')}</Meta> : (
        <View role="list">
          {rows.map((r, i) => {
            const line = (
              <>
                <Text style={{ width: 32, color: colors.textDim, fontSize: font.small }}>#{i + 1}</Text>
                <Text numberOfLines={1} style={{ flex: 1, color: linkFor ? colors.accent : colors.text, fontSize: font.body }}>{r.Name || '-'}</Text>
                <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('admin.stats.playsUnit', { count: r.Plays })} · {t('admin.stats.hours', { h: watchHours(r.Minutes) })}</Text>
              </>
            );
            const key = 'UserId' in r ? r.UserId : `${r.ItemId}-${i}`;
            return (
              <View key={key} role="listitem">
                {linkFor && 'UserId' in r
                  ? <LinkBox href={linkFor(r)} label={t('admin.stats.openMember', { name: r.Name })}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}
                    hoverStyle={{ backgroundColor: colors.surface }}>{line}</LinkBox>
                  : <Row>{line}</Row>}
              </View>
            );
          })}
        </View>
      )}
    </Block>
  );
}

export function RecentList({ rows }: { rows: StatsRecentDto[] }) {
  const wide = useWide();
  return (
    <Block title={t('admin.stats.recent')}>
      {rows.length === 0 ? <Meta>{t('admin.stats.empty')}</Meta> : (
        <View role="list">
          {rows.map((r, i) => (
            <View key={`${r.PlayedAtUtc}-${i}`} role="listitem"
              style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? space.md : 2, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={{ width: wide ? 160 : undefined, color: colors.text, fontSize: font.body, fontWeight: '600' }}>{r.UserName || '-'}</Text>
              <Text style={{ flex: wide ? 1 : undefined, color: colors.text, fontSize: font.body }}>{r.Label || '-'}</Text>
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{formatDayTime(r.PlayedAtUtc)}</Text>
            </View>
          ))}
        </View>
      )}
    </Block>
  );
}

/** Plays per day, as bars (the whole chart is described for screen readers). */
export function ActivityChart({ daily }: { daily: StatsDayDto[] }) {
  const bars = chartBars(daily);
  const total = bars.reduce((n, b) => n + b.plays, 0);
  return (
    <Block title={t('admin.stats.activity')}>
      {bars.length === 0 ? <Meta>{t('admin.stats.empty')}</Meta> : (
        <View role="img" aria-label={t('admin.stats.chartLabel', { from: bars[0]!.date, to: bars[bars.length - 1]!.date, total })}
          style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: bars.length > 60 ? 0 : 2, paddingTop: space.sm,
            borderBottomWidth: 1, borderBottomColor: colors.border }}>
          {bars.map((b) => (
            <View key={b.date} style={{ flex: 1, height: `${b.height}%`, backgroundColor: colors.accent, borderTopLeftRadius: 2, borderTopRightRadius: 2, opacity: 0.85 }} />
          ))}
        </View>
      )}
    </Block>
  );
}

const SESSIONS_EVERY_MS = 10_000;

/** Who is watching now, asked again every 10 s while shown (as JellyCrowd's page). Best effort. */
export function NowPlaying() {
  const [sessions, setSessions] = useState<StatsSessionDto[] | null>(null);
  useEffect(() => {
    let live = true;
    const poll = () => adminApi.statsSessions(jellyfin).then((s) => { if (live) setSessions(s); }, () => {});
    void poll();
    const timer = setInterval(poll, SESSIONS_EVERY_MS);
    return () => { live = false; clearInterval(timer); };
  }, []);
  return (
    <Card label={t('admin.stats.nowPlaying')}>
      <Heading level={3}>{t('admin.stats.nowPlaying')}</Heading>
      {!sessions?.length ? <Meta>{t('admin.stats.nobody')}</Meta> : (
        <View role="list">
          {sessions.map((s, i) => (
            <View key={`${s.UserName}-${i}`} role="listitem" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 2, paddingVertical: space.xs }}>
              <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{s.UserName || '-'}</Text>
              <Text style={{ flexShrink: 1, color: colors.text, fontSize: font.body }}>{s.Label || '-'}</Text>
              <Meta>{`${s.PositionPercent} %${s.Paused ? ` · ${t('admin.stats.paused')}` : ''}${s.Client ? ` · ${s.Client}` : ''}`}</Meta>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

/** The one-time import of the Playback Reporting plugin's history (asks first). */
export function ImportPlaybackReporting({ show, onImported }: { show(text: string, tone?: NoticeTone): void; onImported(): void }) {
  const confirm = useConfirm();
  const actions = useActions(show);
  const run = async () => {
    const ok = await confirm.ask({ title: t('admin.stats.import.button'), message: t('admin.stats.import.confirm'), confirmLabel: t('admin.stats.import.button') });
    if (!ok) return;
    await actions.run('import', () => adminApi.importPlaybackReporting(jellyfin), (r) => {
      if (!r?.Found) return t('admin.stats.import.none');
      onImported();
      return t('admin.stats.import.done', { n: r.Imported ?? 0 });
    });
  };
  return (
    <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <SmallButton title={actions.isBusy('import') ? t('admin.stats.import.running') : t('admin.stats.import.button')} icon="download-outline"
        busy={actions.isBusy('import')} onPress={() => void run()} />
      <Meta>{t('admin.stats.import.hint')}</Meta>
      {confirm.element}
    </View>
  );
}

export const sinceLine = (since: string | undefined) => (since ? t('admin.stats.since', { date: formatDay(since) }) : null);

export const memberHref = (days: StatsPeriod) => (row: StatsUserDto): Href => adminStatsUserHref(row.UserId, days);
