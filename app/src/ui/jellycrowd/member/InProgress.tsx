// « Pas encore arrivées » (« En cours » until 26/10/2026) of « Mes médias » (« Mes demandes » joined it on 22/10/2026): the member's requests on their way, as
// cards side by side as the room allows. Each card: the poster, the title (its page in the catalogue), one dim line or
// two (asked on, a season's episodes and its next one, a scheduled release and the next attempt), the status and the
// live download (Radarr / Sonarr) with its bar, why it waits (a full quota, « Bloqué » and the server's reason);
// « Regarder » when a season is partly there. « Relancer la recherche » (when the administrator allows it) and « Annuler
// la demande » as round icons in the card's corner, as the library's rows (behind a « … » until 01/11/2026; its « Voir la
// fiche » is the poster and the title). The denied ones folded beneath. The rules of the rows, the
// order and the statuses are JellyCrowd's (lib/jellycrowd/requests.ts).

import type { ReactNode, RefObject } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { num, t } from '@/i18n';
import { formatDate } from '@/lib/jellycrowd/format';
import { downloadLabel, rowTitle, showsProgress } from '@/lib/jellycrowd/labels';
import { scheduledLine, type RequestRow } from '@/lib/jellycrowd/requests';
import { titleHref } from '@/lib/jellycrowd/routes';
import type { RequestRecord } from '@/lib/jellycrowd/types';
import { useFolded } from '@/lib/foldedSections';
import { itemHref } from '@/lib/routes';
import { Appear } from '../../Appear';
import { ProgressBar } from '../../Cards';
import { Columns } from '../../Columns';
import { SectionTitle, type PressState } from '../../kit';
import { LinkBox } from '../../LinkBox';
import { colors, font, pill, radius, space } from '../../theme';
import { Pill, StatusPill } from '../Badges';
import { ButtonLink } from '../ButtonLink';
import { TmdbImage } from '../TmdbImage';
import { RowActions, actionsWidth } from './RowActions';

const POSTER = { width: 52, height: 78 } as const;
const tabular = { fontVariant: ['tabular-nums' as const] };

/**
 * A section's title, its count beside it, and what acts on it at the end of the line (or under it, when narrow). With
 * `onFold`, the title folds and opens the section (« Mes médias », asked 26/10/2026), a chevron telling which it is.
 */
export function SectionHead({ title, count, folded, onFold, children }: {
  title: string; count?: number; folded?: boolean; onFold?(fold: boolean): void; children?: ReactNode;
}) {
  const label = (
    <>
      {onFold ? <Ionicons name={folded ? 'chevron-forward' : 'chevron-down'} size={20} color={colors.textDim} /> : null}
      <SectionTitle>{title}</SectionTitle>
      {count !== undefined ? (
        <View style={{ minWidth: 24, paddingHorizontal: 7, paddingVertical: 1, borderRadius: pill(999), backgroundColor: colors.surfaceHigh, alignItems: 'center' }}>
          <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700', ...tabular }}>{num(count)}</Text>
        </View>
      ) : null}
    </>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexGrow: 1 }}>
        {onFold ? (
          <Pressable role="button" aria-expanded={!folded} aria-label={title} onPress={() => onFold(!folded)}
            style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36, paddingHorizontal: space.sm,
              marginLeft: -space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surface : 'transparent' })}>
            {label}
          </Pressable>
        ) : <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>{label}</View>}
      </View>
      {folded ? null : children}
    </View>
  );
}

function RowStatusBadges({ row }: { row: RequestRow }) {
  const held = row.status.kind === 'status' && row.status.status === 'held';
  const heldSpace = row.status.kind === 'status' && row.status.status === 'heldSpace';
  const hint = { color: colors.textDim, fontSize: 12, lineHeight: 17 } as const;
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 }}>
        {row.status.kind === 'partial' && <Pill label={t('catalog.requests.partial', { a: row.status.available, b: row.status.total })} tone="accent" icon="albums-outline" />}
        {row.status.kind === 'status' && <StatusPill status={row.status.status} />}
        {row.blocked && <Pill label={t('catalog.requests.blocked')} tone="danger" icon="warning-outline" />}
        {row.scheduledFor && <Pill label={t('catalog.requests.scheduledFor', { date: formatDate(row.scheduledFor) })} tone="neutral" icon="calendar-outline" />}
        {row.download && <Pill label={downloadLabel(row.download, row.nextEpisodeAt ?? row.requests[0]?.ReleaseDate)} tone={row.download.State === 'warning' ? 'danger' : 'info'} icon="cloud-download-outline" />}
      </View>
      {row.download && showsProgress(row.download) && (
        <View style={{ maxWidth: 320 }}><ProgressBar percent={row.download.Percent ?? 0} /></View>
      )}
      {held && <Text style={hint}>{t('catalog.requests.heldHint')}</Text>}
      {heldSpace && <Text style={hint}>{t('catalog.requests.heldSpaceHint')}</Text>}
      {row.blocked && <Text style={hint}>{t('catalog.requests.blockedHint')}</Text>}
      {/* The server's own words (DispatchError), as JellyCrowd shows them on its badge. */}
      {row.blocked && row.blockedReason ? (
        <Text selectable style={{ color: colors.danger, fontSize: 12, lineHeight: 17 }}>{t('parity.requests.blockedReason', { reason: row.blockedReason })}</Text>
      ) : null}
    </View>
  );
}

/** The dim lines under a request's title. */
function requestLines(row: RequestRow): string[] {
  const lines: string[] = [];
  if (row.episodes) lines.push(t('catalog.requests.episodesAvailable', { a: row.episodes.available, b: row.episodes.total }));
  if (row.nextEpisodeAt !== null) lines.push(t('catalog.requests.nextEpisode', { date: formatDate(row.nextEpisodeAt) }));
  // Scheduled: "Sortie : … · Prochaine tentative : …" (Web/requests.js, renderRow).
  const scheduled = scheduledLine(row);
  if (scheduled) {
    lines.push([
      scheduled.release ? t('parity.requests.release', { date: formatDate(scheduled.release) }) : null,
      t('parity.requests.nextAttempt', { date: formatDate(scheduled.nextAttempt) }),
    ].filter(Boolean).join(' · '));
  }
  if (row.requestedAt) lines.push(t('catalog.requests.requestedOn', { date: formatDate(row.requestedAt) }));
  return lines;
}

/** The outline of the row a notification led to (?focus=). */
const focusStyle = (focused: boolean) => ({
  backgroundColor: focused ? `${colors.accent}14` : colors.surface, borderWidth: focused ? 2 : 1, borderColor: focused ? colors.accent : colors.border, margin: focused ? -1 : 0,
});

function RequestCard({ row, actions, busy, locked, focused, rowRef, onCancel, onRetry, index }: {
  row: RequestRow;
  actions: { cancel: RequestRecord[]; retry: RequestRecord[] };
  busy: boolean;
  /** An action runs: the others wait for it. */
  locked: boolean;
  focused: boolean;
  rowRef?: RefObject<View | null>;
  onCancel(): void;
  onRetry(): void;
  index: number;
}) {
  const title = rowTitle(row);
  const href = titleHref(row.mediaType, row.tmdbId);
  const cancelLabel = t(row.grouped ? 'member.requests.cancelAll' : 'member.requests.cancel');
  const retry = t('member.requests.retry');
  const slots = (actions.retry.length > 0 ? 1 : 0) + (actions.cancel.length > 0 ? 1 : 0);
  return (
    <Appear delay={Math.min(index, 8) * 30}>
      <View role="listitem" aria-label={title} aria-busy={busy} ref={rowRef} collapsable={false}
        style={{ flexDirection: 'row', gap: space.md, padding: space.md, paddingRight: space.xs, borderRadius: radius.md, ...focusStyle(focused) }}>
        <LinkBox href={href} label={title} style={{ borderRadius: 6, alignSelf: 'flex-start' }}>
          <TmdbImage path={row.posterPath} kind="poster" width={POSTER.width} height={POSTER.height} title={row.title} rounded={6} jellyfinItemId={row.jellyfinItemId} />
        </LinkBox>
        <View style={{ flex: 1, minWidth: 0, gap: space.sm, opacity: busy ? 0.55 : 1 }}>
          <View style={{ gap: 2, paddingRight: slots || busy ? actionsWidth(Math.max(slots, 1)) : 0 }}>
            <LinkBox href={href} style={{ alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 4 }}>
              {({ hovered }) => (
                <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.body, fontWeight: '700', textDecorationLine: hovered ? 'underline' : 'none' }}>{title}</Text>
              )}
            </LinkBox>
            {requestLines(row).map((l) => <Text key={l} style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{l}</Text>)}
          </View>
          <RowStatusBadges row={row} />
          {row.jellyfinItemId ? (
            <View style={{ alignItems: 'flex-start' }}>
              <ButtonLink href={itemHref(row.jellyfinItemId)} compact icon="play" title={t('catalog.requests.watch')} label={`${t('catalog.requests.watch')} · ${title}`} />
            </View>
          ) : null}
        </View>
        {/* Its actions in the corner, over the title's room. */}
        {slots || busy ? (
          <View style={{ position: 'absolute', top: space.xs, right: space.xs }}>
            <RowActions slots={Math.max(slots, 1)} busy={busy} busyLabel={t('member.myMedia.busy')} actions={[
              actions.retry.length > 0 ? { icon: 'refresh', label: retry, accessibilityLabel: `${retry} · ${title}`, disabled: locked, onPress: onRetry } : null,
              actions.cancel.length > 0 ? { icon: 'close-circle-outline', label: cancelLabel, accessibilityLabel: `${cancelLabel} · ${title}`, danger: true, disabled: locked, onPress: onCancel } : null,
            ]} />
          </View>
        ) : null}
      </View>
    </Appear>
  );
}

/** A denied request, small: nothing to do but to see it (its page, where it can be asked again). */
function DeniedRow({ row, focused, rowRef }: { row: RequestRow; focused: boolean; rowRef?: RefObject<View | null> }) {
  const title = rowTitle(row);
  const href = titleHref(row.mediaType, row.tmdbId);
  return (
    <View role="listitem" aria-label={title} ref={rowRef} collapsable={false}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderRadius: radius.md, ...focusStyle(focused) }}>
      <LinkBox href={href} label={title} style={{ borderRadius: 4 }}>
        <TmdbImage path={row.posterPath} kind="poster" width={32} height={48} title={row.title} rounded={4} />
      </LinkBox>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <LinkBox href={href} style={{ alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 4 }}>
          {({ hovered }) => (
            <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{title}</Text>
          )}
        </LinkBox>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <StatusPill status="denied" />
          {row.requestedAt ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{t('catalog.requests.requestedOn', { date: formatDate(row.requestedAt) })}</Text> : null}
        </View>
      </View>
    </View>
  );
}

export function InProgress({ progress, denied, actionsOf, busyKey, locked, focusedKey, focusedRef, deniedOpen, onToggleDenied, onCancel, onRetry }: {
  progress: readonly RequestRow[];
  denied: readonly RequestRow[];
  actionsOf(row: RequestRow): { cancel: RequestRecord[]; retry: RequestRecord[] };
  busyKey: string | null;
  locked: boolean;
  focusedKey: string | null;
  focusedRef: RefObject<View | null>;
  deniedOpen: boolean;
  onToggleDenied(): void;
  onCancel(row: RequestRow): void;
  onRetry(row: RequestRow): void;
}) {
  const [folded, fold] = useFolded('myMedia:progress');
  if (!progress.length && !denied.length) return null;
  const ref = (key: string) => (key === focusedKey ? focusedRef : undefined);
  return (
    <View style={{ gap: space.md }}>
      {progress.length ? (
        <>
          <SectionHead title={t('member.myMedia.sections.progress')} count={progress.length} folded={folded} onFold={fold} />
          {/* Side by side as the room allows (asked 02/10/2026). */}
          {folded ? null : <Columns role="list" label={t('member.myMedia.progressList')} min={380} max={3} gap={space.md}>
            {progress.map((row, i) => (
              <RequestCard key={row.key} row={row} actions={actionsOf(row)} busy={busyKey === row.key} locked={locked} index={i}
                focused={row.key === focusedKey} rowRef={ref(row.key)} onCancel={() => onCancel(row)} onRetry={() => onRetry(row)} />
            ))}
          </Columns>}
        </>
      ) : null}
      {denied.length ? (
        <View style={{ gap: space.sm }}>
          <Pressable role="button" aria-expanded={deniedOpen} onPress={onToggleDenied}
            style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', minHeight: 36,
              paddingHorizontal: space.sm, marginLeft: -space.sm, borderRadius: radius.sm, backgroundColor: hovered ? colors.surface : 'transparent' })}>
            <Ionicons name={deniedOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textDim} />
            <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700' }}>{t('member.myMedia.sections.denied', { count: denied.length })}</Text>
          </Pressable>
          {deniedOpen ? (
            <Appear>
              <Columns role="list" label={t('member.myMedia.deniedList')} min={340} max={4} gap={space.sm}>
                {denied.map((row) => <DeniedRow key={row.key} row={row} focused={row.key === focusedKey} rowRef={ref(row.key)} />)}
              </Columns>
            </Appear>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
