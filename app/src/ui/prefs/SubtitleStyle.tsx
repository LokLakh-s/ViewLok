// "Style des sous-titres" in Réglages › Sous-titres (asked 21/10/2026; before, a list of menus in "Lecture sur cet
// appareil"): the member's style with a preview, each choice shown as it looks (a dot for a colour, "Aa" in each
// font and shadow, "A" at each size), the place as two sliders, back to ViewLok's style, and "Mon style partout" -
// the style replaces the one ASS and SSA files impose (lib/playback/ass.ts) instead of Jellyfin burning theirs in.
// This device's, as jellyfin-web keeps it (lib/playback/devicePrefs.ts); the player's menu changes the same.

import { useState } from 'react';
import { Platform, Text, View, type TextStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import {
  DEFAULT_LOOK, readDevicePrefs, subtitleBackground, subtitleGlyphCss, subtitlePlace, subtitleTextStyle, updateDevicePrefs,
  type DevicePlayerPrefs, type SubtitleLook,
} from '@/lib/playback/devicePrefs';
import { glyphLook, isDefaultLook, lookGroups, lookSliders, NO_SWATCH, type LookChoice, type LookGroup } from '@/lib/playback/subtitleLookChoices';
import { LevelSlider } from '../LevelSlider';
import { CheckField } from '../admin/settings/inputs';
import type { PressState } from '../kit';
import { colors, font, radius, space } from '../theme';

/** A sample of subtitles in a look: on the web with its CSS (fonts and shadows as the player draws them). */
function sample(look: SubtitleLook, size: number): TextStyle {
  return (Platform.OS === 'web' ? subtitleGlyphCss(look, size) : subtitleTextStyle(look, size)) as TextStyle;
}

/** A still of a film with a line of subtitles in this look, at its place. */
function Preview({ look }: { look: SubtitleLook }) {
  const place = subtitlePlace(look);
  return (
    <View aria-label={t('prefs.device.preview')} role="img"
      style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', padding: space.md,
        backgroundImage: 'radial-gradient(120% 80% at 70% 10%, #f2b56b 0%, #c4663c 22%, #4a2a3c 55%, #141820 100%)', backgroundColor: '#1b2733' } as object}>
      {/* A horizon and a sun, so that a colour or a shadow shows against light and dark alike. */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '38%', backgroundColor: '#0d1117', opacity: 0.85 }} />
      <View style={{ position: 'absolute', right: '18%', top: '16%', width: '14%', aspectRatio: 1, borderRadius: 999, backgroundColor: '#ffe3a8', opacity: 0.9 }} />
      <View style={{ flexGrow: place.above }} />
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flexGrow: place.left }} />
        <Text style={{ ...sample(look, 22), flexShrink: 1, textAlign: 'center', lineHeight: Math.round(22 * 1.35 * (look.size === 'normal' ? 1 : 1.1)),
          backgroundColor: subtitleBackground(look), paddingHorizontal: 10, paddingVertical: 2, borderRadius: 4 }}>
          {t('prefs.device.previewText')}
        </Text>
        <View style={{ flexGrow: place.right }} />
      </View>
      <View style={{ flexGrow: place.below }} />
    </View>
  );
}

/** The parts of the look: the players' menu's (lookGroups) and the weight. */
type Part = LookGroup['key'] | 'weight';

/** One choice: a dot of its colour, or a sample of its text, framed in the accent when it is the current one. */
function Tile({ choice, group, onPick }: { choice: LookChoice; group: Part; onPick(): void }) {
  const dot = choice.swatch !== undefined;
  return (
    <Pressable role="radio" aria-checked={choice.selected} accessibilityLabel={choice.label} onPress={onPick}
      {...({ title: choice.label } as object)}
      style={({ hovered, pressed }: PressState) => ({
        minWidth: dot ? 36 : 48, height: dot ? 36 : 48, paddingHorizontal: dot ? 0 : space.sm, borderRadius: dot ? 999 : radius.sm,
        alignItems: 'center', justifyContent: 'center', borderWidth: 2,
        borderColor: choice.selected ? colors.accent : hovered ? colors.textDim : 'transparent',
        backgroundColor: dot ? 'transparent' : group === 'color' || group === 'background' ? 'transparent' : '#2a3440',
        opacity: pressed ? 0.8 : 1,
      })}>
      {dot ? (
        <View style={{ width: 26, height: 26, borderRadius: 999, overflow: 'hidden', backgroundColor: choice.swatch === NO_SWATCH ? 'transparent' : choice.swatch,
          borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
          {/* "Transparent": crossed out. */}
          {choice.swatch === NO_SWATCH ? <View style={{ width: 36, height: 2, backgroundColor: colors.danger, transform: [{ rotate: '-45deg' }] }} /> : null}
        </View>
      ) : (
        <Text style={{ ...sample(glyphLook(choice.patch), group === 'size' ? 20 : 19), lineHeight: undefined }}>{choice.glyph}</Text>
      )}
    </Pressable>
  );
}

/** A part of the look: its name and current choice, then its tiles. */
function GroupRow({ group, onPick }: { group: Omit<LookGroup, 'key'> & { key: Part }; onPick(patch: Partial<SubtitleLook>): void }) {
  return (
    <View role="radiogroup" aria-label={group.title} style={{ gap: space.xs }}>
      <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '700' }}>
        {group.title} <Text style={{ color: colors.textDim, fontWeight: '500' }}>· {group.value}</Text>
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {group.choices.map((c) => <Tile key={c.key} choice={c} group={group.key} onPick={() => onPick(c.patch)} />)}
      </View>
    </View>
  );
}

export function SubtitleStyleCard() {
  const [prefs, setPrefs] = useState<DevicePlayerPrefs>(() => readDevicePrefs());
  const [saved, setSaved] = useState(false);
  const change = (patch: Partial<DevicePlayerPrefs>) => { setPrefs(updateDevicePrefs(patch)); setSaved(true); };
  const look = prefs.subtitles;
  const setLook = (patch: Partial<SubtitleLook>) => change({ subtitles: { ...look, ...patch } });
  /** While a slider is dragged: the preview follows, kept when let go. */
  const tryLook = (patch: Partial<SubtitleLook>) => setPrefs({ ...prefs, subtitles: { ...look, ...patch } });
  const weights = (['normal', 'bold'] as const).map((weight): LookChoice => ({
    key: weight, label: t(`prefs.device.weights.${weight}`), glyph: 'Aa', selected: look.weight === weight, patch: { weight },
  }));
  const groups = lookGroups(look);
  return (
    <View role="group" aria-label={t('prefs.subtitles.style.title')}
      style={{ gap: space.lg, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ gap: 4, flexShrink: 1, minWidth: 220 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700' }}>{t('prefs.subtitles.style.title')}</Text>
          <Text style={{ color: colors.textDim, fontSize: font.small + 1, lineHeight: 20 }}>{t('prefs.subtitles.style.intro')}</Text>
          {saved ? <Text role="status" style={{ color: colors.accent, fontSize: font.small + 1, fontWeight: '600' }}>{t('prefs.device.saved')}</Text> : null}
        </View>
        {!isDefaultLook(look) ? (
          <Pressable accessibilityRole="button" onPress={() => setLook(DEFAULT_LOOK)}
            style={({ hovered }: PressState) => ({ paddingHorizontal: space.md, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border,
              backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{t('prefs.subtitles.style.reset')}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* The preview beside the choices on a wide screen, above them on a phone. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xl }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 360, minWidth: 0, maxWidth: 560, gap: space.md }}>
          <Preview look={look} />
          <View style={{ gap: space.sm }}>
            {lookSliders(look).map((s) => (
              <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <Text style={{ width: 112, color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{s.label}</Text>
                <View style={{ flex: 1 }}>
                  <LevelSlider label={s.label} value={s.value} max={100} step={1} bigStep={10} mark={s.mark} valueText={s.valueText}
                    onScrub={(v) => tryLook(s.patch(v))} onCommit={(v) => setLook(s.patch(v))} />
                </View>
                <Text style={{ width: 96, textAlign: 'right', color: colors.textDim, fontSize: font.small + 1 }}>{s.valueText}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0, gap: space.md }}>
          {groups.slice(0, 1).map((g) => <GroupRow key={g.key} group={g} onPick={setLook} />)}
          <GroupRow group={{ key: 'weight', title: t('prefs.device.weight'), value: t(`prefs.device.weights.${look.weight}`), choices: weights }} onPick={setLook} />
          {groups.slice(1).map((g) => <GroupRow key={g.key} group={g} onPick={setLook} />)}
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: colors.border }} />
      <CheckField label={t('prefs.subtitles.style.everywhere')} hint={t('prefs.subtitles.style.everywhereHint')}
        checked={prefs.ownStyleEverywhere} onChange={(ownStyleEverywhere) => change({ ownStyleEverywhere })} />
    </View>
  );
}
