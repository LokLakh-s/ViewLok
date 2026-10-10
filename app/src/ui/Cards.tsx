// Cards for titles: a poster (2:3) or a wide picture (16:9), its name under it, and
// what the member did with it. A poster card takes its picture's shape (29/10/2026): square, or wide over two columns
// of its grid (posterShape: a YouTube documentary, an audiobook's cover), never its middle cut out - a progress bar, "seen", episodes left. Each card is a
// real link (<a href> on the web): keyboard, middle click, "open in a new tab". On a computer, a title's card
// shows jellyfin-web's buttons under the mouse (CardHover.tsx: Lire, Vu, J'aime, "…"); elsewhere a wide card
// may carry a "…" over its picture, beside the link (never inside it), for a few actions.
//
// In a grid with a scope (ui/selection/GridScope.tsx, 20/10/2026): while selecting, a card is a box to tick (a press
// ticks it instead of opening the title); otherwise its "…" has the grid's entries too (« Sélectionner », « Tout lire à
// partir d'ici »…).

import type { ReactNode } from 'react';
import { Text, View, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { progressPercent } from '@/lib/format';
import type { BaseItem } from '@/lib/jellyfin/types';
import { posterShape, shapeHeight, type ImageRef, type PosterShape } from '@/lib/jellyfin/urls';
import { CardHover, hasCardButtons } from './CardHover';
import { useCanHover } from './hover';
import { ItemImage } from './ItemImage';
import { useGridGap } from './layout';
import type { IconName, PressState } from './kit';
import { LinkBox } from './LinkBox';
import { Menu, MenuItem, useMenu } from './Menu';
import { useGridScope } from './selection/GridScope';
import { colors, font, radius, space } from './theme';

export function ProgressBar({ percent, height = 4 }: { percent: number; height?: number }) {
  return (
    <View style={{ height, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: height / 2, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(2, Math.min(100, percent))}%`, height, backgroundColor: colors.accent }} />
    </View>
  );
}

/** Seen, or how many episodes are left: a small badge in the corner. */
function Badge({ item }: { item: BaseItem }) {
  const unplayed = item.UserData?.UnplayedItemCount;
  if (item.Type === 'Series' && unplayed) {
    return (
      <View style={{ position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: '800' }}>{unplayed}</Text>
      </View>
    );
  }
  if (item.UserData?.Played) {
    return (
      <View style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="checkmark" size={16} color={colors.accent} />
      </View>
    );
  }
  return null;
}

/** What a screen reader says beyond the title: seen, progress, episodes left. */
function stateLabel(item: BaseItem): string | null {
  const percent = progressPercent(item);
  if (percent !== null) return t('browse.card.progress', { percent: Math.round(percent) });
  const unplayed = item.UserData?.UnplayedItemCount;
  if (item.Type === 'Series' && unplayed) return t('browse.card.unwatched', { count: unplayed });
  if (item.UserData?.Played) return t('browse.card.watched');
  return null;
}

/** A card being selected: ticked or not (a press ticks it). */
interface Ticking {
  checked: boolean;
  onToggle(): void;
}

function CardLink({ href, width, label, still, ticking, children }: {
  href: Href; width: number; label: string;
  /** The card grows by itself under the mouse; not when CardHover grows it with its buttons. */
  still?: boolean;
  /** While selecting: a box to tick, not a link. */
  ticking?: Ticking;
  children: ReactNode;
}) {
  if (ticking) {
    return (
      <Pressable role="checkbox" aria-checked={ticking.checked} accessibilityLabel={t('lists.selection.check', { title: label })} onPress={ticking.onToggle}
        style={({ hovered }: PressState) => ({ width, gap: space.xs, borderRadius: radius.sm, opacity: hovered ? 0.92 : 1 } as ViewStyle)}>
        {children}
        <View pointerEvents="none" style={{ position: 'absolute', top: 6, left: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
          backgroundColor: ticking.checked ? colors.accent : 'rgba(0,0,0,0.55)', borderWidth: 2, borderColor: ticking.checked ? colors.accent : 'rgba(255,255,255,0.85)' }}>
          {ticking.checked ? <Ionicons name="checkmark" size={18} color={colors.accentText} /> : null}
        </View>
        {ticking.checked ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: -3, left: -3, right: -3, bottom: -3, borderRadius: radius.sm + 3, borderWidth: 3, borderColor: colors.accent }} />
        ) : null}
      </Pressable>
    );
  }
  return (
    <LinkBox href={href} label={label}
      style={{ width, gap: space.xs, borderRadius: radius.sm, transitionDuration: '150ms' } as ViewStyle}
      hoverStyle={still ? undefined : { transform: [{ scale: 1.03 }] }}>
      {children}
    </LinkBox>
  );
}

interface PosterProps {
  item: BaseItem; href: Href; image: ImageRef | null; title?: string; subtitle?: string | null;
  /** A column's width, a poster's: a wide picture's card spans two and the grid's gap (useGridGap). */
  width: number;
  /** After "Vu" or « J'aime » on its buttons. */
  onChanged?(): void;
}

export function PosterCard(props: PosterProps) {
  const canHover = useCanHover();
  const scope = useGridScope();
  const gap = useGridGap();
  const shape = posterShape(props.item, props.image);
  // `width` is a column's: a wide picture takes two, and the space between them.
  const sized = { ...props, shape, width: shape === 'wide' ? props.width * 2 + gap : props.width };
  if (scope?.selecting) return <PosterBody {...sized} ticking={{ checked: scope.isSelected(props.item.Id), onToggle: () => scope.toggle(props.item) }} />;
  if (!canHover || !hasCardButtons(props.item)) return <PosterBody {...sized} />;
  const name = props.title ?? props.item.Name ?? '';
  return (
    <CardHover item={props.item} title={name} width={sized.width} imageHeight={shapeHeight(shape, sized.width)} onChanged={props.onChanged}
      extra={scope?.cardActions(props.item)}>
      {({ item }) => <PosterBody {...sized} item={item} still />}
    </CardHover>
  );
}

function PosterBody({ item, href, width, shape, image, title, subtitle, still, ticking }: PosterProps & { shape: PosterShape; still?: boolean; ticking?: Ticking }) {
  const height = shapeHeight(shape, width);
  const percent = progressPercent(item);
  const name = title ?? item.Name ?? '';
  const label = [name, subtitle, stateLabel(item)].filter(Boolean).join(', ');
  return (
    <CardLink href={href} width={width} label={label} still={still} ticking={ticking}>
      <View>
        <ItemImage image={image} width={width} height={height} title={name} />
        <Badge item={item} />
        {percent !== null && <View style={{ position: 'absolute', left: 6, right: 6, bottom: 6 }}><ProgressBar percent={percent} /></View>}
      </View>
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{name}</Text>
      {subtitle ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: 12 }}>{subtitle}</Text> : null}
    </CardLink>
  );
}

/** An action of a card's "…". */
export interface CardAction {
  icon: IconName;
  label: string;
  onPress(): void;
}

/** The "…" over a card's picture (top right), and its menu. */
function CardActions({ title, actions }: { title: string; actions: readonly CardAction[] }) {
  const menu = useMenu();
  return (
    <>
      <View style={{ position: 'absolute', top: 6, right: 6 }}>
        <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={t('browse.card.more', { title })} aria-haspopup="menu"
          aria-expanded={menu.open} onPress={menu.show}
          style={({ pressed, hovered }: PressState) => ({
            width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
            backgroundColor: pressed || hovered ? 'rgba(0,0,0,0.85)' : 'rgba(0,0,0,0.55)',
          })}>
          <Ionicons name="ellipsis-horizontal" size={18} color="#fff" />
        </Pressable>
      </View>
      <Menu open={menu.open} anchor={menu.anchor} label={title} title={title} onClose={menu.hide}>
        {actions.map((a) => <MenuItem key={a.label} icon={a.icon} label={a.label} onPress={() => { menu.hide(); a.onPress(); }} />)}
      </Menu>
    </>
  );
}

interface WideProps {
  item: BaseItem; href: Href; width: number; image: ImageRef | null; title: string; subtitle?: string | null;
  /** A "…" over the picture with these actions (Reprendre, À suivre: "Retirer…"); in its buttons' "…" on a computer. */
  actions?: readonly CardAction[];
  /** After "Vu" or « J'aime » on its buttons. */
  onChanged?(): void;
  /** After "Vu" or "Non vu" on its buttons: seen now or not. */
  onPlayed?(played: boolean): void;
}

export function WideCard(props: WideProps) {
  const canHover = useCanHover();
  const scope = useGridScope();
  if (scope?.selecting) return <WideBody {...props} actions={undefined} ticking={{ checked: scope.isSelected(props.item.Id), onToggle: () => scope.toggle(props.item) }} />;
  if (!canHover || !hasCardButtons(props.item)) return <WideBody {...props} />;
  return (
    <CardHover item={props.item} title={props.title} width={props.width} imageHeight={Math.round((props.width * 9) / 16)}
      extra={[...(scope?.cardActions(props.item) ?? []), ...(props.actions ?? [])]} onChanged={props.onChanged} onPlayed={props.onPlayed}>
      {({ item }) => <WideBody {...props} item={item} actions={undefined} still />}
    </CardHover>
  );
}

function WideBody({ item, href, width, image, title, subtitle, actions, still, ticking }: WideProps & { still?: boolean; ticking?: Ticking }) {
  const height = Math.round((width * 9) / 16);
  const percent = progressPercent(item);
  const label = [title, subtitle, stateLabel(item)].filter(Boolean).join(', ');
  const card = (
    <CardLink href={href} width={width} label={label} still={still} ticking={ticking}>
      <View>
        <ItemImage image={image} width={width} height={height} title={title} />
        {item.UserData?.Played && percent === null && (still || !actions?.length) && <Badge item={item} />}
        {percent !== null && <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}><ProgressBar percent={percent} /></View>}
      </View>
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{title}</Text>
      {subtitle ? <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: 12 }}>{subtitle}</Text> : null}
    </CardLink>
  );
  if (!actions?.length) return card;
  return (
    <View style={{ width }}>
      {card}
      <CardActions title={title} actions={actions} />
    </View>
  );
}
