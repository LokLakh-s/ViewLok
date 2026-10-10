// A series' seasons at a glance, on its pages (asked 07/10/2026: « une vue claire sur ce qui est dispo et ce qu'il
// faut demander »): one tile per season - in the library entirely, in part (how many episodes of how many), asked
// for (and where the request stands), not out yet (its date), or to request - with « Demander » (« Compléter » for a
// season in part), which opens the request dialog on that season. Above them, the count of each. A library page
// says it in one sentence when everything is there. The states: lib/jellycrowd/seasons.ts.

import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatDate } from '@/lib/jellycrowd/format';
import { isRequestable, seasonTally, type SeasonLine, type SeasonState } from '@/lib/jellycrowd/seasons';
import { ErrorBox, type IconName, type PressState } from '../kit';
import { useContentWidth, useGutter } from '../layout';
import { Bone, Pulse } from '../Skeleton';
import { colors, font, radius, space, themed } from '../theme';
import { CONTENT_MAX, TitleSection } from '../title/Sections';
import { Pill, STATUS_TONE, statusText, type Tone } from './Badges';

const LOOK: Record<SeasonState, { icon: IconName; tone: Tone }> = {
  available: { icon: 'checkmark-circle', tone: 'accent' },
  partial: { icon: 'contrast-outline', tone: 'gold' },
  requested: { icon: 'time-outline', tone: 'info' },
  upcoming: { icon: 'calendar-outline', tone: 'neutral' },
  missing: { icon: 'add-circle-outline', tone: 'neutral' },
};

const BAR: Record<SeasonState, string> = themed(() => ({
  available: colors.accent, partial: colors.gold, requested: colors.info, upcoming: colors.border, missing: colors.border,
}));

const TALLY_ORDER: readonly SeasonState[] = ['available', 'partial', 'requested', 'upcoming', 'missing'];

const seasonName = (line: SeasonLine) => line.season.Name || t('catalog.dialog.season', { n: line.season.SeasonNumber });

/** The line under a season's name: its episodes, how many are there, or when it comes out. */
function detailOf(line: SeasonLine): string | null {
  const { present, out, total, season } = line;
  switch (line.state) {
    case 'available':
      return total !== null && out !== null && total > out ? t('catalog.seasons.airing', { out, total }) : t('catalog.seasons.episodes', { count: present });
    case 'partial':
      return t('catalog.seasons.present', { count: present, out: out ?? total ?? present });
    case 'requested':
      return present > 0 && out ? t('catalog.seasons.present', { count: present, out }) : total ? t('catalog.seasons.episodes', { count: total }) : null;
    case 'upcoming':
      return season.AirDate ? t('catalog.seasons.airsOn', { date: formatDate(season.AirDate) }) : total ? t('catalog.seasons.episodes', { count: total }) : null;
    case 'missing':
      return out || total ? t('catalog.seasons.episodes', { count: (out || total)! }) : null;
  }
}

function SeasonTile({ line, width, onRequest, blocked }: { line: SeasonLine; width: number; onRequest: ((n: number) => void) | null; blocked: boolean }) {
  const name = seasonName(line);
  const look = LOOK[line.state];
  const label = line.state === 'requested' && line.request
    ? `${t('catalog.seasons.states.requested')} · ${statusText(line.request).toLowerCase()}`
    : t(`catalog.seasons.states.${line.state}`);
  const tone = line.state === 'requested' && line.request ? STATUS_TONE[line.request] : look.tone;
  const detail = detailOf(line);
  const of = line.out || line.total;
  const filled = of ? Math.min(1, line.present / of) : 0;
  const action = onRequest && isRequestable(line) ? (line.state === 'partial' ? 'complete' : 'request') : null;
  return (
    <View role="listitem" aria-label={[name, label, detail].filter(Boolean).join(', ')}
      style={{ width, gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1,
        borderColor: line.state === 'available' ? `${colors.accent}55` : colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
        <Ionicons name={look.icon} size={18} color={line.state === 'missing' || line.state === 'upcoming' ? colors.textDim : BAR[line.state]} />
      </View>
      <Pill label={label} tone={tone} />
      {detail ? <Text numberOfLines={2} style={{ color: colors.textDim, fontSize: font.small }}>{detail}</Text> : null}
      {of ? (
        <View aria-hidden style={{ height: 4, borderRadius: 2, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(filled * 100)}%`, height: 4, backgroundColor: BAR[line.state] }} />
        </View>
      ) : null}
      {action ? (
        <Pressable accessibilityRole="button" disabled={blocked} onPress={() => onRequest!(line.season.SeasonNumber)}
          accessibilityLabel={t(action === 'complete' ? 'catalog.seasons.completeLabel' : 'catalog.seasons.requestLabel', { name })}
          style={({ hovered, pressed }: PressState) => ({
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2, minHeight: 34, borderRadius: radius.sm,
            backgroundColor: hovered || pressed ? colors.accent : `${colors.accent}22`, borderWidth: 1, borderColor: `${colors.accent}77`,
            opacity: blocked ? 0.45 : 1,
          })}>
          {({ hovered, pressed }: PressState) => (
            <>
              <Ionicons name="add" size={16} color={hovered || pressed ? colors.accentText : colors.accent} />
              <Text style={{ color: hovered || pressed ? colors.accentText : colors.accent, fontSize: font.small, fontWeight: '700' }}>
                {t(action === 'complete' ? 'catalog.seasons.complete' : 'catalog.seasons.request')}
              </Text>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

/** The tiles' width: two on a phone, as many of about 230 points as fit on a computer. */
function useTileWidth(): { width: number; gap: number } {
  const gutter = useGutter();
  const room = Math.min(useContentWidth() - gutter * 2, CONTENT_MAX);
  const gap = space.md;
  const columns = Math.max(2, Math.floor((room + gap) / (230 + gap)));
  return { width: Math.floor((room - gap * (columns - 1)) / columns), gap };
}

export function SeasonsOverview({ lines, failed = false, onRetry, onRequest, blocked = false, sentenceWhenComplete = false }: {
  /** null: loading. */
  lines: readonly SeasonLine[] | null;
  failed?: boolean;
  onRetry?(): void;
  /** Opens the request dialog on a season; null: nothing to request here (a child, requests off). */
  onRequest: ((season: number) => void) | null;
  /** The quota is full: the buttons stay, disabled (the hero says why). */
  blocked?: boolean;
  /** A library page: one sentence when every season is there. */
  sentenceWhenComplete?: boolean;
}) {
  const { width, gap } = useTileWidth();
  const title = t('catalog.seasons.title');
  if (failed) {
    return <TitleSection title={title}><ErrorBox message={t('catalog.seasons.failed')} onRetry={onRetry} /></TitleSection>;
  }
  if (!lines) {
    return (
      <TitleSection title={title}>
        <Pulse label={t('catalog.seasons.loading')}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
            {[0, 1, 2].map((i) => <Bone key={i} width={width} height={112} rounded={radius.md} />)}
          </View>
        </Pulse>
      </TitleSection>
    );
  }
  if (!lines.length) return null;
  const tally = seasonTally(lines);
  if (sentenceWhenComplete && tally.available === lines.length) {
    return (
      <TitleSection title={title}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Ionicons name="checkmark-circle" size={18} color={colors.accent} />
          <Text style={{ color: colors.text, fontSize: font.body }}>{t('catalog.seasons.allAvailable', { count: lines.length })}</Text>
        </View>
      </TitleSection>
    );
  }
  const summary = TALLY_ORDER.filter((s) => tally[s] > 0).map((s) => t(`catalog.seasons.tally.${s}`, { count: tally[s] })).join(' · ');
  return (
    <TitleSection title={title} aside={<Text role="status" style={{ color: colors.textDim, fontSize: font.small }}>{summary}</Text>}>
      <View role="list" aria-label={t('catalog.seasons.list')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
        {lines.map((line) => <SeasonTile key={line.season.SeasonNumber} line={line} width={width} onRequest={onRequest} blocked={blocked} />)}
      </View>
    </TitleSection>
  );
}
