// A controller's player number, in its colour, and its battery (lib/padStatus.ts): at the foot of the sidebar and with
// the player's controls in the TV mode, in Réglages › Manette.

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { shownPad, usePadStatuses, type PadStatus } from '@/lib/padStatus';
import { colors, space } from './theme';

/** Blue, red, green, yellow, then again; the digit dark on each, in both themes. */
const NUMBER_COLORS = ['#5b9dff', '#ff6b61', '#3ecb74', '#ffc93a'];
const NUMBER_INK = '#0e1014';
/** Under this, the battery is red. */
const LOW = 15;

/** What is read aloud: « Manette 2, batterie à 60 %, en charge ». */
export function padLabel({ number, battery }: PadStatus): string {
  const parts = [t('member.controller.pad.number', { n: number })];
  if (battery) parts.push(t(battery.exact ? 'member.controller.pad.battery' : 'member.controller.pad.batteryAbout', { level: battery.level }));
  if (battery?.charging) parts.push(t('member.controller.pad.charging'));
  return parts.join(', ');
}

/** `ink`: over a film, the player's own white (and the dark theme's red, seen on a film in the light theme too). */
export function PadBadge({ pad, size = 24, ink: given }: { pad: PadStatus; size?: number; ink?: string }) {
  const { battery } = pad;
  const ink = given ?? colors.text;
  const red = given ? '#ff5c6c' : colors.danger;
  const h = Math.round(size * 0.5);
  const w = Math.round(size * 0.96);
  const fill = battery && battery.level <= LOW && !battery.charging ? red : ink;
  return (
    <View role="img" aria-label={padLabel(pad)} testID="pad-badge" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: NUMBER_COLORS[(pad.number - 1) % NUMBER_COLORS.length], alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: NUMBER_INK, fontSize: Math.round(size * 0.62), lineHeight: size, fontWeight: '800' }}>{pad.number}</Text>
      </View>
      {battery ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: w, height: h, borderRadius: 3, borderWidth: 1.5, borderColor: ink, padding: 1.5 }}>
              <View style={{ width: `${Math.max(6, battery.level)}%`, height: '100%', borderRadius: 1, backgroundColor: fill }} />
            </View>
            <View style={{ width: 2, height: Math.round(h * 0.45), borderTopRightRadius: 1, borderBottomRightRadius: 1, backgroundColor: ink }} />
          </View>
          {battery.charging ? <Ionicons name="flash" size={Math.round(size * 0.6)} color={ink} /> : null}
          <Text style={{ color: fill, fontSize: Math.round(size * 0.6), fontWeight: '700', fontVariant: ['tabular-nums'] }}>
            {t(battery.exact ? 'member.controller.pad.level' : 'member.controller.pad.levelAbout', { level: battery.level })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The controller in hand, when there is something to say of it: its battery, or its number among several. */
export function PadInHand({ size, ink }: { size?: number; ink?: string }) {
  const pad = shownPad(usePadStatuses());
  return pad ? <PadBadge pad={pad} size={size} ink={ink} /> : null;
}
