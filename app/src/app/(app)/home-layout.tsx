// "Personnaliser l'accueil" (as a music app's home-layout): the home's sections in the member's
// order, each with its hint and a switch; up and down; back to the original home. Every
// change is saved at once (lib/homeLayout.ts: shown at once, kept on this device, then on
// the account). The JellyCrowd rows are listed unless the catalogue is hidden from the
// member; out of order, they say so.

import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import {
  defaultLayout, homeSections, moveSection, normalize, sameLayout, sectionListed, setSectionShown, type HomeSection, type LibraryRef,
} from '@/lib/homeLayout';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useNav } from '@/ui/nav/NavState';
import { api, errorMessage, jellyfin } from '@/lib/jellyfin';
import { isVideoLibrary } from '@/lib/jellyfin/api';
import { useAsync } from '@/lib/useAsync';
import { useHomeLayout } from '@/lib/useHomeLayout';
import { SaveFailedNote } from '@/ui/home/SaveFailedNote';
import { sectionHint, sectionIcon, sectionTitle } from '@/ui/home/sections';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { Body, Button, ErrorBox, Loading, type PressState } from '@/ui/kit';
import { useGutter, useWide } from '@/ui/layout';
import { colors, font, pill, radius, space } from '@/ui/theme';

const HOME_HREF = '/' as Href;

/** The member's video libraries, and which they left out of "latest" in Jellyfin. */
async function loadLibraries(signal: AbortSignal): Promise<LibraryRef[]> {
  const [views, me] = await Promise.all([api.views(jellyfin, signal), api.me(jellyfin, signal).catch(() => null)]);
  const excluded = new Set(me?.Configuration?.LatestItemsExcludes ?? []);
  return views.Items.filter(isVideoLibrary).map((l) => ({ id: l.Id, name: l.Name ?? '', excluded: excluded.has(l.Id) }));
}

/** Read by screen readers only. */
const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as object;

type Handle = { focus?(): void } | null;

function MoveButton({ icon, label, disabled, onPress, handle }: {
  icon: 'chevron-up' | 'chevron-down';
  label: string;
  disabled: boolean;
  onPress(): void;
  handle(el: Handle): void;
}) {
  return (
    <Pressable ref={(el) => handle(el as Handle)} accessibilityRole="button" accessibilityLabel={label} aria-disabled={disabled} disabled={disabled}
      onPress={onPress} hitSlop={4}
      style={({ hovered, pressed }: PressState) => ({ width: 36, height: 30, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
        backgroundColor: !disabled && (hovered || pressed) ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={icon} size={20} color={disabled ? colors.border : colors.text} />
    </Pressable>
  );
}

/** On or off (role="switch"), big enough for a finger. */
function Switch({ value, label, onChange }: { value: boolean; label: string; onChange(v: boolean): void }) {
  return (
    <Pressable role="switch" aria-checked={value} accessibilityLabel={label} onPress={() => onChange(!value)} hitSlop={8}
      style={({ hovered }: PressState) => ({ padding: 6, borderRadius: pill(999), backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
      <View style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: value ? colors.accent : colors.border, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: value ? colors.accentText : colors.textDim }} />
      </View>
    </Pressable>
  );
}

function Entry({ section, shown, first, last, note, onMove, onShow, handles }: {
  section: HomeSection;
  shown: boolean;
  first: boolean;
  last: boolean;
  note: string | null;
  onMove(delta: -1 | 1): void;
  onShow(shown: boolean): void;
  handles: { up(el: Handle): void; down(el: Handle): void };
}) {
  const wide = useWide();
  const name = sectionTitle(section);
  const catalogue = section.kind === 'jellycrowd';
  return (
    <View role="listitem" aria-label={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: wide ? space.md : space.sm, paddingVertical: space.sm, paddingLeft: space.xs, paddingRight: space.sm,
        borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: shown ? colors.border : 'transparent' }}>
      <View style={{ gap: 2 }}>
        <MoveButton icon="chevron-up" label={t('homeLayout.up', { name })} disabled={first} onPress={() => onMove(-1)} handle={handles.up} />
        <MoveButton icon="chevron-down" label={t('homeLayout.down', { name })} disabled={last} onPress={() => onMove(1)} handle={handles.down} />
      </View>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, opacity: shown ? 1 : 0.55 }}>
        {wide && (
          <View style={{ width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
            backgroundColor: shown ? `${colors.accent}1f` : colors.surfaceHigh }}>
            <Ionicons name={sectionIcon(section)} size={20} color={shown ? colors.accent : colors.textDim} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: 2 }}>
            <Text style={{ flexShrink: 1, color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
            {catalogue && (
              <View style={{ paddingVertical: 1, paddingHorizontal: 6, borderRadius: pill(999), borderWidth: 1, borderColor: `${colors.gold}66`, backgroundColor: `${colors.gold}14` }}>
                <Text style={{ color: colors.gold, fontSize: 11, fontWeight: '700' }}>{t('homeLayout.catalogue')}</Text>
              </View>
            )}
          </View>
          <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{sectionHint(section)}</Text>
          {note ? <Text style={{ color: colors.gold, fontSize: 12, lineHeight: 16 }}>{note}</Text> : null}
        </View>
      </View>
      <Switch value={shown} label={t('homeLayout.show', { name })} onChange={onShow} />
    </View>
  );
}

export default function HomeLayoutScreen() {
  const gutter = useGutter();
  const layout = useHomeLayout();
  const { access } = useCatalogAccess();
  // « Tes amis regardent » is offered with friends only.
  const rowsAccess = { ...access, friends: useNav().rights.viewing === true };
  const libraries = useAsync(loadLibraries, []);
  const [said, setSaid] = useState('');
  // The buttons of each entry, to keep the focus on the one used once its entry has moved.
  const buttons = useRef(new Map<string, { up: Handle; down: Handle }>());
  const [refocus, setRefocus] = useState<{ id: string; dir: 'up' | 'down'; n: number } | null>(null);

  const sections = libraries.data ? homeSections(libraries.data) : null;
  const fitted = sections ? normalize(layout.saved, sections) : null;
  const byId = new Map((sections ?? []).map((s) => [s.id, s]));
  const listed = (fitted?.order ?? []).map((id) => byId.get(id)).filter((s): s is HomeSection => !!s && sectionListed(s, rowsAccess));
  const listedIds = listed.map((s) => s.id);

  useEffect(() => {
    if (!refocus) return;
    const b = buttons.current.get(refocus.id);
    const at = listedIds.indexOf(refocus.id);
    // At an end, its button is off: the other one takes the focus.
    const dir = refocus.dir === 'up' && at === 0 ? 'down' : refocus.dir === 'down' && at === listedIds.length - 1 ? 'up' : refocus.dir;
    b?.[dir]?.focus?.();
  }, [refocus]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sections || !fitted || !layout.ready) {
    return (
      <View style={{ padding: gutter }}>
        {libraries.error ? <ErrorBox message={errorMessage(libraries.error)} onRetry={libraries.reload} /> : <Loading />}
      </View>
    );
  }

  const hidden = new Set(fitted.hidden);
  const original = defaultLayout(sections);
  const move = (s: HomeSection, delta: -1 | 1) => {
    const next = moveSection(fitted, s.id, delta, listedIds);
    layout.save(next);
    const order = next.order.filter((id) => listedIds.includes(id));
    setSaid(t('homeLayout.moved', { name: sectionTitle(s), position: order.indexOf(s.id) + 1, count: order.length }));
    setRefocus((r) => ({ id: s.id, dir: delta < 0 ? 'up' : 'down', n: (r?.n ?? 0) + 1 }));
  };
  const show = (s: HomeSection, on: boolean) => {
    layout.save(setSectionShown(fitted, s.id, on));
    setSaid(t(on ? 'homeLayout.shownNow' : 'homeLayout.hiddenNow', { name: sectionTitle(s) }));
  };
  const reset = () => {
    layout.save(original);
    setSaid(t('homeLayout.resetDone'));
  };
  const noteFor = (s: HomeSection) => {
    if (s.kind === 'jellycrowd' && access.kind === 'unavailable') return t('homeLayout.catalogueDown');
    if (s.kind === 'latest' && libraries.data?.find((l) => l.id === s.library.id)?.excluded && hidden.has(s.id)) return t('homeLayout.excluded');
    return null;
  };

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.lg }}>
      <View style={{ gap: space.md, maxWidth: 720 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.hero, fontWeight: '800' }}>{t('homeLayout.title')}</Text>
          <ButtonLink href={HOME_HREF} kind="secondary" compact icon="home-outline" title={t('nav.home')} label={t('nav.home')} />
        </View>
        <Body dim>{t('homeLayout.intro')}</Body>
        <SaveFailedNote />
      </View>
      <View role="list" aria-label={t('homeLayout.list')} style={{ gap: space.sm, maxWidth: 720 }}>
        {listed.map((s, i) => {
          if (!buttons.current.has(s.id)) buttons.current.set(s.id, { up: null, down: null });
          const b = buttons.current.get(s.id)!;
          return (
            <Entry key={s.id} section={s} shown={!hidden.has(s.id)} first={i === 0} last={i === listed.length - 1} note={noteFor(s)}
              onMove={(d) => move(s, d)} onShow={(on) => show(s, on)}
              handles={{ up: (el) => { b.up = el; }, down: (el) => { b.down = el; } }} />
          );
        })}
      </View>
      <View style={{ alignItems: 'flex-start', maxWidth: 720 }}>
        <Button kind="secondary" icon="refresh" title={t('homeLayout.reset')} disabled={sameLayout(fitted, original)} onPress={reset} />
      </View>
      <View aria-live="polite" style={srOnly}><Text>{said}</Text></View>
    </ScrollView>
  );
}
