// "Thème" (asked 10/10/2026: "regarde a music app pour les thèmes", its app/(main)/theme.tsx): a ready-made theme in one
// tap, or one's own - a background, dark or light, and a colour. Applied at once, and kept on the account for every
// device (lib/theme.tsx) - and, when a brick shares the look (lib/sharedLook.ts), for the member's other apps while
// ViewLok follows it. Its shapes too (corners, buttons; 15/10/2026).

import { useEffect, useRef, useState } from 'react';
import { FONTS, familyOf, preloadFont } from '../fonts';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { useTheme } from '@/lib/theme';
import { brickSharedLook, brickThemeSections } from '@/bricks/installed';
import { Body, Button } from '../kit';
import { Toggle } from '../jellycrowd/member/Fields';
import { useGutter } from '../layout';
import { ScreenHeader } from '../nav/ScreenHeader';
import { Segmented } from '../Segmented';
import { ACCENTS, colors, CORNER_STEPS, font as font_, nearestCorners, paletteOf, PRESETS, radius, READABLE, sameTheme, space, type Palette, type ThemeBase, type ThemeChoice } from '../theme';
import { presetKey } from './presetKey';

/** A small picture of the app in a palette: background, a card with a poster, a button, a progress bar. */
function Preview({ p }: { p: Palette }) {
  return (
    <View style={{ backgroundColor: p.bg, borderRadius: radius.md, padding: space.sm, gap: 6, borderWidth: 1, borderColor: p.border }}>
      <View style={{ flexDirection: 'row', gap: 6, backgroundColor: p.surface, borderRadius: 6, padding: 6 }}>
        <View style={{ width: 16, height: 24, borderRadius: 3, backgroundColor: p.surfaceHigh, borderWidth: 1, borderColor: p.border }} />
        <View style={{ flex: 1, gap: 4, justifyContent: 'center' }}>
          <View style={{ height: 6, width: '70%', borderRadius: 3, backgroundColor: p.text }} />
          <View style={{ height: 5, width: '45%', borderRadius: 3, backgroundColor: p.textDim }} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="play" size={10} color={p.accentText} />
        </View>
        <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: p.border }}>
          <View style={{ width: '40%', height: 4, borderRadius: 2, backgroundColor: p.accent }} />
        </View>
      </View>
    </View>
  );
}

function Tile({ name, choice, current, onPick }: { name: string; choice: ThemeChoice; current: ThemeChoice; onPick(c: ThemeChoice): void }) {
  const on = sameTheme(choice, current);
  return (
    <Pressable role="radio" aria-checked={on} accessibilityLabel={t('prefs.theme.tileLabel', { name })} onPress={() => onPick(choice)}
      style={{ width: 150, gap: space.xs, padding: 4, borderRadius: radius.md + 4, borderWidth: 2, borderColor: on ? colors.accent : 'transparent' }}>
      <Preview p={paletteOf(choice)} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 2 }}>
        {on && <Ionicons name="checkmark-circle" size={16} color={colors.accent} />}
        <Text style={{ color: colors.text, fontSize: font_.small, fontWeight: on ? '700' : '500' }}>{name}</Text>
      </View>
    </Pressable>
  );
}

const normalHex = (v: string) => (/^#?[0-9a-f]{6}$/i.test(v.trim()) ? `#${v.trim().replace('#', '').toLowerCase()}` : null);

/** Theme screens on display: one drawn again takes the place of the one before (its cancel, below). */
let themeScreens = 0;
/** Where the last change was made: "everywhere or here only?" is asked under it, in sight. */
let askNear: 'theme' | 'shape' | 'font' = 'theme';

export function ThemeScreen() {
  const gutter = useGutter();
  const { theme, setTheme, shape, setShape, font, setFont, save, look, pending, answer, cancelPending, setFollows } = useTheme();
  // Each font's name drawn in itself.
  const [, setFontsReady] = useState(0);
  useEffect(() => {
    void Promise.all(FONTS.map(preloadFont)).then(() => setFontsReady((n) => n + 1));
  }, []);
  // The question left unanswered when the screen closes: the theme from before comes back. Not when the
  // screen is only drawn again: a font, once loaded, redraws every screen, this one with them, and the
  // font chosen came back to the one before at once (17/10/2026).
  const cancel = useRef(cancelPending);
  cancel.current = cancelPending;
  useEffect(() => {
    themeScreens++;
    return () => {
      themeScreens--;
      setTimeout(() => { if (!themeScreens) cancel.current(); }, 0);
    };
  }, []);
  const custom = 'base' in theme ? theme : null;
  const [base, setBase] = useState<ThemeBase>(custom?.base ?? 'dark');
  const [hex, setHex] = useState(custom && !ACCENTS.includes(custom.accent) ? custom.accent : '');
  const accent = custom?.accent ?? ACCENTS[0]!;
  const pickTheme = (c: ThemeChoice) => { askNear = 'theme'; setTheme(c); };
  const pickShape = (sh: Parameters<typeof setShape>[0]) => { askNear = 'shape'; setShape(sh); };
  const pickFont = (f: Parameters<typeof setFont>[0]) => { askNear = 'font'; setFont(f); };
  const pickCustom = (b: ThemeBase, a: string) => pickTheme({ base: b, accent: a });
  const typed = normalHex(hex);
  // The look shared with the member's other apps, when a brick keeps one: its words.
  const shared = look ? brickSharedLook() : null;
  const apps = shared && look ? shared.appsText(look.everywhere) : '';
  const ask = pending && shared ? (
    <View role="group" aria-label={t(shared.words.askTitle)}
      style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.accent, maxWidth: 640 }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font_.body + 2, fontWeight: '700' }}>{t(shared.words.askTitle)}</Text>
      <Body dim>{t(shared.words.ask, { apps })}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button title={t(shared.words.everywhere)} onPress={() => answer('everywhere')} />
        <Button title={t(shared.words.here)} kind="secondary" onPress={() => answer('here')} />
      </View>
    </View>
  ) : null;
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: space.md }}>
        <ScreenHeader title={t('prefs.theme.title')} />
        <View style={{ maxWidth: READABLE, gap: space.xs }}>
          <Body dim>{t('prefs.theme.intro')}</Body>
          {shared && look ? <Body dim>{look.follows ? t(shared.words.where, { apps }) : t(shared.words.own)}</Body> : null}
        </View>
        {save ? (
          <Text role={save === 'failed' ? 'alert' : 'status'} style={{ color: save === 'failed' ? colors.danger : colors.textDim, fontSize: font_.small + 1 }}>
            {t(`prefs.theme.${save}`)}
          </Text>
        ) : null}
      </View>
      {askNear === 'theme' && ask}
      <View role="radiogroup" aria-label={t('prefs.theme.title')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {PRESETS.map((p) => <Tile key={p.id} name={t(presetKey(p.id))} choice={{ preset: p.id }} current={theme} onPick={pickTheme} />)}
        {custom && <Tile name={t('prefs.theme.mine')} choice={custom} current={theme} onPick={pickTheme} />}
      </View>

      <View role="group" aria-label={t('prefs.theme.mine')}
        style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, maxWidth: 640 }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font_.body + 2, fontWeight: '700' }}>{t('prefs.theme.mine')}</Text>
        <Body dim>{t('prefs.theme.mineHint')}</Body>
        <Segmented label={t('prefs.theme.bgLabel')} value={base} onChange={(b) => { setBase(b); pickCustom(b, typed ?? accent); }}
          options={[{ value: 'dark', label: t('prefs.theme.darkBg') }, { value: 'light', label: t('prefs.theme.lightBg') }]} />
        <View role="radiogroup" aria-label={t('prefs.theme.colorsLabel')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {ACCENTS.map((a) => {
            const on = custom?.accent === a;
            return (
              <Pressable key={a} role="radio" aria-checked={on} accessibilityLabel={t('prefs.theme.colorLabel', { hex: a })}
                onPress={() => { setHex(''); pickCustom(base, a); }}
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: a, alignItems: 'center', justifyContent: 'center',
                  borderWidth: 3, borderColor: on ? colors.text : 'transparent' }}>
                {on && <Ionicons name="checkmark" size={20} color={paletteOf({ base, accent: a }).accentText} />}
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <TextInput value={hex} maxLength={7} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('prefs.theme.hexLabel')}
            placeholder={t('prefs.theme.hexPlaceholder')} placeholderTextColor={colors.textDim}
            onChangeText={(v) => {
              setHex(v);
              const next = normalHex(v);
              if (next) pickCustom(base, next);
            }}
            style={[{ flex: 1, backgroundColor: colors.surfaceHigh, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, color: colors.text,
              fontSize: font_.body, paddingVertical: space.sm, paddingHorizontal: space.md, fontFamily: 'monospace' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]} />
          <View aria-hidden style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: typed ?? colors.surfaceHigh, borderWidth: 1, borderColor: colors.border }} />
        </View>
      </View>

      <View role="group" aria-label={t('prefs.theme.shapes')}
        style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, maxWidth: 640 }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font_.body + 2, fontWeight: '700' }}>{t('prefs.theme.shapes')}</Text>
        <Body dim>{t('prefs.theme.shapesHint')}</Body>
        <Text style={{ color: colors.text, fontSize: font_.body }}>{t('prefs.theme.corners')}</Text>
        <Segmented label={t('prefs.theme.corners')} value={String(nearestCorners(shape.corners))} onChange={(v) => pickShape({ ...shape, corners: Number(v) })}
          options={CORNER_STEPS.map((c) => ({ value: String(c.value), label: t(`prefs.theme.cornerSteps.${c.name}`) }))} />
        <Text style={{ color: colors.text, fontSize: font_.body }}>{t('prefs.theme.buttons')}</Text>
        <Segmented label={t('prefs.theme.buttons')} value={shape.buttons} onChange={(b) => pickShape({ ...shape, buttons: b })}
          options={[{ value: 'filled', label: t('prefs.theme.filled') }, { value: 'outline', label: t('prefs.theme.outline') }]} />
      </View>

      {askNear === 'shape' && ask}
      <View role="group" aria-label={t('prefs.theme.font')}
        style={{ gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, maxWidth: 640 }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font_.body + 2, fontWeight: '700' }}>{t('prefs.theme.font')}</Text>
        <Body dim>{t('prefs.theme.fontHint')}</Body>
        <View role="radiogroup" aria-label={t('prefs.theme.font')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {FONTS.map((f) => {
            const on = font === f;
            return (
              <Pressable key={f} role="radio" aria-checked={on} onPress={() => pickFont(f)}
                style={{ paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: on ? 2 : 1,
                  borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.surfaceHigh : 'transparent' }}>
                <Text style={{ color: colors.text, fontSize: font_.body,
                  fontFamily: f === 'system' ? Platform.select({ web: 'System', default: 'sans-serif' }) : familyOf(f) }}>{t(`prefs.theme.fonts.${f}`)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {askNear === 'font' && ask}

      {brickThemeSections.map(({ name, Section }) => <Section key={name} />)}

      {shared && look ? (
        <View style={{ padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, maxWidth: 640 }}>
          <Toggle label={t(shared.words.follow)} hint={t(shared.words.followHint)} value={look.follows} onChange={setFollows} />
        </View>
      ) : null}
    </ScrollView>
  );
}
