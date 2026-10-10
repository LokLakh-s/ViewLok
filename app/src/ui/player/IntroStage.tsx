// The intros before the item, on the web and the desktop app (lib/intros.ts, useIntros.ts): each video full window, one
// after the other, then `onDone`; « Passer l'intro » unless the administrator locked them. One the browser cannot play
// is passed: the item never waits on an intro. A start it refuses (its sound without a gesture: the page opened from a
// link) waits for « Lecture », as the player does. The native apps': IntroStage.native.tsx.

import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { gatewayUrl } from '@/lib/config';
import { introUrl } from '@/lib/intros';
import { pill, playerColors as colors } from '../theme';
import type { IntroPlan } from './useIntros';

export function IntroStage({ plan, onDone, onLeave }: { plan: IntroPlan; onDone(): void; onLeave(): void }) {
  const [index, setIndex] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const skip = useRef<HTMLButtonElement | null>(null);
  const intro = plan.intros[index];
  const next = () => (index + 1 < plan.intros.length ? setIndex(index + 1) : onDone());

  useEffect(() => {
    if (!intro) onDone();
  }, [intro]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = video.current;
    if (!v || !intro) return;
    v.play().then(() => setBlocked(false), (err: unknown) => (err instanceof DOMException && err.name === 'NotAllowedError' ? setBlocked(true) : next()));
    skip.current?.focus();
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  // Échap leaves the player; Entrée passes the intro (a TV remote's OK).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') onLeave();
      else if (!plan.locked && e.key === 'Enter') onDone();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [plan.locked, onDone, onLeave]);

  if (!intro) return <div style={{ position: 'fixed', inset: 0, background: '#000' }} />;
  return (
    <div role="region" aria-label={t('member.player.introLabel')} style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 10 }}>
      <video key={intro.Id} ref={video} src={introUrl(gatewayUrl(), intro.Id)} playsInline preload="auto" onEnded={next} onError={next}
        aria-hidden="true" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
      {blocked ? (
        <button type="button" aria-label={t('player.play')} onClick={() => void video.current?.play().then(() => setBlocked(false), next)}
          style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 88, height: 88, borderRadius: 44, cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(7,13,10,0.85)', border: `1.5px solid ${colors.text}` }}>
          <Ionicons name="play" size={44} color={colors.text} />
        </button>
      ) : null}
      {plan.locked ? null : (
        <button ref={skip} type="button" onClick={onDone}
          style={{ position: 'absolute', right: 24, bottom: 32, display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer',
            padding: '10px 18px', borderRadius: pill(999), background: 'rgba(7,13,10,0.85)', border: `1.5px solid ${colors.text}`, color: colors.text,
            fontSize: 15, fontWeight: 700 }}>
          {t('member.player.skipIntro')}
          <Ionicons name="play-skip-forward" size={18} color={colors.text} />
        </button>
      )}
    </div>
  );
}
