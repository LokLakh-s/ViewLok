// A controller's input drawn as on the controller (Réglages › Manette, the player's legend; 08/12/2026, a member's ask
// after a Steam Deck's first test): A B X Y round and in their colours (Xbox's letters, PlayStation's shapes,
// Nintendo's letters in their places: its A is on the right), the bumpers and triggers as their pills, the cross with
// the arm pressed, a stick as a cap with its way. Dark as the buttons are, in both themes; `lit` when held (the test).

import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { Input } from '@/lib/gamepad';
import type { PadStyle } from '@/lib/padSettings';
import { colors } from './theme';

const FACE = '#24272e';
const FACE_LIT = '#4a505c';
const INK = '#f2f3f5';

type Face = { text: string; color: string };
const FACES: Record<PadStyle, Record<'a' | 'b' | 'x' | 'y', Face>> = {
  xbox: { a: { text: 'A', color: '#6fcf3f' }, b: { text: 'B', color: '#ff5a4f' }, x: { text: 'X', color: '#4c9bff' }, y: { text: 'Y', color: '#ffcf3a' } },
  playstation: { a: { text: '✕', color: '#8fb4ff' }, b: { text: '○', color: '#ff7a85' }, x: { text: '□', color: '#f29ad8' }, y: { text: '△', color: '#4fd8b4' } },
  // Nintendo's letters by their place: the bottom button is its B, the right one its A.
  nintendo: { a: { text: 'B', color: INK }, b: { text: 'A', color: INK }, x: { text: 'Y', color: INK }, y: { text: 'X', color: INK } },
};
const SHOULDERS: Record<PadStyle, Record<'l1' | 'r1' | 'l2' | 'r2' | 'l3' | 'r3', string>> = {
  xbox: { l1: 'LB', r1: 'RB', l2: 'LT', r2: 'RT', l3: 'LS', r3: 'RS' },
  playstation: { l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3' },
  nintendo: { l1: 'L', r1: 'R', l2: 'ZL', r2: 'ZR', l3: 'LS', r3: 'RS' },
};
const MIDDLE: Record<PadStyle, Record<'view' | 'menu', string>> = {
  xbox: { view: '⧉', menu: '☰' },
  playstation: { view: 'Create', menu: 'Options' },
  nintendo: { view: '−', menu: '+' },
};

/** An input's name, read aloud and written where it is not drawn. */
export function inputName(input: Input, style: PadStyle): string {
  if (input === 'a' || input === 'b' || input === 'x' || input === 'y') {
    const face = FACES[style][input].text;
    return style === 'playstation' ? t(`member.controller.shape.${input}`) : face;
  }
  if (input in SHOULDERS[style]) return SHOULDERS[style][input as keyof (typeof SHOULDERS)['xbox']];
  if (input === 'view' || input === 'menu') return t(`member.controller.input.${input}`);
  const way = /(Up|Down|Left|Right)$/.exec(input)![1]!.toLowerCase() as 'up' | 'down' | 'left' | 'right';
  const part = input.startsWith('dpad') ? 'dpad' : input.startsWith('ls') ? 'leftStick' : 'rightStick';
  return t(`member.controller.input.${part}`, { way: t(`member.controller.way.${way}`) });
}

const ARROW = { Up: 'caret-up', Down: 'caret-down', Left: 'caret-back', Right: 'caret-forward' } as const;

export function PadGlyph({ input, style, size = 28, lit = false }: { input: Input; style: PadStyle; size?: number; lit?: boolean }) {
  const label = inputName(input, style);
  const bg = lit ? FACE_LIT : FACE;
  const ring = lit ? colors.accent : 'rgba(255,255,255,0.14)';
  const a11y = { role: 'img' as const, 'aria-label': label };

  if (input === 'a' || input === 'b' || input === 'x' || input === 'y') {
    const face = FACES[style][input];
    return (
      <View {...a11y} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderWidth: 2, borderColor: ring, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: face.color, fontSize: Math.round(size * (style === 'playstation' ? 0.56 : 0.5)), fontWeight: '800', lineHeight: Math.round(size * 0.72) }}>{face.text}</Text>
      </View>
    );
  }

  const dir = /(Up|Down|Left|Right)$/.exec(input)?.[1] as keyof typeof ARROW | undefined;
  if (dir && input.startsWith('dpad')) {
    // The cross, its arm that way in the ink.
    const arm = size * 0.34;
    const at = (d: keyof typeof ARROW) => ({
      position: 'absolute' as const, width: arm, height: arm, borderRadius: 3,
      backgroundColor: d === dir ? INK : 'rgba(255,255,255,0.28)',
      left: d === 'Left' ? size * 0.08 : d === 'Right' ? size * 0.58 : size * 0.33,
      top: d === 'Up' ? size * 0.08 : d === 'Down' ? size * 0.58 : size * 0.33,
    });
    return (
      <View {...a11y} style={{ width: size, height: size, borderRadius: size * 0.22, backgroundColor: bg, borderWidth: 2, borderColor: ring }}>
        {(['Up', 'Down', 'Left', 'Right'] as const).map((d) => <View key={d} style={at(d)} />)}
      </View>
    );
  }

  if (dir) {
    // A stick: its cap, L or R, and its way.
    return (
      <View {...a11y} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderWidth: 2, borderColor: ring, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ position: 'absolute', color: 'rgba(255,255,255,0.55)', fontSize: Math.round(size * 0.32), fontWeight: '800' }}>{input.startsWith('ls') ? 'L' : 'R'}</Text>
        <View style={{
          position: 'absolute',
          ...(dir === 'Up' ? { top: -2 } : dir === 'Down' ? { bottom: -2 } : dir === 'Left' ? { left: -2 } : { right: -2 }),
        }}>
          <Ionicons name={ARROW[dir]} size={Math.round(size * 0.42)} color={INK} />
        </View>
      </View>
    );
  }

  // The bumpers, triggers, stick clicks and the middle buttons: a pill with their name.
  const text = input === 'view' || input === 'menu' ? MIDDLE[style][input] : SHOULDERS[style][input as keyof (typeof SHOULDERS)['xbox']];
  const trigger = input === 'l2' || input === 'r2';
  return (
    <View {...a11y} style={{
      minWidth: size * 1.25, height: size, paddingHorizontal: Math.round(size * 0.22), alignItems: 'center', justifyContent: 'center',
      backgroundColor: bg, borderWidth: 2, borderColor: ring,
      borderRadius: trigger ? size * 0.2 : size / 2, borderTopLeftRadius: trigger ? size / 2 : undefined, borderTopRightRadius: trigger ? size / 2 : undefined,
    }}>
      <Text style={{ color: INK, fontSize: Math.round(size * (text.length > 3 ? 0.34 : 0.42)), fontWeight: '800' }}>{text}</Text>
    </View>
  );
}
