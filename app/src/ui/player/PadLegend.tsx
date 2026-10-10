// The controller's buttons in the player (TV mode; asked 08/12/2026 after a Steam Deck's first test: « un bouton > une
// action »): each one drawn as on the controller (ui/PadGlyph.tsx, the style of Réglages › Manette) beside what it
// does, the member's own buttons (lib/padSettings.ts); before them, the controller in hand's number and battery (on a
// Steam Deck, lib/padStatus.ts). With the controls; and B's « press again to leave ».

import { t } from '@/i18n';
import type { Input } from '@/lib/gamepad';
import { usePadSettings, type PadAction } from '@/lib/padSettings';
import { PadInHand } from '../PadBadge';
import { PadGlyph } from '../PadGlyph';

const INK = 'rgba(255,255,255,0.82)';

export function PadLegend({ episodes, leaving }: {
  /** A series with an episode before or after. */
  episodes: boolean;
  /** B leaves now (the controls hidden, or paused), rather than hiding them. */
  leaving: boolean;
}) {
  const { bindings, styleShown } = usePadSettings();
  const first = (a: PadAction): Input | undefined => bindings[a][0];
  const items: { inputs: (Input | undefined)[]; label: string }[] = [
    { inputs: [first('ok')], label: t('player.pad.playPause') },
    { inputs: [first('back')], label: t(leaving ? 'player.pad.quit' : 'player.pad.hide') },
    { inputs: [first('rewind'), first('forward')], label: t('player.pad.seek') },
    ...(episodes ? [{ inputs: [first('previous'), first('next')], label: t('player.pad.episode') }] : []),
    { inputs: [first('search')], label: t('player.pad.subtitles') },
    { inputs: [first('volumeUp'), first('volumeDown')], label: t('player.pad.volume') },
    { inputs: [first('mute')], label: t('player.pad.mute') },
  ];
  return (
    <div role="note" aria-label={t('player.pad.legend')} data-testid="lv-pad-legend"
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: 16, rowGap: 6 }}>
      <PadInHand size={24} ink={INK} />
      {items.filter((i) => i.inputs.some(Boolean)).map((item) => (
        <span key={item.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {item.inputs.filter((i): i is Input => !!i).map((i) => <PadGlyph key={i} input={i} style={styleShown} size={24} />)}
          <span style={{ fontSize: 13, fontWeight: 600, color: INK, whiteSpace: 'nowrap' }}>{item.label}</span>
        </span>
      ))}
    </div>
  );
}

/** « Appuie encore pour quitter », B drawn: the first B in the player, when it would leave. */
export function QuitAgain() {
  const { bindings, styleShown } = usePadSettings();
  const back = bindings.back[0];
  return (
    <div role="status" data-testid="lv-quit-again"
      style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 6, display: 'inline-flex', alignItems: 'center', gap: 10,
        padding: '12px 20px', borderRadius: 999, background: 'rgba(12,13,16,0.86)', border: '1px solid rgba(255,255,255,0.16)', boxShadow: '0 12px 32px rgba(0,0,0,0.5)', pointerEvents: 'none' }}>
      {back ? <PadGlyph input={back} style={styleShown} size={30} /> : null}
      <span style={{ fontSize: 17, fontWeight: 700, color: '#fff' }}>{t('player.pad.quitAgain')}</span>
    </div>
  );
}
