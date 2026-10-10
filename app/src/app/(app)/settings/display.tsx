// "Affichage" (asked 02/10/2026): the interface's size - Automatique (as designed up to 1440p, larger in 4K and 8K) or
// a size chosen, 75 % to 200 % (lib/uiScale.ts). The account's for this kind of device (decided 15/10/2026,
// lib/theme.tsx), in the member's other apps too when a brick shares the look. Each size a tile with "Aa" at that size
// (21/10/2026, ui/prefs/ChoiceTiles.tsx).

import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { num, t } from '@/i18n';
import { autoScale } from '@/lib/uiScaleRules';
import { UI_SCALES, useUiScale, useViewport, type UiScaleChoice } from '@/lib/uiScale';
import { deviceKind } from '@/lib/deviceKind';
import { desktopBridge, readTvModeChoice, WEB_TV, writeTvModeChoice, type TvModeChoice } from '@/lib/tvMode';
import { useTheme } from '@/lib/theme';
import { brickSharedLook } from '@/bricks/installed';
import { Body, SectionTitle } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { ChoiceTile, ChoiceTiles } from '@/ui/prefs/ChoiceTiles';
import { colors, READABLE, space } from '@/ui/theme';

const percent = (scale: number) => num(Math.round(scale * 100));

/** What a size's tile shows: "Aa" at that size (Automatique: at the size it gives here). */
function Sample({ scale }: { scale: number }) {
  return <Text style={{ color: colors.text, fontSize: Math.round(22 * scale), fontWeight: '700' }}>Aa</Text>;
}

export default function DisplaySettingsScreen() {
  const gutter = useGutter();
  const { choice } = useUiScale();
  const { width, height, scale } = useViewport();
  // Automatique's factor for this window, in the window's real pixels.
  const auto = autoScale(width * scale, height * scale, WEB_TV);
  const { look, setSize } = useTheme();
  const choose = (c: UiScaleChoice) => setSize(c);
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <View style={{ gap: space.md }}>
        <ScreenHeader title={t('member.display.title')} />
        <View style={{ maxWidth: READABLE, gap: space.xs }}>
          <Body dim>{t('member.display.intro')}</Body>
          <Body dim>{t((look && brickSharedLook()?.words.sizes[deviceKind()]) || `member.display.account.${deviceKind()}`)}</Body>
        </View>
      </View>
      <View role="group" aria-label={t('member.display.size')} style={{ gap: space.md }}>
        <SectionTitle>{t('member.display.size')}</SectionTitle>
        <ChoiceTiles label={t('member.display.size')}>
          <ChoiceTile label={t('member.display.auto')} detail={t(WEB_TV ? 'member.display.autoDetailTv' : 'member.display.autoDetail', { percent: percent(auto) })} checked={choice === 'auto'}
            onPress={() => choose('auto')} width={360}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Ionicons name="resize-outline" size={26} color={colors.textDim} />
              <Sample scale={1} />
            </View>
          </ChoiceTile>
          {UI_SCALES.map((s) => (
            <ChoiceTile key={s} label={t('member.display.percent', { percent: percent(s) })} checked={choice === s} onPress={() => choose(s)} width={130}>
              <Sample scale={s} />
            </ChoiceTile>
          ))}
        </ChoiceTiles>
      </View>
      {desktopBridge() ? <TvModeChoices /> : null}
    </ScrollView>
  );
}

/**
 * « Mode télé » (01/12/2026, lib/tvMode.ts), in the desktop app only: the TV's layout and a controller, by itself in
 * Steam's Game Mode, always, or never. This computer's choice; the page loads again to apply it.
 */
function TvModeChoices() {
  const current = readTvModeChoice();
  const choose = (c: TvModeChoice) => {
    if (c === current) return;
    writeTvModeChoice(c);
    window.location.reload();
  };
  const icons: Record<TvModeChoice, 'game-controller-outline' | 'tv-outline' | 'desktop-outline'> = { auto: 'game-controller-outline', on: 'tv-outline', off: 'desktop-outline' };
  return (
    <View role="group" aria-label={t('member.display.tvMode.title')} style={{ gap: space.md }}>
      <SectionTitle>{t('member.display.tvMode.title')}</SectionTitle>
      <View style={{ maxWidth: READABLE }}><Body dim>{t('member.display.tvMode.intro')}</Body></View>
      <ChoiceTiles label={t('member.display.tvMode.title')}>
        {(['auto', 'on', 'off'] as const).map((c) => (
          <ChoiceTile key={c} label={t(`member.display.tvMode.${c}`)} detail={t(`member.display.tvMode.${c === 'auto' ? 'autoDetail' : `${c}Detail`}` as 'member.display.tvMode.autoDetail')}
            checked={current === c} onPress={() => choose(c)} width={240}>
            <Ionicons name={icons[c]} size={26} color={colors.textDim} />
          </ChoiceTile>
        ))}
      </ChoiceTiles>
    </View>
  );
}
