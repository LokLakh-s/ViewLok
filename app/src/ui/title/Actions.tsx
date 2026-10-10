// A title's action row (a music app's PlayButtons, for films): one primary pill ("Lecture",
// "Reprendre à 1:02:13", "Regarder", "Demander"), with a thin line when it resumes; then
// round buttons, each with its label under it, a tooltip for what needs saying, and an
// accessible name; then "…" for the rest (a music app's Menu: a popover on a computer, a
// sheet on a phone). On a phone the pill takes the whole width, the round buttons follow.
//
// Others add to the row with ActionIcon, and to the menu with MenuItem / MenuLink.

import { forwardRef, useId, useState, type ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { IconName, PressState } from '../kit';
import { ExternalLink } from '../jellycrowd/ExternalLink';
import { LinkBox } from '../LinkBox';
import { useWide } from '../layout';
import { Menu, useMenu } from '../Menu';
import { colors, font, overlay, pill, radius, space } from '../theme';

/** The row: the pill, then the round buttons (under the pill on a phone). */
export function ActionRow({ primary, children }: { primary?: ReactNode; children?: ReactNode }) {
  const wide = useWide();
  return (
    <View role="group" aria-label={t('title.actions.group')}
      style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch', flexWrap: wide ? 'wrap' : 'nowrap', gap: wide ? space.lg : space.md }}>
      {primary ? <View style={{ alignSelf: wide ? 'flex-start' : 'stretch' }}>{primary}</View> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: wide ? space.xs : 0, marginLeft: wide ? 0 : -space.sm }}>
        {children}
      </View>
    </View>
  );
}

function PillBody({ icon, label, progress, fg }: { icon: IconName; label: string; progress: number | null | undefined; fg: string }) {
  return (
    <View style={{ gap: 6, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name={icon} size={22} color={fg} />
        <Text numberOfLines={1} style={{ color: fg, fontSize: 16, fontWeight: '800', letterSpacing: 0.1 }}>{label}</Text>
      </View>
      {progress != null ? (
        <View aria-hidden style={{ alignSelf: 'stretch', height: 3, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.22)', overflow: 'hidden' }}>
          <View style={{ width: `${Math.max(3, Math.min(100, progress))}%`, height: 3, backgroundColor: fg }} />
        </View>
      ) : null}
    </View>
  );
}

const pillStyle = (o: { wide: boolean; hovered?: boolean; pressed?: boolean; disabled?: boolean; progress: boolean }) => ({
  minHeight: 52, minWidth: o.wide ? 168 : undefined, paddingHorizontal: space.xl + 4, paddingVertical: o.progress ? 9 : 14, borderRadius: pill(999),
  alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: colors.accent,
  opacity: o.disabled ? 0.45 : o.pressed ? 0.85 : 1,
  transform: [{ scale: o.pressed ? 0.98 : o.hovered && !o.disabled ? 1.02 : 1 }],
  boxShadow: o.disabled ? undefined : `0 8px 24px ${colors.accent}40`, transitionDuration: '140ms',
});

/** The main action: a button, or a link ("Regarder"). `progress`: how far it was watched (0–100). */
export function PrimaryPill({ label, icon = 'play', onPress, href, progress, disabled = false, accessibilityLabel }: {
  label: string;
  icon?: IconName;
  onPress?(): void;
  href?: Href;
  progress?: number | null;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const wide = useWide();
  const fg = colors.accentText;
  if (href) {
    return (
      <LinkBox href={href} label={accessibilityLabel ?? label} style={pillStyle({ wide, progress: progress != null }) as object}
        hoverStyle={{ transform: [{ scale: 1.02 }] }}>
        <PillBody icon={icon} label={label} progress={progress} fg={fg} />
      </LinkBox>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} disabled={disabled} onPress={onPress}
      style={({ hovered, pressed }: PressState) => pillStyle({ wide, hovered, pressed, disabled, progress: progress != null }) as object}>
      <PillBody icon={icon} label={label} progress={progress} fg={fg} />
    </Pressable>
  );
}

/** A quieter pill beside the primary one (a request's state, as a link to "Mes demandes"). */
export function SecondaryPill({ label, icon, href, accessibilityLabel, children }: {
  label?: string; icon?: IconName; href: Href; accessibilityLabel?: string; children?: ReactNode;
}) {
  return (
    <LinkBox href={href} label={accessibilityLabel}
      style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.xl,
        borderRadius: pill(999), borderWidth: 1, borderColor: overlay(0.22), backgroundColor: overlay(0.06) }}
      hoverStyle={{ backgroundColor: overlay(0.12) }}>
      {children}
      {label ? <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{label}</Text> : null}
      {icon ? <Ionicons name={icon} size={18} color={colors.textDim} /> : null}
    </LinkBox>
  );
}

export interface ActionIconProps {
  icon: IconName;
  /** Under the button. */
  label: string;
  /** The accessible name, when it says more than the label ("Marquer comme vu"). */
  accessibilityLabel?: string;
  onPress?(): void;
  /** A toggle's state (aria-pressed): "À voir", "Vu". */
  pressed?: boolean;
  /** Drawn in a colour of its own (on: the accent; "À voir": gold). */
  tint?: string | null;
  disabled?: boolean;
  /** A state, not an action ("Dans tes médias"): drawn whole, does nothing. */
  inert?: boolean;
  busy?: boolean;
  /** A tooltip under the mouse: what it does, or why it is off (anything a member must know is said elsewhere too). */
  hint?: string | null;
  /** It opens a menu ("…"). */
  menu?: { expanded: boolean };
}

/** A round button of the row, its label under it. */
export const ActionIcon = forwardRef<View, ActionIconProps>(function ActionIcon(
  { icon, label, accessibilityLabel, onPress, pressed, tint, disabled = false, inert = false, busy = false, hint, menu }, ref,
) {
  const wide = useWide();
  const hintId = useId();
  const [hovered, setHovered] = useState(false);
  const size = wide ? 48 : 44;
  const color = tint ?? colors.text;
  // The bubble: what was given, else the fuller name ("Marquer comme vu"); none over a menu's button.
  const tip = menu ? null : hint ?? (accessibilityLabel && accessibilityLabel !== label ? accessibilityLabel : null);
  return (
    <View style={{ width: wide ? 84 : 72, alignItems: 'center' }}>
      <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} aria-pressed={pressed}
        aria-describedby={tip && hovered ? hintId : undefined} aria-haspopup={menu ? 'menu' : undefined} aria-expanded={menu?.expanded}
        aria-busy={busy || undefined} disabled={disabled || busy || inert} onPress={onPress}
        onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        style={({ pressed: down }: PressState) => ({ alignItems: 'center', gap: 6, paddingVertical: 2, opacity: disabled ? 0.45 : 1, transform: [{ scale: down ? 0.95 : 1 }] })}>
        <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          borderWidth: 1.5, borderColor: tint ? `${tint}aa` : overlay(0.32),
          backgroundColor: hovered && !disabled ? overlay(0.16) : tint ? `${tint}1f` : overlay(0.07),
          transitionDuration: '140ms' } as object}>
          {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={wide ? 22 : 20} color={color} />}
        </View>
        <Text numberOfLines={2} style={{ color: tint ?? (hovered ? colors.text : colors.textDim), fontSize: wide ? 12 : 11, fontWeight: '600', textAlign: 'center', lineHeight: wide ? 15 : 14 }}>
          {label}
        </Text>
      </Pressable>
      {tip && hovered ? (
        <Text id={hintId} role="tooltip"
          style={{ position: 'absolute', bottom: '100%', marginBottom: space.sm, width: 'max-content', maxWidth: 240, left: '50%', transform: [{ translateX: '-50%' }], zIndex: 10,
            padding: space.sm + 2, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: colors.border,
            color: colors.text, fontSize: 12, lineHeight: 17, textAlign: 'center', pointerEvents: 'none', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' } as object}>
          {tip}
        </Text>
      ) : null}
    </View>
  );
});

/** "…": the row's other actions, in a music app's menu. `children` get `close` (call it before acting). */
export function MoreActions({ title, children }: { title: string; children(close: () => void): ReactNode }) {
  const menu = useMenu();
  return (
    <>
      <ActionIcon ref={menu.trigger} icon="ellipsis-horizontal" label={t('title.actions.more')} accessibilityLabel={t('title.actions.moreLabel', { title })}
        menu={{ expanded: menu.open }} onPress={menu.show} />
      <Menu open={menu.open} anchor={menu.anchor} label={title} title={title} onClose={menu.hide}>
        {children(menu.hide)}
      </Menu>
    </>
  );
}

/** A menu entry that leaves ViewLok (TMDB, IMDb): a real link, in a new tab. */
export function MenuLink({ href, icon, label, accessibilityLabel, onPick }: { href: string; icon: IconName; label: string; accessibilityLabel: string; onPick(): void }) {
  return (
    <ExternalLink href={href} role="menuitem" label={accessibilityLabel} onPress={onPick}
      style={({ hovered, pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingVertical: space.sm, paddingHorizontal: space.md,
        borderRadius: radius.sm, backgroundColor: hovered || pressed ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={icon} size={20} color={colors.text} />
      <Text style={{ flex: 1, color: colors.text, fontSize: font.body, fontWeight: '500' }}>{label}</Text>
      <Ionicons name="open-outline" size={14} color={colors.textDim} />
    </ExternalLink>
  );
}

/** A line under the row: a state, a reason (role alert when it blocks). */
export function ActionNote({ children, tone = 'dim' }: { children: ReactNode; tone?: 'dim' | 'alert' }) {
  return (
    <Text role={tone === 'alert' ? 'alert' : undefined} style={{ color: tone === 'alert' ? colors.danger : colors.textDim, fontSize: font.small, lineHeight: 19 }}>
      {children}
    </Text>
  );
}
