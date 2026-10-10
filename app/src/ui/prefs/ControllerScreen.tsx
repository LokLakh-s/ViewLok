// « Manette » (Réglages, the desktop app; asked 08/12/2026 after a Steam Deck's first test, « joli et intuitif, adapté
// au Steam Deck »): the controller seen live (its buttons light up as they are pressed, what the last one does, the pads
// left aside and why: what a member can show when something is off), how its buttons are drawn, and which button does
// what (lib/padSettings.ts). Moved with the controller itself: each action a row; A on it, then the button wanted.
// While it waits, the TV mode does nothing with the buttons (ui/TvRemote.tsx), B included, so any button can be taken.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { createPadReader, currentPads, isSteamInputPad, padMaker, type Input, type PadUse } from '@/lib/gamepad';
import {
  actionOf, assignInput, DEFAULT_BINDINGS, notePadUsed, PAD_ACTIONS, PAD_ACTIONS_EVERYWHERE, PAD_ACTIONS_PLAYER,
  setPadBindings, setPadCapturing, setPadStyle, usePadSettings, type PadAction, type PadStyle, type PadStyleChoice,
} from '@/lib/padSettings';
import { padStatus, usePadStatuses } from '@/lib/padStatus';
import { WEB_TV } from '@/lib/tvMode';
import { useNotice } from '../admin/Notice';
import { Columns } from '../Columns';
import { Body, Button, SectionTitle, type PressState } from '../kit';
import { useGutter } from '../layout';
import { ScreenHeader } from '../nav/ScreenHeader';
import { PadBadge } from '../PadBadge';
import { PadGlyph, inputName } from '../PadGlyph';
import { Pressable } from '../Pressable';
import { colors, font, radius, READABLE, space } from '../theme';
import { ChoiceTile, ChoiceTiles } from './ChoiceTiles';

/** How long a row waits for its button. */
const WAIT_S = 6;

interface SeenPad { key: string; name: string; use: PadUse; steam: boolean; inHand: boolean }

export function ControllerScreen() {
  const gutter = useGutter();
  const { bindings, style, styleShown } = usePadSettings();
  const notice = useNotice();
  const [pads, setPads] = useState<SeenPad[]>([]);
  const [held, setHeld] = useState<ReadonlySet<Input>>(new Set());
  const [last, setLast] = useState<Input | null>(null);
  const [waiting, setWaiting] = useState<{ action: PadAction; until: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;
  const styleRef = useRef(styleShown);
  styleRef.current = styleShown;

  const stop = () => {
    setPadCapturing(false);
    setWaiting(null);
  };

  /** The button pressed while a row waits: that action's now. */
  const take = (action: PadAction, input: Input) => {
    const before = bindingsRef.current;
    const owner = actionOf(input, before);
    const replaced = before[action][0];
    const next = assignInput(before, action, input);
    setPadBindings(next);
    stop();
    const s = styleRef.current;
    const swapped = owner && owner !== action && replaced && next[owner].includes(replaced);
    notice.show(swapped
      ? t('member.controller.bindings.swapped', { input: inputName(input, s), action: t(`member.controller.action.${action}`), other: inputName(replaced, s), otherAction: t(`member.controller.action.${owner}`) })
      : t('member.controller.bindings.done', { input: inputName(input, s), action: t(`member.controller.action.${action}`) }));
  };
  const takeRef = useRef(take);
  takeRef.current = take;

  // The pads, read at each frame: what is held, the last button, the one a row waits for.
  useEffect(() => {
    const read = createPadReader(() => performance.now());
    let seen = '';
    let heldKey = '';
    let frame = 0;
    const tick = () => {
      const fired = read(currentPads());
      const sorted = read.pads();
      const inHand = read.acting();
      // In the TV mode, its own reader tells them (ui/TvRemote.tsx).
      if (!WEB_TV) padStatus.note(sorted, inHand?.key ?? null);
      const key = sorted.map((p) => `${p.key}|${p.use}|${p.key === inHand?.key}`).join('\n');
      if (key !== seen) {
        seen = key;
        setPads(sorted.map((p) => ({ key: p.key, name: padMaker(p.pad.id).name, use: p.use, steam: isSteamInputPad(p.pad), inHand: p.key === inHand?.key })));
      }
      const now = read.held();
      const k = now.join();
      if (k !== heldKey) { heldKey = k; setHeld(new Set(now)); }
      if (fired.length) {
        if (inHand) notePadUsed(inHand.pad);
        const w = waitingRef.current;
        if (w) takeRef.current(w.action, fired[0]!);
        else setLast(fired[fired.length - 1]!);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); setPadCapturing(false); };
  }, []);

  // A row waiting: its seconds left; the keyboard's Escape gives up.
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= waiting.until) stop();
    }, 250);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { clearInterval(timer); window.removeEventListener('keydown', onKey, true); };
  }, [waiting]);

  const wait = (action: PadAction) => {
    if (waiting?.action === action) { stop(); return; }
    setPadCapturing(true);
    setNow(Date.now());
    setWaiting({ action, until: Date.now() + WAIT_S * 1000 });
  };

  // The one in hand first, the others read said under it.
  const usedPads = pads.filter((p) => p.use === 'used');
  const used = usedPads.find((p) => p.inHand) ?? usedPads[0];
  const others = usedPads.filter((p) => p !== used);
  const statuses = usePadStatuses();
  const statusOf = (p: SeenPad | undefined) => (p ? statuses.find((s) => s.key === p.key) : undefined);
  const usedStatus = statusOf(used);
  const aside = pads.filter((p) => p.use !== 'used');
  const isDefault = PAD_ACTIONS.every((a) => bindings[a].join() === DEFAULT_BINDINGS[a].join());
  const lastAction = last ? actionOf(last, bindings) : null;

  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <View style={{ gap: space.md }}>
        <ScreenHeader title={t('member.controller.title')} />
        <View style={{ maxWidth: READABLE }}><Body dim>{t('member.controller.intro')}</Body></View>
      </View>

      {/* Ta manette: seen live. */}
      <View role="group" aria-label={t('member.controller.yours.title')} style={{ gap: space.md }}>
        <SectionTitle>{t('member.controller.yours.title')}</SectionTitle>
        <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: used ? `${colors.accent}22` : colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="game-controller-outline" size={26} color={used ? colors.accent : colors.textDim} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '800' }}>{used ? usedStatus?.name ?? used.name : t('member.controller.yours.none')}</Text>
              {used ? <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{used.steam ? t('member.controller.yours.steamInput') : t('member.controller.yours.standard')} {t('member.controller.yours.try')}</Text> : null}
            </View>
            {usedStatus ? <PadBadge pad={usedStatus} size={30} /> : null}
          </View>
          <Diagram held={held} style={styleShown} />
          <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 34, flexWrap: 'wrap' }}>
            <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 }}>{t('member.controller.yours.last')}</Text>
            {last ? (
              <>
                <PadGlyph input={last} style={styleShown} size={30} />
                <Text style={{ color: colors.text, fontSize: font.body }}>
                  {lastAction ? t('member.controller.yours.does', { action: t(`member.controller.action.${lastAction}`) }) : t('member.controller.yours.nothing')}
                </Text>
              </>
            ) : <Text style={{ color: colors.textDim, fontSize: font.body }}>-</Text>}
          </View>
          {others.map((p) => {
            const status = statusOf(p);
            return (
              <View key={p.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
                {status ? <PadBadge pad={status} size={22} /> : null}
                <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{t('member.controller.yours.also', { name: status?.name ?? p.name })}</Text>
              </View>
            );
          })}
          {aside.map((p, i) => (
            <Text key={i} style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>
              {t('member.controller.yours.ignored', { name: p.name, why: t(`member.controller.yours.${p.use === 'notStandard' ? 'notStandard' : 'steamInputInstead'}`) })}
            </Text>
          ))}
        </View>
      </View>

      {/* Dessin des boutons. */}
      <View role="group" aria-label={t('member.controller.style.title')} style={{ gap: space.md }}>
        <SectionTitle>{t('member.controller.style.title')}</SectionTitle>
        <View style={{ maxWidth: READABLE }}><Body dim>{t('member.controller.style.intro')}</Body></View>
        <ChoiceTiles label={t('member.controller.style.title')}>
          {(['auto', 'xbox', 'playstation', 'nintendo'] as const).map((c: PadStyleChoice) => (
            <ChoiceTile key={c} label={t(`member.controller.style.${c}`)} checked={style === c} onPress={() => setPadStyle(c)} width={200}
              detail={c === 'auto' ? t('member.controller.style.autoDetail', { style: t(`member.controller.style.${styleShown}`) }) : t(`member.controller.style.${c}Detail`)}>
              <Faces style={c === 'auto' ? styleShown : c} size={24} />
            </ChoiceTile>
          ))}
        </ChoiceTiles>
      </View>

      {/* Commandes. */}
      <View role="group" aria-label={t('member.controller.bindings.title')} style={{ gap: space.md }}>
        <SectionTitle>{t('member.controller.bindings.title')}</SectionTitle>
        <View style={{ maxWidth: READABLE }}><Body dim>{t('member.controller.bindings.intro')}</Body></View>
        <Columns min={380} max={2} gap={space.lg}>
          {([['everywhere', PAD_ACTIONS_EVERYWHERE], ['player', PAD_ACTIONS_PLAYER]] as const).map(([group, actions]) => (
            <BindingGroup key={group} title={t(`member.controller.bindings.${group}`)} icon={group === 'player' ? 'play-circle-outline' : 'apps-outline'}>
              {actions.map((action, i) => (
                <BindingRow key={action} action={action} inputs={bindings[action]} style={styleShown} first={i === 0}
                  secondsLeft={waiting?.action === action ? Math.max(0, Math.ceil((waiting.until - now) / 1000)) : null}
                  onPress={() => wait(action)} />
              ))}
            </BindingGroup>
          ))}
        </Columns>
        <View style={{ flexDirection: 'row' }}>
          <Button kind="secondary" icon="refresh-outline" title={t('member.controller.bindings.reset')} disabled={isDefault}
            onPress={() => { stop(); setPadBindings({ ...DEFAULT_BINDINGS }); notice.show(t('member.controller.bindings.resetDone')); }} />
        </View>
      </View>
      {notice.element}
    </ScrollView>
  );
}

/** A, B, X, Y in their diamond. */
function Faces({ style, size, held }: { style: PadStyle; size: number; held?: ReadonlySet<Input> }) {
  return (
    <Cross size={size}
      up={<PadGlyph input="y" style={style} size={size} lit={held?.has('y')} />}
      left={<PadGlyph input="x" style={style} size={size} lit={held?.has('x')} />}
      right={<PadGlyph input="b" style={style} size={size} lit={held?.has('b')} />}
      down={<PadGlyph input="a" style={style} size={size} lit={held?.has('a')} />} />
  );
}

/** Four things around a middle (the cross, a stick's ways, the face buttons). */
function Cross({ size, up, down, left, right, middle }: { size: number; up: ReactNode; down: ReactNode; left: ReactNode; right: ReactNode; middle?: ReactNode }) {
  const cell = { width: size, height: size, alignItems: 'center' as const, justifyContent: 'center' as const };
  const gap = Math.round(size * 0.08);
  return (
    <View style={{ gap }}>
      <View style={{ flexDirection: 'row', gap }}><View style={cell} /><View style={cell}>{up}</View><View style={cell} /></View>
      <View style={{ flexDirection: 'row', gap }}><View style={cell}>{left}</View><View style={cell}>{middle}</View><View style={cell}>{right}</View></View>
      <View style={{ flexDirection: 'row', gap }}><View style={cell} /><View style={cell}>{down}</View><View style={cell} /></View>
    </View>
  );
}

/** The controller drawn: its left side (triggers, cross, left stick), its middle, its right side; lit as pressed. */
function Diagram({ held, style }: { held: ReadonlySet<Input>; style: PadStyle }) {
  const size = 34;
  const g = (input: Input, s = size) => <PadGlyph input={input} style={style} size={s} lit={held.has(input)} />;
  const stick = (side: 'ls' | 'rs', click: Input) => (
    <Cross size={size} up={g(`${side}Up`)} down={g(`${side}Down`)} left={g(`${side}Left`)} right={g(`${side}Right`)} middle={g(click, size)} />
  );
  const shoulders = (a: Input, b: Input) => <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'center' }}>{g(a)}{g(b)}</View>;
  const side = { gap: space.lg, alignItems: 'center' as const };
  return (
    <View aria-hidden style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', alignItems: 'center', gap: space.xl,
      backgroundColor: colors.surfaceHigh, borderRadius: radius.lg, paddingVertical: space.lg, paddingHorizontal: space.md }}>
      <View style={side}>
        {shoulders('l2', 'l1')}
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'center' }}>
          <Cross size={size} up={g('dpadUp')} down={g('dpadDown')} left={g('dpadLeft')} right={g('dpadRight')} />
          {stick('ls', 'l3')}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: space.md }}>{g('view')}{g('menu')}</View>
      <View style={side}>
        {shoulders('r1', 'r2')}
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'center' }}>
          {stick('rs', 'r3')}
          <Faces style={style} size={size} held={held} />
        </View>
      </View>
    </View>
  );
}

function BindingGroup({ title, icon, children }: { title: string; icon: 'play-circle-outline' | 'apps-outline'; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ionicons name={icon} size={18} color={colors.textDim} />
        <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</Text>
      </View>
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  );
}

/** One action: its name and what it does, its buttons; pressed, it waits for the new one. */
function BindingRow({ action, inputs, style, first, secondsLeft, onPress }: {
  action: PadAction; inputs: readonly Input[]; style: PadStyle; first: boolean; secondsLeft: number | null; onPress(): void;
}) {
  const label = t(`member.controller.action.${action}`);
  const waiting = secondsLeft !== null;
  const names = inputs.map((i) => inputName(i, style)).join(', ');
  return (
    <Pressable role="button" onPress={onPress}
      accessibilityLabel={waiting ? `${label}. ${t('member.controller.bindings.waiting', { seconds: secondsLeft })}` : `${label} : ${names}. ${t('member.controller.bindings.change')}`}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60,
        paddingVertical: space.sm, paddingHorizontal: space.lg,
        borderTopWidth: first ? 0 : 1, borderTopColor: colors.border,
        backgroundColor: waiting ? `${colors.accent}1f` : hovered ? colors.surfaceHigh : 'transparent',
        opacity: pressed ? 0.85 : 1,
      })}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{label}</Text>
        <Text style={{ color: waiting ? colors.accent : colors.textDim, fontSize: font.small, lineHeight: 18 }}>
          {waiting ? t('member.controller.bindings.waiting', { seconds: secondsLeft }) : t(`member.controller.hint.${action}`)}
        </Text>
      </View>
      {waiting ? (
        <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: colors.accent, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="game-controller-outline" size={18} color={colors.accent} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          {inputs.map((i) => <PadGlyph key={i} input={i} style={style} size={30} />)}
        </View>
      )}
      <Ionicons name={waiting ? 'close' : 'create-outline'} size={18} color={colors.textDim} />
    </Pressable>
  );
}
