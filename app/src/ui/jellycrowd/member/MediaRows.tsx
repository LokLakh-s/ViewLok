// The rows of "Mes médias", in a music app's look: a small poster, the title, one dim line, the
// size in its own column (in the line on a phone), a status only when it matters (an
// expiry within two weeks, a deletion under way with its "Conserver" at hand), and its actions in sight at the end of
// the row (behind a "…" until 01/11/2026): "Conserver (renouveler)" (a season or a series too since 22/10/2026) and the
// deletion, as round icons (./RowActions.tsx). Pressing a row opens the title in the library (it was the menu's
// "Regarder" too), its chevron its seasons. A series opens
// on its seasons (and a season on its episodes) as indented rows; the episodes are for
// information only: a deletion is asked for a whole season or series, as JellyCrowd's page.

import { requestPart } from '@/lib/sagas';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { num, t } from '@/i18n';
import { MOTION, NATIVE_DRIVER, reduceMotion } from '@/lib/motion';
import { nodeState, type MediaNode, type MediaSeason, type MediaUsageDto } from '@/lib/jellycrowd/myMedia';
import {
  expiryLevel, flaggedSeasons, joinLine, nodeItemId, nodeItems, nodePoster, nodeSize, nodeSubtitle, nodeTitle, ownersText, seasonSubtitle, sizeShare, soonestExpiry,
  type QuotaSummary,
} from '@/lib/jellycrowd/myMediaView';
import { formatBytes } from '@/lib/jellycrowd/quota';
import { itemHref } from '@/lib/routes';
import { Appear } from '../../Appear';
import type { PressState } from '../../kit';
import { LinkBox } from '../../LinkBox';
import { Bone, Pulse } from '../../Skeleton';
import { colors, font, pill, radius, space } from '../../theme';
import { Pill } from '../Badges';
import { TmdbImage } from '../TmdbImage';
import { countdownText } from './Countdown';
import { RowActions, actionsWidth, type RowActionProps } from './RowActions';

/** What a row asks the page to do (the page confirms a deletion, runs, reloads, says how it went). */
export type MediaAction =
  | { kind: 'keep'; key: string; ids: string[]; title: string }
  /** A film renews by Claim (`item`, either server); a season or a series ownership by ownership (`ids`, ViewLok's server). */
  | { kind: 'renew'; key: string; item: MediaUsageDto | null; ids: string[]; title: string }
  | { kind: 'delete'; key: string; ids: string[]; title: string };

export interface RowContext {
  nowMs: number;
  /** The size has a column of its own (else it goes in the line). */
  wide: boolean;
  /** For each title's share of the quota (null while unknown). */
  quota: QuotaSummary | null;
  /** Over the quota: an ownership cannot be renewed. */
  over: boolean;
  /** The row whose action runs (a spinner in place of its buttons). */
  busyKey: string | null;
  /** An action runs: the others wait for it. */
  locked: boolean;
  act(a: MediaAction): void;
}

export const POSTER = { width: 44, height: 66 } as const;
/** Widths of the trailing columns, the same on every level so that sizes line up. */
const SIZE_W = 84;
const CHEVRON_W = 36;
/** Renew, delete: the same room on every row, the deletion at the edge. */
const ACTION_SLOTS = 2;
const ACTIONS_W = actionsWidth(ACTION_SLOTS);
/** Where a title's text starts (the row's padding, the poster, the gap): seasons line up with it. */
const TEXT_LEFT = space.sm + POSTER.width + space.md;

const tabular = { fontVariant: ['tabular-nums' as const] };

/** The size and, under it, a hairline of its share of the quota. */
function SizeCell({ size, quota, small = false }: { size: number; quota: QuotaSummary | null; small?: boolean }) {
  const share = sizeShare(size, quota);
  const text = formatBytes(size);
  const label = quota
    ? t(quota.unlimited ? 'member.myMedia.sizeShareUnlimited' : 'member.myMedia.sizeShare', { size: text, percent: num(share, { maximumFractionDigits: share < 10 ? 1 : 0 }) })
    : text;
  return (
    <View role="img" aria-label={label} style={{ width: SIZE_W, alignItems: 'flex-end', gap: 5 }}>
      <Text style={{ color: small ? colors.textDim : colors.text, fontSize: small ? font.small : 14, fontWeight: small ? '500' : '600', ...tabular }}>{text}</Text>
      {quota && !small ? (
        <View style={{ width: 48, height: 3, borderRadius: 1.5, backgroundColor: colors.surfaceHigh, overflow: 'hidden' }}>
          <View style={{ width: `${share > 0 ? Math.max(share, 4) : 0}%`, height: 3, borderRadius: 1.5, backgroundColor: `${colors.accent}b3` }} />
        </View>
      ) : null}
    </View>
  );
}

/** Opens or closes a series' seasons (a season's episodes): the chevron turns. */
function Chevron({ open, label, onPress }: { open: boolean; label: string; onPress(): void }) {
  const turn = useRef(new Animated.Value(open ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion()) {
      turn.setValue(open ? 1 : 0);
      return;
    }
    Animated.timing(turn, { toValue: open ? 1 : 0, duration: MOTION.turn, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER }).start();
  }, [open, turn]);
  return (
    <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={label} onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        width: CHEVRON_W, height: 44, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
        backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent',
      })}>
      <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
        <Ionicons name="chevron-down" size={18} color={open ? colors.text : colors.textDim} />
      </Animated.View>
    </Pressable>
  );
}

/** "Conserver" beside a deletion under way: urgent, so by the status that says it. */
function KeepButton({ title, disabled, onPress }: { title: string; disabled: boolean; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('member.myMedia.keep')} · ${title}`} disabled={disabled} onPress={onPress} hitSlop={8}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 3, paddingHorizontal: space.md - 2, borderRadius: pill(999),
        borderWidth: 1, borderColor: `${colors.accent}88`, backgroundColor: hovered || pressed ? `${colors.accent}26` : `${colors.accent}12`,
        opacity: disabled ? 0.45 : 1,
      })}>
      <Ionicons name="shield-checkmark-outline" size={13} color={colors.accent} />
      <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('member.myMedia.keep')}</Text>
    </Pressable>
  );
}

/** What needs the member's eye, and nothing otherwise: a deletion under way, an expiry within two weeks. */
function StatusLine({ items, title, rowKey, ctx, deletingSeasons = 0 }: {
  items: readonly MediaUsageDto[]; title: string; rowKey: string; ctx: RowContext; deletingSeasons?: number;
}) {
  const state = nodeState(items);
  if (state.flagged) {
    const left = countdownText(state.deletionAt, ctx.nowMs);
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: 4 }}>
        <Pill label={left ? t('member.myMedia.deletesIn', { time: left }) : t('member.myMedia.deletionImminent')} tone="danger" icon="trash-outline" />
        <KeepButton title={title} disabled={ctx.locked} onPress={() => ctx.act({ kind: 'keep', key: rowKey, ids: state.toKeep, title })} />
      </View>
    );
  }
  const expiry = soonestExpiry(items);
  const soon = expiryLevel(expiry, ctx.nowMs) === 'soon';
  if (!soon && !deletingSeasons) return null;
  const left = soon ? countdownText(new Date(expiry!).toISOString(), ctx.nowMs) : null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: 4 }}>
      {soon ? <Pill label={left ? t('member.myMedia.expiresIn', { time: left }) : t('member.myMedia.expiresSoon')} tone="gold" icon="hourglass-outline" /> : null}
      {deletingSeasons > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.danger }} />
          <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>{t('member.myMedia.seasonsDeleting', { count: deletingSeasons })}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** A row that opens its title in the library: the whole of it under the mouse or the finger, its title for the keyboard. */
function PressableRow({ href, children, compact = false }: { href: string | null; children: ReactNode; compact?: boolean }) {
  const router = useRouter();
  return (
    <Pressable accessible={false} tabIndex={-1} onPress={href ? () => router.push(href as never) : undefined}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: compact ? 52 : undefined,
        paddingVertical: compact ? 4 : space.sm, paddingLeft: space.sm, paddingRight: 0, borderRadius: radius.md,
        backgroundColor: href && pressed ? colors.surfaceHigh : href && hovered ? colors.surface : 'transparent',
        cursor: href ? 'pointer' : 'auto',
      } as object)}>
      {children}
    </Pressable>
  );
}

function TitleText({ title, href, size = font.body }: { title: string; href: string | null; size?: number }) {
  const text = (hovered: boolean) => (
    <Text numberOfLines={1} style={{ color: colors.text, fontSize: size, fontWeight: '600', textDecorationLine: hovered ? 'underline' : 'none' }}>{title}</Text>
  );
  if (!href) return text(false);
  return <LinkBox href={href as never} label={title} style={{ alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 4 }}>{({ hovered }) => text(hovered)}</LinkBox>;
}

/** A row's buttons: renew (when it can be) and delete; nothing while a deletion is under way (its "Conserver" is by its status). */
function rowActions({ key, title, state, ctx, renewable, film, deleteLabel }: {
  key: string; title: string; state: ReturnType<typeof nodeState>; ctx: RowContext; renewable: boolean; film: MediaUsageDto | null; deleteLabel: string;
}): (RowActionProps | null)[] {
  if (state.flagged) return [];
  const renew = t('member.myMedia.renew');
  return [
    renewable ? {
      icon: 'refresh', label: renew, accessibilityLabel: `${renew} · ${title}`, disabled: ctx.locked, blocked: ctx.over ? t('member.myMedia.renewBlocked') : null,
      onPress: () => ctx.act({ kind: 'renew', key, item: film, ids: state.toRenew, title }),
    } : null,
    {
      icon: 'trash-outline', label: deleteLabel, accessibilityLabel: `${deleteLabel} · ${title}`, danger: true, disabled: ctx.locked,
      onPress: () => ctx.act({ kind: 'delete', key, ids: state.toDelete, title }),
    },
  ];
}

const dim = () => ({ color: colors.textDim, fontSize: font.small, lineHeight: 18 }) as const;

/** A film, or a series with its seasons; `focused`: the row a notification led to (?focus=), outlined, a series open. */
export function TitleRow({ node, ctx, index, focused = false, rowRef }: { node: MediaNode; ctx: RowContext; index: number; focused?: boolean; rowRef?: RefObject<View | null> }) {
  const [open, setOpen] = useState(focused);
  const items = nodeItems(node);
  const state = nodeState(items);
  const title = nodeTitle(node);
  const itemId = nodeItemId(node);
  const href = itemId ? String(itemHref(itemId)) : null;
  const busy = ctx.busyKey === node.key;
  const series = node.kind === 'series' ? node : null;
  const film = node.kind === 'title' ? node.item : null;
  const renewable = state.toRenew.length > 0;
  const toggle = () => setOpen((o) => !o);
  const seasonsLabel = `${t(open ? 'member.myMedia.hideSeasons' : 'member.myMedia.showSeasons')} · ${title}`;
  return (
    <Appear delay={Math.min(index, 10) * 30}>
      <View role="listitem" aria-label={title} aria-busy={busy} ref={rowRef} collapsable={false}
        style={focused ? { borderRadius: radius.md, borderWidth: 2, borderColor: colors.accent, backgroundColor: `${colors.accent}14`, margin: -2 } : undefined}>
        <PressableRow href={href}>
          <TmdbImage path={nodePoster(node)} jellyfinItemId={itemId} kind="poster" width={POSTER.width} height={POSTER.height} rounded={6} />
          <View style={{ flex: 1, minWidth: 0, gap: 2, opacity: busy ? 0.55 : 1 }}>
            <TitleText title={title} href={href} />
            <Text numberOfLines={ctx.wide ? 1 : 2} style={dim()}>{nodeSubtitle(node, { withSize: !ctx.wide, nowMs: ctx.nowMs })}</Text>
            <StatusLine items={items} title={title} rowKey={node.key} ctx={ctx} deletingSeasons={series ? flaggedSeasons(series) : 0} />
          </View>
          {ctx.wide ? <SizeCell size={nodeSize(node)} quota={ctx.quota} /> : null}
          {series ? <Chevron open={open} label={seasonsLabel} onPress={toggle} /> : ctx.wide ? <View style={{ width: CHEVRON_W }} /> : null}
          <RowActions slots={ctx.wide ? ACTION_SLOTS : null} busy={busy} busyLabel={t('member.myMedia.busy')}
            actions={rowActions({ key: node.key, title, state, ctx, renewable, film, deleteLabel: t(series ? 'member.myMedia.deleteSeries' : 'member.myMedia.requestDeletion') })} />
        </PressableRow>
        {series && open ? (
          <Appear>
            <View role="list" aria-label={t('member.myMedia.seasonsOf', { title })}
              style={{ marginLeft: ctx.wide ? TEXT_LEFT : space.xl, borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: space.xs, marginBottom: space.sm }}>
              {series.seasons.map((s) => <SeasonRow key={s.number} season={s} series={series} ctx={ctx} />)}
            </View>
          </Appear>
        ) : null}
      </View>
    </Appear>
  );
}

/** A season of a series (or "Toute la série"), with its episodes. */
function SeasonRow({ season, series, ctx }: { season: MediaSeason; series: Extract<MediaNode, { kind: 'series' }>; ctx: RowContext }) {
  const [open, setOpen] = useState(false);
  const key = `${series.key}:s${season.number}`;
  const whole = season.number < 0;
  const name = whole ? t('member.myMedia.wholeSeries') : t('member.myMedia.season', { n: season.number });
  const title = `${series.title} · ${name}`;
  const state = nodeState(season.items);
  const busy = ctx.busyKey === key;
  const episodes = season.episodes.length > 0;
  const renewable = state.toRenew.length > 0;
  const toggle = () => setOpen((o) => !o);
  const episodesLabel = `${t(open ? 'member.myMedia.hideEpisodes' : 'member.myMedia.showEpisodes')} · ${name}`;
  return (
    <View role="listitem" aria-label={title} aria-busy={busy}>
      <PressableRow href={null} compact>
        <View style={{ flex: 1, minWidth: 0, gap: 1, paddingVertical: 4, opacity: busy ? 0.55 : 1 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>{name}</Text>
          <Text numberOfLines={ctx.wide ? 1 : 2} style={{ ...dim(), fontSize: 12, lineHeight: 16 }}>{seasonSubtitle(season, { withSize: !ctx.wide, nowMs: ctx.nowMs })}</Text>
          <StatusLine items={season.items} title={title} rowKey={key} ctx={ctx} />
        </View>
        {ctx.wide ? <SizeCell size={season.sizeBytes} quota={ctx.quota} /> : null}
        {episodes ? <Chevron open={open} label={episodesLabel} onPress={toggle} /> : ctx.wide ? <View style={{ width: CHEVRON_W }} /> : null}
        <RowActions slots={ctx.wide ? ACTION_SLOTS : null} busy={busy} busyLabel={t('member.myMedia.busy')}
          actions={rowActions({ key, title, state, ctx, renewable, film: null, deleteLabel: t(whole ? 'member.myMedia.deleteSeries' : 'member.myMedia.deleteSeason') })} />
      </PressableRow>
      {episodes && open ? (
        <Appear>
          <View role="list" aria-label={t('member.myMedia.episodesOf', { title })} style={{ marginLeft: space.lg, paddingBottom: space.xs }}>
            {season.episodes.map((e) => {
              // A saga's part (lib/sagas.ts): « Partie 2 ».
              const part = requestPart(e.TmdbId, e.Season, e.Episode);
              const label = part ? t('catalog.card.part', { n: part }) : t('member.myMedia.episode', { n: e.Episode ?? 0 });
              return (
              <View key={e.RequestId} role="listitem" aria-label={label}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 30, paddingLeft: space.sm, paddingRight: 0 }}>
                <Text style={{ color: colors.text, fontSize: font.small }}>{label}</Text>
                <Text numberOfLines={1} style={{ flex: 1, color: colors.textDim, fontSize: 12 }}>
                  {joinLine([ctx.wide ? null : formatBytes(e.SizeBytes || 0), ownersText(e.OwnerCount, 'm')].filter((p): p is string => !!p))}
                </Text>
                {ctx.wide ? <SizeCell size={e.SizeBytes || 0} quota={ctx.quota} small /> : null}
                {ctx.wide ? <View style={{ width: CHEVRON_W + space.md + ACTIONS_W }} /> : null}
              </View>
              );
            })}
            <Text style={{ color: colors.textDim, fontSize: 12, fontStyle: 'italic', paddingLeft: space.sm, paddingTop: 2 }}>{t('member.myMedia.episodesInfo')}</Text>
          </View>
        </Appear>
      ) : null}
    </View>
  );
}

/** The list's shape while it loads. */
export function RowsSkeleton({ wide, label }: { wide: boolean; label: string }) {
  return (
    <Pulse label={label}>
      <View style={{ gap: 2, marginHorizontal: -space.sm }}>
        {[0.62, 0.45, 0.7, 0.38, 0.55].map((w, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingLeft: space.sm, paddingRight: 0 }}>
            <Bone width={POSTER.width} height={POSTER.height} rounded={6} />
            <View style={{ flex: 1, gap: 8 }}>
              <Bone width={`${Math.round(w * 100)}%`} height={14} />
              <Bone width={`${Math.round((w + 0.15) * 70)}%`} height={11} />
            </View>
            {wide ? <View style={{ width: SIZE_W, alignItems: 'flex-end' }}><Bone width={56} height={14} /></View> : null}
            <View style={{ width: wide ? CHEVRON_W + space.md + ACTIONS_W : ACTIONS_W }} />
          </View>
        ))}
      </View>
    </Pulse>
  );
}
