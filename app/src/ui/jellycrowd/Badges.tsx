// Small status marks of the catalogue: a pill (a request's status, a download, "Bloqué"),
// and the line under a card (available, requested and how far, requestable).

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { CardState, StatusLabel } from '@/lib/jellycrowd/status';
import type { IconName } from '../kit';
import { colors, font, pill, space, themed } from '../theme';

export type Tone = 'accent' | 'gold' | 'danger' | 'neutral' | 'info';

const TONES: Record<Tone, { fg: string; bg: string; border: string }> = themed(() => ({
  accent: { fg: colors.accent, bg: `${colors.accent}1f`, border: `${colors.accent}66` },
  gold: { fg: colors.gold, bg: `${colors.gold}1a`, border: `${colors.gold}66` },
  danger: { fg: colors.danger, bg: `${colors.danger}1a`, border: `${colors.danger}66` },
  info: { fg: colors.info, bg: `${colors.info}1a`, border: `${colors.info}55` },
  neutral: { fg: colors.textDim, bg: colors.surfaceHigh, border: colors.border },
}));

export const STATUS_TONE: Record<StatusLabel, Tone> = {
  pending: 'gold',
  held: 'gold',
  heldSpace: 'gold',
  approved: 'info',
  available: 'accent',
  denied: 'danger',
};

const STATUS_ICON: Record<StatusLabel, IconName> = {
  pending: 'time-outline',
  held: 'pause-circle-outline',
  heldSpace: 'pause-circle-outline',
  approved: 'checkmark-circle-outline',
  available: 'checkmark-done',
  denied: 'close-circle-outline',
};

export const statusText = (s: StatusLabel) => t(`catalog.status.${s}`);

export function Pill({ label, tone, icon, hint }: { label: string; tone: Tone; icon?: IconName; hint?: string | null }) {
  const c = TONES[tone];
  return (
    <View accessibilityLabel={hint ? `${label} : ${hint}` : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: 3, paddingHorizontal: space.sm,
        borderRadius: pill(999), borderWidth: 1, borderColor: c.border, backgroundColor: c.bg }}>
      {icon && <Ionicons name={icon} size={13} color={c.fg} />}
      {/* A long one (a download's figures on a phone) wraps inside the pill rather than out of its card. */}
      <Text style={{ flexShrink: 1, color: c.fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status, hint }: { status: StatusLabel; hint?: string | null }) {
  return <Pill label={statusText(status)} tone={STATUS_TONE[status]} icon={STATUS_ICON[status]} hint={hint} />;
}

/** The words of a card's state (also its accessible description). */
export function cardStateText(state: CardState): string | null {
  switch (state.kind) {
    case 'available': return t('catalog.card.available');
    case 'requested': return t('catalog.card.requested', { status: statusText(state.status).toLowerCase() });
    case 'requestable': return t('catalog.card.requestable');
    default: return null;
  }
}

/** The line under a card's title: an icon and the state, in its colour. */
export function CardStateLine({ state }: { state: CardState }) {
  const text = cardStateText(state);
  if (!text) return null;
  const [icon, color]: [IconName, string] = state.kind === 'available'
    ? ['checkmark-circle', colors.accent]
    : state.kind === 'requested'
      ? [STATUS_ICON[state.status], TONES[STATUS_TONE[state.status]].fg]
      : ['add-circle-outline', colors.textDim];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name={icon} size={13} color={color} />
      <Text numberOfLines={1} style={{ flex: 1, color, fontSize: 12, fontWeight: state.kind === 'requestable' ? '500' : '700' }}>{text}</Text>
    </View>
  );
}

/** The corner mark on the picture of a title already in the library. */
export function AvailableMark() {
  return (
    <View style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.accent,
      alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="checkmark" size={16} color={colors.accentText} />
    </View>
  );
}

export const smallText = () => ({ color: colors.textDim, fontSize: font.small }) as const;
