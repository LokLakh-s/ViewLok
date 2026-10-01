// "Calendrier": upcoming releases, as JellyCrowd's calendar page shows them
// (Web/calendar.js, GET Catalog/Calendar): a month grid (a mosaic of posters on a phone),
// a week or a day as a list; previous / next, today, a date to jump to; the original
// language and the country as filters. A title someone asked for has a coloured edge.
// Each release opens its page in ViewLok (the library's when it is there already).

import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { t, locale } from '@/i18n';
import { itemHref } from '@/lib/routes';
import { catalogLocale, jellycrowd } from '@/lib/jellycrowd';
import {
  calendarApi, CALENDAR_VIEWS, episodeTag, FILTER_COUNTRIES, FILTER_LANGUAGES, groupByReleaseDate, isoDay, monthMatrix, parseDay, stepAnchor, viewDays,
  viewRange, type CalendarView,
} from '@/lib/jellycrowd/calendar';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { discoverHref, titleHref, watchlistHref } from '@/lib/jellycrowd/routes';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useAsync } from '@/lib/useAsync';
import { Chips } from '@/ui/jellycrowd/Controls';
import { DateField, SelectField } from '@/ui/jellycrowd/member/Fields';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { TmdbImage } from '@/ui/jellycrowd/TmdbImage';
import { Body, Button, ErrorBox, IconButton, Loading } from '@/ui/kit';
import { useWide } from '@/ui/layout';
import { LinkBox } from '@/ui/LinkBox';
import { colors, font, radius, space, overlay } from '@/ui/theme';

function displayName(code: string, type: 'language' | 'region'): string {
  try {
    return new Intl.DisplayNames([locale()], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

function periodLabel(view: CalendarView, anchor: Date): string {
  if (view === 'day') return anchor.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (view === 'week') {
    const days = viewDays('week', anchor);
    const f = (d: Date) => d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
    return t('member.calendar.weekOf', { from: f(days[0]!), to: f(days[6]!) });
  }
  return anchor.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
}

const weekdayLabels = () => Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }));

/** One release: its poster and its name (and the episode); a link to its page. */
function Release({ item, posterOnly = false }: { item: CatalogItem; posterOnly?: boolean }) {
  const tag = episodeTag(item);
  const name = [item.Title, tag].filter(Boolean).join(' ');
  const label = [name, item.EpisodeName, item.Requested ? t('member.calendar.requestedHint') : null].filter(Boolean).join(', ');
  const href = item.Available && item.JellyfinItemId ? itemHref(item.JellyfinItemId) : titleHref(item.MediaType, item.TmdbId);
  const thumb = posterOnly ? 28 : 26;
  return (
    <LinkBox href={href} label={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: posterOnly ? 0 : 3, borderRadius: 4,
        backgroundColor: posterOnly ? 'transparent' : item.Requested ? `${colors.info}22` : overlay(0.05),
        // The edge of a title someone requested (any member's request: no name is given).
        borderLeftWidth: item.Requested ? 3 : 0, borderLeftColor: colors.info }}
      hoverStyle={{ backgroundColor: overlay(0.14) }}>
      <TmdbImage path={item.PosterPath} kind="poster" width={thumb} height={Math.round(thumb * 1.5)} rounded={3} jellyfinItemId={item.Available ? item.JellyfinItemId : null} />
      {!posterOnly && (
        <Text numberOfLines={2} style={{ flex: 1, color: colors.text, fontSize: 12, lineHeight: 15 }}>{name}</Text>
      )}
    </LinkBox>
  );
}

function MonthGrid({ anchor, byDay }: { anchor: Date; byDay: Map<string, CatalogItem[]> }) {
  const wide = useWide();
  const today = isoDay(new Date());
  const weeks = monthMatrix(anchor.getFullYear(), anchor.getMonth());
  return (
    <View role="table" aria-label={periodLabel('month', anchor)} style={{ gap: 4 }}>
      <View role="row" style={{ flexDirection: 'row', gap: 4 }}>
        {weekdayLabels().map((d) => (
          <Text key={d} role="columnheader" style={{ flex: 1, textAlign: 'center', color: colors.textDim, fontSize: 12, textTransform: 'uppercase' }}>{d}</Text>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={w} role="row" style={{ flexDirection: 'row', gap: 4 }}>
          {week.map((cell, i) => {
            if (!cell) return <View key={i} style={{ flex: 1, minWidth: 0 }} />;
            const items = byDay.get(cell.iso) ?? [];
            const isToday = cell.iso === today;
            return (
              <View key={i} role="cell" aria-label={new Date(`${cell.iso}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}
                style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flex: 1, minHeight: wide ? 112 : 64, padding: 4, gap: 3, borderRadius: radius.sm, backgroundColor: colors.surface,
                  borderWidth: isToday ? 2 : 1, borderColor: isToday ? colors.accent : colors.border,
                  flexDirection: wide ? 'column' : 'row', flexWrap: wide ? 'nowrap' : 'wrap', alignContent: 'flex-start' }}>
                  <Text style={{ color: isToday ? colors.accent : colors.textDim, fontSize: 12, fontWeight: isToday ? '800' : '500', width: wide ? undefined : '100%' }}>{cell.day}</Text>
                  {items.map((item, k) => <Release key={`${item.MediaType}:${item.TmdbId}:${k}`} item={item} posterOnly={!wide} />)}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function DayList({ days, byDay }: { days: Date[]; byDay: Map<string, CatalogItem[]> }) {
  const today = isoDay(new Date());
  return (
    <View role="list" style={{ gap: space.md, maxWidth: 820 }}>
      {days.map((d) => {
        const iso = isoDay(d);
        const items = byDay.get(iso) ?? [];
        const isToday = iso === today;
        const heading = d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
        return (
          <View key={iso} role="listitem" aria-label={heading}
            style={{ gap: space.sm, paddingVertical: space.sm, paddingLeft: isToday ? space.md : 0, borderLeftWidth: isToday ? 3 : 0, borderLeftColor: colors.accent,
              borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text accessibilityRole="header" style={{ color: isToday ? colors.accent : colors.text, fontSize: font.body, fontWeight: '700', textTransform: 'capitalize' }}>{heading}</Text>
            {items.length
              ? <View style={{ gap: 4 }}>{items.map((item, k) => <Release key={`${item.MediaType}:${item.TmdbId}:${k}`} item={item} />)}</View>
              : <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.calendar.noReleases')}</Text>}
          </View>
        );
      })}
    </View>
  );
}

function Calendar() {
  const [view, setView] = useState<CalendarView>('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [language, setLanguage] = useState('');
  const [country, setCountry] = useState('');
  const range = viewRange(view, anchor);
  const releases = useAsync(
    (signal) => calendarApi.releases(jellycrowd, range, catalogLocale(), { originalLanguage: language, originCountry: country }, signal),
    [range.from, range.to, language, country],
  );
  const byDay = useMemo(() => groupByReleaseDate(releases.data ?? []), [releases.data]);
  const languages = [{ value: '', label: t('member.calendar.any') },
    ...FILTER_LANGUAGES.map((c) => ({ value: c, label: displayName(c, 'language') }))];
  const countries = [{ value: '', label: t('member.calendar.anyCountry') },
    ...FILTER_COUNTRIES.map((c) => ({ value: c, label: displayName(c, 'region') }))];

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        <Chips<CalendarView> label={t('member.calendar.viewChoice')} value={view} onChange={setView}
          options={CALENDAR_VIEWS.map((v) => ({ value: v, label: t(`member.calendar.views.${v}`) }))} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <IconButton icon="chevron-back" label={t(`member.calendar.previous.${view}`)} onPress={() => setAnchor((a) => stepAnchor(view, a, -1))} />
          <Text role="heading" aria-level={2} style={{ minWidth: 150, textAlign: 'center', color: colors.text, fontSize: font.body + 1, fontWeight: '700', textTransform: 'capitalize' }}>
            {periodLabel(view, anchor)}
          </Text>
          <IconButton icon="chevron-forward" label={t(`member.calendar.next.${view}`)} onPress={() => setAnchor((a) => stepAnchor(view, a, 1))} />
        </View>
        <Button kind="secondary" title={t('member.calendar.today')} onPress={() => setAnchor(new Date())} />
        <DateField compact label={t('member.calendar.jumpTo')} value={isoDay(anchor)} onChange={(v) => { const d = parseDay(v); if (d) setAnchor(d); }} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end' }}>
        <SelectField label={t('member.calendar.language')} value={language} onChange={setLanguage} options={languages} />
        <SelectField label={t('member.calendar.country')} value={country} onChange={setCountry} options={countries} />
      </View>
      <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('member.calendar.legend')}</Text>
      {releases.error ? <ErrorBox message={catalogErrorMessage(releases.error)} onRetry={releases.reload} /> : null}
      {!releases.data && !releases.error ? <Loading /> : null}
      {releases.data && (view === 'month'
        ? <MonthGrid anchor={anchor} byDay={byDay} />
        : <DayList days={viewDays(view, anchor)} byDay={byDay} />)}
      {releases.data && !releases.data.length ? <Body dim>{t('member.calendar.empty')}</Body> : null}
    </View>
  );
}

export default function CalendarScreen() {
  const { access, retry } = useCatalogAccess();
  return (
    <MemberPage title={t('member.calendar.title')} intro={t('member.calendar.intro')} access={access} retry={retry}
      links={[{ href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }, { href: watchlistHref, title: t('member.nav.watchlist'), icon: 'bookmark-outline' }]}>
      {access.kind === 'visible' ? <Calendar /> : null}
    </MemberPage>
  );
}
