// The home in edit mode (asked 26/10/2026: a pencil at the top right of the home, on a phone and on a computer): the
// sections shown, one compact row each, dragged by their handle where the member wants them (up and down buttons for a
// keyboard or a screen reader), hidden by their eye; « Ajouter une section » offers the hidden ones. Each change is
// saved at once (lib/homeLayout.ts), as on « Personnaliser l'accueil », still there for the rest (back to the
// original home).

import { useRef, useState } from 'react';
import { PanResponder, Text, View, useWindowDimensions } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { placeSection, sectionListed, setSectionShown, type HomeLayout, type HomeSection, type RowsAccess } from '@/lib/homeLayout';
import { Button, type PressState } from '../kit';
import { LinkBox } from '../LinkBox';
import { Menu, MenuItem, useMenu } from '../Menu';
import { colors, font, radius, space } from '../theme';
import { sectionHint, sectionIcon, sectionTitle } from './sections';

/** A row's height and the gap under it: what a drag counts in. */
const ROW = 60;
const GAP = space.sm;
const STEP = ROW + GAP;

function SmallButton({ icon, label, disabled = false, height = 36, onPress }: {
  icon: 'chevron-up' | 'chevron-down' | 'eye-off-outline'; label: string; disabled?: boolean; height?: number; onPress(): void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} aria-disabled={disabled} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ hovered, pressed }: PressState) => ({ width: 36, height, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
        backgroundColor: !disabled && (hovered || pressed) ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={icon} size={20} color={disabled ? colors.border : colors.text} />
    </Pressable>
  );
}

function EditRow({ section, index, count, dragging, offset, onGrab, onDrag, onDrop, onMove, onHide }: {
  section: HomeSection;
  index: number;
  count: number;
  dragging: boolean;
  /** How far the row is dragged from its place, while it is. */
  offset: number;
  onGrab(): void;
  onDrag(dy: number): void;
  onDrop(): void;
  onMove(delta: -1 | 1): void;
  onHide(): void;
}) {
  const name = sectionTitle(section);
  // A phone: the arrows one above the other, the title on two lines (no room for the hint).
  const narrow = useWindowDimensions().width < 560;
  // The handlers read the latest props through a ref: the responder is made once.
  const live = useRef({ onGrab, onDrag, onDrop });
  live.current = { onGrab, onDrag, onDrop };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => live.current.onGrab(),
    onPanResponderMove: (_e, g) => live.current.onDrag(g.dy),
    onPanResponderRelease: () => live.current.onDrop(),
    onPanResponderTerminate: () => live.current.onDrop(),
  })).current;
  return (
    <View role="listitem" aria-label={name}
      style={{ height: ROW, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingRight: space.xs, borderRadius: radius.md,
        backgroundColor: dragging ? colors.surfaceHigh : colors.surface, borderWidth: 1, borderColor: dragging ? colors.accent : colors.border,
        transform: [{ translateY: offset }], zIndex: dragging ? 2 : 0, ...(dragging ? { boxShadow: '0 8px 24px rgba(0,0,0,0.35)' } : null) } as object}>
      <View {...pan.panHandlers} aria-hidden testID={`home-drag-${section.id}`}
        style={{ width: 40, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none' } as object}>
        <Ionicons name="reorder-three" size={24} color={colors.textDim} />
      </View>
      {narrow ? null : <Ionicons name={sectionIcon(section)} size={18} color={colors.accent} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={narrow ? 2 : 1} style={{ color: colors.text, fontSize: narrow ? font.small + 1 : font.body, fontWeight: '700' }}>{name}</Text>
        {narrow ? null : <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: 12 }}>{sectionHint(section)}</Text>}
      </View>
      <View style={{ flexDirection: narrow ? 'column' : 'row' }}>
        <SmallButton icon="chevron-up" label={t('homeLayout.up', { name })} disabled={index === 0} height={narrow ? 28 : 36} onPress={() => onMove(-1)} />
        <SmallButton icon="chevron-down" label={t('homeLayout.down', { name })} disabled={index === count - 1} height={narrow ? 28 : 36} onPress={() => onMove(1)} />
      </View>
      <SmallButton icon="eye-off-outline" label={t('homeLayout.edit.hide', { name })} onPress={onHide} />
    </View>
  );
}

export function HomeEditor({ sections, layout, access, gutter, onSave, onDone }: {
  /** Every section the member can arrange. */
  sections: readonly HomeSection[];
  /** The member's layout, fitted to them. */
  layout: HomeLayout;
  access: RowsAccess;
  gutter: number;
  onSave(layout: HomeLayout): void;
  onDone(): void;
}) {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const listed = layout.order.map((id) => byId.get(id)).filter((s): s is HomeSection => !!s && sectionListed(s, access));
  const hiddenIds = new Set(layout.hidden);
  const shown = listed.filter((s) => !hiddenIds.has(s.id));
  const hidden = listed.filter((s) => hiddenIds.has(s.id));
  const shownIds = shown.map((s) => s.id);
  const add = useMenu();
  const [said, setSaid] = useState('');
  // The row being dragged: its id, where it started, how far it went.
  const [drag, setDragState] = useState<{ id: string; from: number; dy: number } | null>(null);
  const dragRef = useRef(drag);
  const setDrag = (d: typeof drag) => { dragRef.current = d; setDragState(d); };

  const place = (id: string, to: number) => {
    const next = placeSection(layout, id, to, shownIds);
    onSave(next);
    setSaid(t('homeLayout.moved', { name: sectionTitle(byId.get(id)!), position: Math.min(to, shownIds.length - 1) + 1, count: shownIds.length }));
  };
  // While dragging, the others make room: the row's place now, counted from how far it went.
  const target = drag ? Math.max(0, Math.min(shownIds.length - 1, drag.from + Math.round(drag.dy / STEP))) : -1;
  const offsetOf = (i: number, id: string) => {
    if (!drag) return 0;
    if (id === drag.id) return drag.dy;
    if (drag.from < target && i > drag.from && i <= target) return -STEP;
    if (drag.from > target && i < drag.from && i >= target) return STEP;
    return 0;
  };

  return (
    <View style={{ paddingHorizontal: gutter, gap: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title, fontWeight: '800' }}>{t('homeLayout.edit.title')}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('homeLayout.edit.intro')}</Text>
        </View>
        <Button title={t('homeLayout.edit.done')} icon="checkmark" onPress={onDone} />
      </View>
      <View role="list" aria-label={t('homeLayout.list')} style={{ gap: GAP, maxWidth: 720 }}>
        {shown.map((s, i) => (
          <EditRow key={s.id} section={s} index={i} count={shown.length} dragging={drag?.id === s.id} offset={offsetOf(i, s.id)}
            onGrab={() => setDrag({ id: s.id, from: i, dy: 0 })}
            onDrag={(dy) => { const d = dragRef.current; if (d?.id === s.id) setDrag({ ...d, dy }); }}
            onDrop={() => {
              const d = dragRef.current;
              setDrag(null);
              if (d?.id !== s.id) return;
              const to = Math.max(0, Math.min(shownIds.length - 1, d.from + Math.round(d.dy / STEP)));
              if (to !== d.from) place(s.id, to);
            }}
            onMove={(delta) => place(s.id, i + delta)}
            onHide={() => {
              onSave(setSectionShown(layout, s.id, false));
              setSaid(t('homeLayout.hiddenNow', { name: sectionTitle(s) }));
            }} />
        ))}
        {!shown.length ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('homeLayout.empty.body')}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        {hidden.length ? (
          <View ref={add.trigger} collapsable={false}>
            <Button title={t('homeLayout.edit.add')} icon="add" kind="secondary" onPress={add.show} />
          </View>
        ) : null}
        <LinkBox href={'/home-layout' as Href} style={{ paddingVertical: space.xs, paddingHorizontal: space.sm, borderRadius: radius.sm }}
          hoverStyle={{ backgroundColor: colors.surface }}>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('homeLayout.edit.more')}</Text>
        </LinkBox>
      </View>
      <Menu open={add.open} anchor={add.anchor} label={t('homeLayout.edit.add')} title={t('homeLayout.edit.add')} onClose={add.hide}>
        {hidden.map((s) => (
          <MenuItem key={s.id} icon={sectionIcon(s)} label={sectionTitle(s)} hint={sectionHint(s)} onPress={() => {
            add.hide();
            // Shown at the end of the home, where the member sees it come.
            const shownNow = setSectionShown(layout, s.id, true);
            onSave(placeSection(shownNow, s.id, shownIds.length, [...shownIds, s.id]));
            setSaid(t('homeLayout.shownNow', { name: sectionTitle(s) }));
          }} />
        ))}
      </Menu>
      <Text aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>{said}</Text>
    </View>
  );
}
