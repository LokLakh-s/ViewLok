// The intros before the item, on the web and the desktop app (lib/intros.ts, useIntros.ts): each video full window, one
// after the other, then `onDone`. Nothing over it, as a cinema's opening (the administrator, 29/12/2026): no control,
// no pointer, no pause; « Passer l'intro » only when the administrator lets members pass them. Échap leaves the player.
// One the browser cannot play, or that stops moving, is passed: the item never waits on an intro. So is one whose start
// the browser refuses (its sound without a gesture: the page opened from a link): the player then asks for its press,
// as it does without an intro. The native apps': IntroStage.native.tsx.

import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { gatewayUrl } from '@/lib/config';
import { introStalled, introUrl } from '@/lib/intros';
import { pill, playerColors as colors } from '../theme';
import type { IntroPlan } from './useIntros';

export function IntroStage({ plan, onDone, onLeave }: { plan: IntroPlan; onDone(): void; onLeave(): void }) {
  const [index, setIndex] = useState(0);
  const video = useRef<HTMLVideoElement | null>(null);
  const skip = useRef<HTMLButtonElement | null>(null);
  const intro = plan.intros[index];
  const next = () => (index + 1 < plan.intros.length ? setIndex(index + 1) : onDone());

  useEffect(() => {
    const v = video.current;
    if (!v || !intro) {
      onDone();
      return undefined;
    }
    let live = true;
    v.play().catch((err: unknown) => {
      if (!live) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError') onDone();
      else if (!(err instanceof DOMException && err.name === 'AbortError')) next();
    });
    skip.current?.focus();
    const stalled = introStalled();
    const watch = setInterval(() => {
      // Hidden, a browser may hold the video: it goes on once seen again.
      if (stalled(v.currentTime, document.hidden ? null : Date.now())) next();
    }, 500);
    return () => {
      live = false;
      clearInterval(watch);
    };
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  // Échap leaves the player; Entrée passes the intro (a TV remote's OK) when it may be.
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

  // A headset's or a keyboard's pause key stops nothing.
  const goOn = () => {
    const v = video.current;
    if (v && !v.ended && !document.hidden) v.play().catch(() => {});
  };
  if (!intro) return <div style={{ position: 'fixed', inset: 0, background: '#000' }} />;
  return (
    <div role="region" aria-label={t('member.player.introLabel')} onContextMenu={(e) => e.preventDefault()}
      style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 20, cursor: plan.locked ? 'none' : 'default' }}>
      <video key={intro.Id} ref={video} src={introUrl(gatewayUrl(), intro.Id)} playsInline preload="auto" disablePictureInPicture disableRemotePlayback
        onEnded={next} onError={next} onPause={goOn} aria-hidden="true" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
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
