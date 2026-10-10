// "Langue" (decided 15/10/2026): the account's language, on all the member's devices (and in their other apps when a
// brick shares the look: lib/sharedLook.ts) - Automatique (the device's), Français or English. Kept on the account
// (lib/theme.tsx); the screens are drawn again in it at once. Each choice a tile with a greeting in its language
// (21/10/2026, ./ChoiceTiles.tsx).

import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { deviceLang, t } from '@/i18n';
import { brickSharedLook } from '@/bricks/installed';
import { useTheme, type LangChoice } from '@/lib/theme';
import { Body } from '../kit';
import { useGutter } from '../layout';
import { ScreenHeader } from '../nav/ScreenHeader';
import { colors, font, READABLE, space } from '../theme';
import { ChoiceTile, ChoiceTiles } from './ChoiceTiles';

/** Each language in its own words, and a greeting in it (what its tile shows). */
const NAMES = { fr: 'Français', en: 'English' } as const;
const GREETINGS = { fr: 'Bonjour', en: 'Hello' } as const;

/** What a language tile shows: a greeting in that language. */
function Greeting({ text, lang }: { text: string; lang?: string }) {
  return <Text {...(lang ? { lang } : null)} style={{ color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 }}>{text}</Text>;
}

export function LanguageScreen() {
  const gutter = useGutter();
  const { lang, setLanguage, look, save } = useTheme();
  const shared = brickSharedLook();
  const intro = shared ? (look ? shared.words.languageIntro : shared.words.languageAway) : 'prefs.language.intro';
  const pick = (c: LangChoice) => {
    if (c !== lang) setLanguage(c);
  };
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <View style={{ gap: space.md }}>
        <ScreenHeader title={t('prefs.language.title')} />
        <View style={{ maxWidth: READABLE }}><Body dim>{t(intro)}</Body></View>
        {save ? (
          <Text role={save === 'failed' ? 'alert' : 'status'} style={{ color: save === 'failed' ? colors.danger : colors.textDim, fontSize: font.small + 1 }}>
            {t(save === 'saved' && shared && look ? shared.words.languageSaved : `prefs.language.${save}`)}
          </Text>
        ) : null}
      </View>
      <View style={{ maxWidth: 900 }}>
        <ChoiceTiles label={t('prefs.language.title')}>
          <ChoiceTile label={t('prefs.language.auto')} detail={t('prefs.language.autoDetail', { lang: NAMES[deviceLang()] })} checked={lang === 'auto'} onPress={() => pick('auto')} width={240}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Ionicons name="phone-portrait-outline" size={30} color={colors.textDim} />
              <Greeting text={GREETINGS[deviceLang()]} lang={deviceLang()} />
            </View>
          </ChoiceTile>
          {(['fr', 'en'] as const).map((l) => (
            <ChoiceTile key={l} label={NAMES[l]} lang={l} checked={lang === l} onPress={() => pick(l)} width={240}>
              <Greeting text={GREETINGS[l]} lang={l} />
            </ChoiceTile>
          ))}
        </ChoiceTiles>
      </View>
    </ScrollView>
  );
}
