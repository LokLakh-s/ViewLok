// "Personne", in the library's filter panel (asked 15/10/2026): an actor, a director… whose films and series on
// ViewLok the grid then shows, whatever their part. Their name is typed; the server answers with those it knows among
// the titles this member may see (GET /Persons, lib/jellyfin/api.ts, personsQuery), each with their photo. One at a
// time: picking another replaces them. A title's credits lead here too (ui/item/LibraryTitle.tsx).

import { useEffect, useState } from 'react';
import { Image, Platform, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { jellyfinUrl } from '@/lib/config';
import { api, jellyfin } from '@/lib/jellyfin';
import { personsQuery } from '@/lib/jellyfin/api';
import type { BaseItem } from '@/lib/jellyfin/types';
import { imageUrl, personImage } from '@/lib/jellyfin/urls';
import { imagePixelRatio } from '@/lib/uiScale';
import type { PressState } from '../kit';
import { colors, font, radius, space } from '../theme';
import { Chip } from '../jellycrowd/filters/FilterBar';

const MIN_LENGTH = 2;
const DEBOUNCE_MS = 300;
const LIMIT = 8;
const PHOTO = 36;

function Photo({ person }: { person: BaseItem }) {
  const ref = personImage({ Id: person.Id, PrimaryImageTag: person.ImageTags?.Primary ?? null });
  const [failed, setFailed] = useState(false);
  const src = ref ? imageUrl(jellyfinUrl(), ref, { maxWidth: Math.round(PHOTO * imagePixelRatio()), quality: 90 }) : null;
  return (
    <View aria-hidden style={{ width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2, overflow: 'hidden', backgroundColor: colors.surfaceHigh,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}>
      {src && !failed
        ? <Image source={{ uri: src }} resizeMode="cover" onError={() => setFailed(true)} style={{ width: PHOTO, height: PHOTO }} />
        : <Text style={{ color: colors.textDim, fontSize: 14, fontWeight: '800' }}>{(person.Name ?? '?').slice(0, 1).toUpperCase()}</Text>}
    </View>
  );
}

type Found = { term: string; people: BaseItem[] | null; failed: boolean };

export function PersonPicker({ person, personName, onPick }: {
  /** The person chosen ('' = none) and their name. */
  person: string;
  personName: string;
  onPick(id: string, name: string): void;
}) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const term = text.trim();

  useEffect(() => {
    if (term.length < MIN_LENGTH) {
      setFound(null);
      return undefined;
    }
    const ask = new AbortController();
    const timer = setTimeout(() => {
      setFound({ term, people: null, failed: false });
      api.persons(jellyfin, personsQuery(term, LIMIT), ask.signal).then(
        (r) => setFound({ term, people: r.Items.filter((p) => p.Name), failed: false }),
        () => { if (!ask.signal.aborted) setFound({ term, people: [], failed: true }); },
      );
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); ask.abort(); };
  }, [term]);

  const people = found?.term === term ? found.people : null;
  return (
    <View style={{ gap: space.sm }}>
      {person ? (
        <View style={{ flexDirection: 'row' }}>
          <Chip chip={{ key: 'person', label: t('search.chips.person', { name: personName || '…' }), a11y: t('search.filters.personRemove', { name: personName }),
            leading: <View style={{ paddingLeft: 4 }}><Ionicons name="person-outline" size={14} color={colors.accent} /></View>, onRemove: () => onPick('', '') }} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: space.md,
        borderWidth: 1, borderColor: focused ? colors.accent : colors.border }}>
        <Ionicons name="search" size={16} color={colors.textDim} />
        <TextInput value={text} onChangeText={setText} accessibilityLabel={t('search.filters.personFind')}
          placeholder={t('search.filters.personPlaceholder')} placeholderTextColor={colors.textDim} autoCapitalize="none" autoCorrect={false}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          style={[{ flex: 1, color: colors.text, fontSize: font.small, paddingVertical: space.sm }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]} />
      </View>
      {term.length >= MIN_LENGTH && found?.term === term ? (
        people === null ? null : people.length ? (
          <View role="list" aria-label={t('search.filters.person')} style={{ gap: 2 }}>
            {people.map((p) => (
              <View key={p.Id} role="listitem">
                <Pressable accessibilityRole="button" accessibilityLabel={t('search.filters.personPick', { name: p.Name ?? '' })}
                  onPress={() => { onPick(p.Id, p.Name ?? ''); setText(''); }}
                  style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 4, paddingHorizontal: space.xs,
                    borderRadius: radius.sm, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
                  <Photo person={p} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.small, fontWeight: '600' }}>{p.Name}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(found.failed ? 'search.filters.personError' : 'search.filters.personNone')}</Text>
        )
      ) : null}
    </View>
  );
}
