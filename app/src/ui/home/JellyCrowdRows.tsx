// The JellyCrowd rows a member may add to the home (lib/homeLayout.ts), each the one that
// already exists elsewhere: the rows of Découvrir (ui/jellycrowd/catalogRows.ts: same
// calls, same card states), "Mes demandes" (its rows, those still on their way) and the
// calendar (this week). Each loads on its own; one that comes back empty or fails is left
// out, as every row of the home. Only drawn while the catalogue is visible to the member.

import { requestPart } from '@/lib/sagas';
import { useMemo, type ReactNode } from 'react';
import { Text, View, type ViewStyle } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { locale, t } from '@/i18n';
import { type JellyCrowdRow } from '@/lib/homeLayout';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import { calendarApi, episodeTag } from '@/lib/jellycrowd/calendar';
import { formatDate, parseDate } from '@/lib/jellycrowd/format';
import { releasesByDate, requestsInProgress, thisWeek } from '@/lib/jellycrowd/homeRows';
import { downloadLabel, showsProgress } from '@/lib/jellycrowd/labels';
import type { RequestRow } from '@/lib/jellycrowd/requests';
import { calendarHref, myMediaHref, titleHref, watchlistHref } from '@/lib/jellycrowd/routes';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, DownloadStatusDto, RequestRecord } from '@/lib/jellycrowd/types';
import { isAbort } from '@/lib/jellyfin/client';
import { itemHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { ProgressBar } from '../Cards';
import { AvailableMark, STATUS_TONE, statusText, type Tone } from '../jellycrowd/Badges';
import { CatalogCard } from '../jellycrowd/CatalogCard';
import { type CatalogRowDef } from '../jellycrowd/catalogRows';
import { TmdbImage } from '../jellycrowd/TmdbImage';
import { SectionTitle, type IconName } from '../kit';
import { useCardSizes, useGutter, useWide } from '../layout';
import { LinkBox } from '../LinkBox';
import { Row, type RowAction } from '../Row';
import { Bone, Pulse } from '../Skeleton';
import { colors, font, radius, space, themed } from '../theme';
import { catalogRowOf } from './sections';

/** The member's own requests (one Requests/Mine for the card states and "Mes demandes en cours"). */
export interface MineSnapshot {
  requests: RequestRecord[];
  loaded: boolean;
}

/** A row being loaded: its title, and the shapes of its cards. */
export function RowSkeleton({ title }: { title: string }) {
  const { poster } = useCardSizes();
  const gutter = useGutter();
  const wide = useWide();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: gutter }}><SectionTitle>{title}</SectionTitle></View>
      <Pulse label={t('homeLayout.rows.loading', { title })}>
        <View style={{ flexDirection: 'row', gap: wide ? space.lg : space.md, paddingHorizontal: gutter, paddingVertical: space.xs, overflow: 'hidden' }}>
          {Array.from({ length: 8 }, (_, i) => (
            <View key={i} style={{ gap: space.xs }}>
              <Bone width={poster} height={Math.round(poster * 1.5)} rounded={radius.sm} />
              <Bone width={Math.round(poster * 0.75)} height={12} />
            </View>
          ))}
        </View>
      </Pulse>
    </View>
  );
}

function useSeeAll(href: Href, title: string): RowAction {
  const router = useRouter();
  return { title: t('homeLayout.rows.seeAll'), label: t('homeLayout.rows.seeAllOf', { title }), onPress: () => router.push(href) };
}

/** A poster that is a link, its title, a grey line, and a coloured status line. */
function PosterLink({ href, width, path, jellyfinItemId, title, subtitle, status, available = false, progress }: {
  href: Href;
  width: number;
  path: string | null | undefined;
  jellyfinItemId?: string | null;
  title: string;
  subtitle?: string | null;
  status?: { text: string; tone: Tone; icon: IconName } | null;
  available?: boolean;
  /** A download under way (percent). */
  progress?: number | null;
}) {
  const height = Math.round(width * 1.5);
  const label = [title, subtitle, status?.text].filter(Boolean).join(', ');
  const color = status ? TONE_COLOR[status.tone] : colors.textDim;
  return (
    <LinkBox href={href} label={label}
      style={{ width, gap: space.xs, borderRadius: radius.sm, transitionDuration: '150ms' } as ViewStyle}
      hoverStyle={{ transform: [{ scale: 1.03 }] }}>
      <View>
        <TmdbImage path={path} kind="poster" width={width} height={height} title={title} jellyfinItemId={jellyfinItemId} />
        {available && <AvailableMark />}
        {progress != null && <View style={{ position: 'absolute', left: 6, right: 6, bottom: 6 }}><ProgressBar percent={progress} /></View>}
      </View>
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{title}</Text>
      {subtitle ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: 12 }}>{subtitle}</Text> : null}
      {status ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name={status.icon} size={13} color={color} />
          <Text numberOfLines={1} style={{ flex: 1, color, fontSize: 12, fontWeight: '700' }}>{status.text}</Text>
        </View>
      ) : null}
    </LinkBox>
  );
}

const TONE_COLOR: Record<Tone, string> = themed(() => ({
  accent: colors.accent, gold: colors.gold, danger: colors.danger, info: colors.info, neutral: colors.textDim,
}));

const STATUS_ICON = { pending: 'time-outline', held: 'pause-circle-outline', heldSpace: 'pause-circle-outline', approved: 'checkmark-circle-outline', available: 'checkmark-done', denied: 'close-circle-outline' } as const;

/** What a request's card says, most telling first: blocked, the download, planned, a season's progress, the status. */
function requestStatus(row: RequestRow): { text: string; tone: Tone; icon: IconName } {
  if (row.blocked) return { text: t('catalog.requests.blocked'), tone: 'danger', icon: 'warning-outline' };
  if (row.download) return { text: downloadLabel(row.download, row.nextEpisodeAt ?? row.requests[0]?.ReleaseDate), tone: row.download.State === 'warning' ? 'danger' : 'info', icon: 'cloud-download-outline' };
  if (row.scheduledFor) return { text: t('catalog.requests.scheduledFor', { date: formatDate(row.scheduledFor) }), tone: 'neutral', icon: 'calendar-outline' };
  if (row.status.kind === 'partial') return { text: t('catalog.requests.episodesAvailable', { a: row.status.available, b: row.status.total }), tone: 'accent', icon: 'albums-outline' };
  const status = row.status.kind === 'status' ? row.status.status : 'pending';
  return { text: statusText(status), tone: STATUS_TONE[status], icon: STATUS_ICON[status] };
}

const requestSubtitle = (row: RequestRow) => {
  if (row.season == null) return row.year;
  const part = requestPart(row.tmdbId, row.season, row.episode);
  if (part) return t('catalog.card.part', { n: part });
  if (row.episode == null) return t('catalog.requests.season', { n: row.season });
  return t('catalog.requests.episode', { season: row.season, episode: row.episode });
};

/** "Mes demandes en cours": the rows of "Mes demandes" still on their way, with their live download. */
function MyRequestsRow({ title, mine, refresh }: { title: string; mine: MineSnapshot; refresh: number }) {
  const { poster } = useCardSizes();
  const seeAll = useSeeAll(myMediaHref, title);
  // Best-effort, as on "Mes demandes": without it, the cards just say the status.
  const statuses = useAsync((signal) => jellycrowdApi.downloadStatus(jellycrowd, signal).catch((e: unknown) => {
    if (isAbort(e)) throw e;
    return [] as DownloadStatusDto[];
  }), [refresh]);
  if (!mine.loaded || statuses.data === undefined) return <RowSkeleton title={title} />;
  const rows = requestsInProgress(mine.requests, statuses.data, Date.now());
  if (!rows.length) return null;
  return (
    <Row title={title} action={seeAll}>
      {rows.map((row) => (
        <PosterLink key={row.key} href={titleHref(row.mediaType, row.tmdbId)} width={poster} path={row.posterPath} jellyfinItemId={row.jellyfinItemId}
          title={row.title} subtitle={requestSubtitle(row)} status={requestStatus(row)}
          progress={row.download && showsProgress(row.download) ? row.download.Percent ?? 0 : null} />
      ))}
    </Row>
  );
}

/** "Sorties de la semaine": the calendar's week (Monday to Sunday), day by day. */
function ReleasesRow({ title, refresh }: { title: string; refresh: number }) {
  const { poster } = useCardSizes();
  const seeAll = useSeeAll(calendarHref, title);
  const week = useMemo(() => thisWeek(new Date()), [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const releases = useAsync((signal) => calendarApi.releases(jellycrowd, week, catalogLocale(), {}, signal), [week.from, week.to, refresh]);
  if (releases.data === undefined) return releases.error ? null : <RowSkeleton title={title} />;
  const items = releasesByDate(releases.data);
  if (!items.length) return null;
  return (
    <Row title={title} action={seeAll}>
      {items.map((item, i) => {
        const tag = episodeTag(item);
        const day = parseDate(item.ReleaseDate);
        const when = day ? day.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }) : null;
        const href = item.Available && item.JellyfinItemId ? itemHref(item.JellyfinItemId) : titleHref(item.MediaType, item.TmdbId);
        return (
          <PosterLink key={`${item.MediaType}:${item.TmdbId}:${tag}:${i}`} href={href} width={poster} path={item.PosterPath}
            jellyfinItemId={item.Available ? item.JellyfinItemId : null} available={item.Available}
            title={item.Title} subtitle={[tag, item.EpisodeName].filter(Boolean).join(' · ') || null}
            status={when ? { text: when, tone: 'neutral', icon: 'calendar-outline' } : null} />
        );
      })}
    </Row>
  );
}

/** A row of Découvrir (À voir, Tendances, Les plus demandés, Pour toi), as it is there. */
function CatalogHomeRow({ def, title, stateOf, refresh, action }: {
  def: CatalogRowDef;
  title: string;
  stateOf(item: CatalogItem): CardState;
  refresh: number;
  action?: RowAction;
}) {
  const { poster } = useCardSizes();
  const items = useAsync((signal) => def.load(catalogLocale(), signal), [def.id, refresh]);
  if (items.data === undefined) return items.error ? null : <RowSkeleton title={title} />;
  if (!items.data.length) return null;
  return (
    <Row title={title} action={action}>
      {items.data.map((item) => {
        const base = stateOf(item);
        return <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={def.state ? def.state(base) : base} />;
      })}
    </Row>
  );
}

function WatchlistRow(props: { def: CatalogRowDef; title: string; stateOf(item: CatalogItem): CardState; refresh: number }) {
  const seeAll = useSeeAll(watchlistHref, props.title);
  return <CatalogHomeRow {...props} action={seeAll} />;
}

export function JellyCrowdHomeRow({ row, title, stateOf, mine, refresh }: {
  row: JellyCrowdRow;
  title: string;
  stateOf(item: CatalogItem): CardState;
  mine: MineSnapshot;
  /** Bumped when the home shows again: the rows ask again. */
  refresh: number;
}): ReactNode {
  if (row === 'myRequests') return <MyRequestsRow title={title} mine={mine} refresh={refresh} />;
  if (row === 'releases') return <ReleasesRow title={title} refresh={refresh} />;
  const def = catalogRowOf(row);
  if (!def) return null;
  if (row === 'watchlist') return <WatchlistRow def={def} title={title} stateOf={stateOf} refresh={refresh} />;
  return <CatalogHomeRow def={def} title={title} stateOf={stateOf} refresh={refresh} />;
}
