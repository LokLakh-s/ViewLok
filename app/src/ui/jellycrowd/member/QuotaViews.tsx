// The storage quota at a glance (lib/jellycrowd/myMediaView.ts for the figures): the large
// block at the top of "Mes médias", the compact one at the bottom of the sidebar and at the
// top of the phone's menus, and the thin ring around the avatar. The accent below 85 %, amber
// above, red once reached; the real size on disk, never an estimate. For an administrator,
// what requests in flight reserve follows the used part, said as an upper bound (members get
// 0 from the server).

import { createElement, useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { MOTION, reduceMotion } from '@/lib/motion';
import type { MediaNode } from '@/lib/jellycrowd/myMedia';
import { quotaCaption, quotaSentence, quotaSummary, type QuotaSummary, type QuotaTone } from '@/lib/jellycrowd/myMediaView';
import { brickQuotaLines } from '@/bricks/installed';
import { formatBytes, reservedPart, type ReservedPart } from '@/lib/jellycrowd/quota';
import type { QuotaInfo } from '@/lib/jellycrowd/types';
import type { PressState } from '../../kit';
import { useWide } from '../../layout';
import { Bone, Pulse } from '../../Skeleton';
import { colors, font, pill, radius, space, themed } from '../../theme';

export const toneColor = (tone: QuotaTone) => (tone === 'danger' ? colors.danger : tone === 'warn' ? colors.gold : colors.accent);

const tabular = { fontVariant: ['tabular-nums' as const] };

/** The reserved part of a bar: a light grey after the used part (as JellyCrowd draws it), whatever the tone. */
/** The reserved part's colour: the text's, faint. */
export const reservedColor = () => `${colors.text}4d`;

/**
 * A rounded bar that fills to its share, smoothly (at once when the reader asks for less
 * motion); then, for an administrator, the share reserved by requests in flight.
 */
export function QuotaBar({ s, height = 8, reserved = null }: { s: QuotaSummary; height?: number; reserved?: ReservedPart | null }) {
  const fill = useRef(new Animated.Value(reduceMotion() ? s.fill : 0)).current;
  useEffect(() => {
    if (reduceMotion()) {
      fill.setValue(s.fill);
      return;
    }
    const run = Animated.timing(fill, { toValue: s.fill, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [fill, s.fill]);
  const label = reserved && reserved.fill > 0
    ? t('parity.quota.reservedMeter', { percent: s.percent, size: formatBytes(reserved.bytes) })
    : t('catalog.quota.meter', { percent: s.percent });
  return (
    <View role="meter" aria-valuenow={s.percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}
      style={{ height, borderRadius: height / 2, backgroundColor: colors.surfaceHigh, overflow: 'hidden', flexDirection: 'row' }}>
      <Animated.View style={{
        height, borderRadius: height / 2, backgroundColor: toneColor(s.tone),
        width: fill.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }),
      }} />
      {reserved && reserved.fill > 0 ? (
        <View testID="quota-reserved" style={{ height, width: `${reserved.fill}%`, backgroundColor: reservedColor(),
          borderTopRightRadius: height / 2, borderBottomRightRadius: height / 2 }} />
      ) : null}
    </View>
  );
}

/** What the reserved part is ("Réservé : jusqu'à 30 Gio", with the swatch of its colour) and, with `hint`, that it is an upper estimate. */
export function ReservedLine({ reserved, hint = false }: { reserved: ReservedPart; hint?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
        <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: reservedColor() }} />
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600', ...tabular }}>{t('parity.quota.reserved', { size: formatBytes(reserved.bytes) })}</Text>
      </View>
      {hint ? <Text style={{ color: colors.textDim, fontSize: 12, lineHeight: 17 }}>{t('parity.quota.reservedHint')}</Text> : null}
    </View>
  );
}

function Overline({ children }: { children: ReactNode }) {
  return <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}>{children}</Text>;
}

/** "Quota plein" or "Quota illimité": a small pill beside the overline. */
function Badge({ text, tone }: { text: string; tone: 'danger' | 'neutral' }) {
  const fg = tone === 'danger' ? colors.danger : colors.textDim;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: pill(999),
      backgroundColor: tone === 'danger' ? `${colors.danger}1a` : colors.surfaceHigh }}>
      <Ionicons name={tone === 'danger' ? 'alert-circle' : 'infinite'} size={13} color={fg} />
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

/** The block at the top of "Mes médias": what is used, out of what, the bar, and one line of context. */
/** `fill`: as tall as its row (« Mes médias », beside the settings), its lines centred in it. */
export function QuotaCard({ quota, nodes, nowMs, fill = false, compact = false }: {
  quota: QuotaInfo; nodes: readonly MediaNode[]; nowMs: number; fill?: boolean;
  /** One line, the bar and the caption (« Mes médias », 26/10/2026: the quota is already in the sidebar). */
  compact?: boolean;
}) {
  const wide = useWide();
  const s = quotaSummary(quota);
  const reserved = reservedPart(quota, s.fill);
  if (compact) {
    return (
      <View role="region" aria-label={quotaSentence(s)} style={{ gap: space.xs + 2, flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: 2 }}>
          <Ionicons name="server-outline" size={15} color={colors.textDim} />
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '800', ...tabular }}>{formatBytes(s.usedBytes)}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small + 1 }}>
            {s.unlimited ? t('member.quota.used') : t('member.quota.of', { total: formatBytes(s.quotaBytes) })}
          </Text>
          {s.unlimited ? <Badge text={t('member.quota.unlimited')} tone="neutral" /> : s.ratio >= 1 ? <Badge text={t('catalog.quota.full')} tone="danger" /> : null}
          {!s.unlimited ? (
            <Text style={{ color: toneColor(s.tone), fontSize: font.small + 1, fontWeight: '800', ...tabular }}>{t('member.quota.percent', { percent: s.percent })}</Text>
          ) : null}
        </View>
        {!s.unlimited && <QuotaBar s={s} height={6} reserved={reserved} />}
        <Text style={{ color: colors.textDim, fontSize: 12, lineHeight: 16 }}>{quotaCaption(s, nodes, nowMs)}</Text>
        {brickQuotaLines.map(({ name, Line }) => <Line key={name} quota={quota} small />)}
        {reserved ? <ReservedLine reserved={reserved} /> : null}
      </View>
    );
  }
  const percent = !s.unlimited ? (
    <Text style={{ color: toneColor(s.tone), fontSize: wide ? 28 : 17, fontWeight: '800', ...tabular }}>{t('member.quota.percent', { percent: s.percent })}</Text>
  ) : null;
  return (
    <View role="region" aria-label={quotaSentence(s)}
      style={{ gap: space.md, padding: wide ? space.xl : space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
        ...(fill ? { flex: 1, justifyContent: 'center' as const } : null) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name="server-outline" size={15} color={colors.textDim} />
        <Overline>{t('member.quota.title')}</Overline>
        {s.unlimited ? <Badge text={t('member.quota.unlimited')} tone="neutral" /> : s.ratio >= 1 ? <Badge text={t('catalog.quota.full')} tone="danger" /> : null}
        <View style={{ flex: 1 }} />
        {!wide ? percent : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md }}>
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.sm }}>
          <Text style={{ color: colors.text, fontSize: wide ? 40 : 32, lineHeight: wide ? 46 : 38, fontWeight: '800', letterSpacing: -0.5, ...tabular }}>
            {formatBytes(s.usedBytes)}
          </Text>
          <Text style={{ color: colors.textDim, fontSize: wide ? 18 : 16, fontWeight: '500' }}>
            {s.unlimited ? t('member.quota.used') : t('member.quota.of', { total: formatBytes(s.quotaBytes) })}
          </Text>
        </View>
        {wide ? percent : null}
      </View>
      {!s.unlimited && <QuotaBar s={s} height={wide ? 10 : 8} reserved={reserved} />}
      <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{quotaCaption(s, nodes, nowMs)}</Text>
      {brickQuotaLines.map(({ name, Line }) => <Line key={name} quota={quota} small={false} />)}
      {reserved ? <ReservedLine reserved={reserved} hint /> : null}
    </View>
  );
}

/** The same block's shape while it loads. */
export function QuotaCardSkeleton() {
  const wide = useWide();
  return (
    <View style={{ gap: space.md, padding: wide ? space.xl : space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <Bone width={90} height={12} />
      <Bone width={wide ? 260 : 200} height={wide ? 40 : 32} rounded={6} />
      <Bone width="100%" height={wide ? 10 : 8} rounded={5} />
      <Bone width={wide ? 320 : 220} height={12} />
    </View>
  );
}

/** The compact block's name: the sentence (with what is reserved), and where it leads. */
export function quotaLinkLabel(quota: QuotaInfo): string {
  const s = quotaSummary(quota);
  const reserved = reservedPart(quota, s.fill);
  const sentence = [
    quotaSentence(s),
    reserved ? t('parity.quota.reservedSentence', { size: formatBytes(reserved.bytes) }) : null,
  ].filter(Boolean).join(', ');
  return t('member.quota.openMyMedia', { sentence });
}

/** The compact block's lines: the overline and the share, the bar, the figures, what is reserved (the menus, the sidebar). */
export function CompactQuota({ quota, size = 'menu' }: { quota: QuotaInfo; size?: 'menu' | 'sidebar' }) {
  const s = quotaSummary(quota);
  const small = size === 'sidebar';
  const reserved = reservedPart(quota, s.fill);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Overline>{t('member.quota.title')}</Overline>
        <View style={{ flex: 1 }} />
        {s.unlimited
          ? <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '700' }}>{t('member.quota.unlimited')}</Text>
          : <Text style={{ color: toneColor(s.tone), fontSize: font.small, fontWeight: '800', ...tabular }}>{t('member.quota.percent', { percent: s.percent })}</Text>}
      </View>
      {!s.unlimited && <QuotaBar s={s} height={6} reserved={reserved} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: small ? font.small : font.body, fontWeight: '700', ...tabular }}>
          {formatBytes(s.usedBytes)}
          <Text style={{ color: colors.textDim, fontWeight: '400' }}> {s.unlimited ? t('member.quota.used') : t('member.quota.of', { total: formatBytes(s.quotaBytes) })}</Text>
        </Text>
        <Ionicons name="chevron-forward" size={small ? 14 : 16} color={colors.textDim} />
      </View>
      {reserved ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
          <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: reservedColor() }} />
          <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.textDim, fontSize: 12, ...tabular }}>{t('parity.quota.reservedShort', { size: formatBytes(reserved.bytes) })}</Text>
        </View>
      ) : null}
    </>
  );
}

/** At the top of a menu: the bar and the figures, a way to "Mes médias". */
export function MenuQuota({ quota, onPress }: { quota: QuotaInfo; onPress(): void }) {
  return (
    <Pressable role="menuitem" aria-label={quotaLinkLabel(quota)} onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({ gap: space.sm, padding: space.md, borderRadius: radius.sm, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
      <CompactQuota quota={quota} />
    </Pressable>
  );
}

/**
 * A thin ring around the avatar, drawn to the share used (web: an SVG, the full sentence as
 * its tooltip); `ring` null draws nothing around it.
 */
export function QuotaRing({ ring, size, children }: { ring: (QuotaSummary & { label: string }) | null; size: number; children: ReactNode }) {
  if (!ring || Platform.OS !== 'web') return <>{children}</>;
  const stroke = 2.5;
  const gap = 1.5;
  const outer = size + 2 * (stroke + gap);
  const r = (outer - stroke) / 2;
  const length = 2 * Math.PI * r;
  const share = Math.min(1, ring.ratio);
  const svg = createElement('svg', {
    width: outer, height: outer, viewBox: `0 0 ${outer} ${outer}`, 'aria-hidden': true,
    style: { position: 'absolute', top: -(stroke + gap), left: -(stroke + gap), transform: 'rotate(-90deg)', pointerEvents: 'none', overflow: 'visible' },
  },
  createElement('circle', { cx: outer / 2, cy: outer / 2, r, fill: 'none', stroke: `${colors.textDim}40`, strokeWidth: stroke }),
  createElement('circle', {
    cx: outer / 2, cy: outer / 2, r, fill: 'none', stroke: toneColor(ring.tone), strokeWidth: stroke, strokeLinecap: 'round',
    strokeDasharray: `${Math.max(share * length, share > 0 ? 0.5 : 0)} ${length}`,
    style: reduceMotion() ? undefined : { transition: `stroke-dasharray ${MOTION.fade * 3}ms ease-out` },
  }));
  return createElement('div', {
    title: ring.label, 'data-quota-ring': ring.tone,
    style: { position: 'relative', width: size, height: size, display: 'flex' },
  }, svg, children);
}
