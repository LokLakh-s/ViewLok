// « Tu regardes toujours ? » over the web player (lib/playback/stillWatching.ts): the video paused, the next episode
// named, « Continuer » (focused) or « Arrêter » (back where the member was); where to change it, for beginners.

import { useEffect, useRef } from 'react';
import { t } from '@/i18n';
import type { BaseItem } from '@/lib/jellyfin/types';
import { cardText } from '../itemText';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors, radius } from '../theme';

export function StillWatchingCard({ next, episodes, narrow, onContinue, onStop }: {
  next: BaseItem;
  /** The member's number of episodes. */
  episodes: number;
  narrow: boolean;
  onContinue(): void;
  onStop(): void;
}) {
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { go.current?.focus(); }, []);
  const text = cardText(next);
  return (
    <div onPointerMove={(e) => e.stopPropagation()}
      style={{ position: 'absolute', inset: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,0.6)' }}>
      <section id="lv-still-watching" role="alertdialog" aria-modal="true" aria-labelledby="lv-still-watching-title" aria-describedby="lv-still-watching-text"
        style={{
          width: narrow ? '100%' : 460, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 10, padding: narrow ? 18 : 24,
          background: 'rgba(16,26,21,0.97)', border: `1px solid ${colors.border}`, borderRadius: radius.lg, boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
        }}>
        <h2 id="lv-still-watching-title" style={{ margin: 0, color: colors.text, fontSize: narrow ? 20 : 24, fontWeight: 800 }}>{t('player.stillWatching.title')}</h2>
        <p id="lv-still-watching-text" style={{ margin: 0, color: colors.textDim, fontSize: 15, lineHeight: 1.4 }}>
          {t('player.stillWatching.text', { count: episodes })}
        </p>
        <p style={{ margin: 0, color: colors.text, fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t('player.stillWatching.next', { title: text.subtitle ?? text.title })}
        </p>
        <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <button ref={go} type="button" onClick={onContinue}
            style={{ background: colors.accent, color: colors.accentText, fontWeight: 700, fontSize: 15, padding: '10px 18px', borderRadius: radius.sm }}>
            {t('player.stillWatching.continue')}
          </button>
          <button type="button" onClick={onStop}
            style={{ background: colors.surfaceHigh, color: colors.text, fontWeight: 600, fontSize: 15, padding: '10px 18px', borderRadius: radius.sm }}>
            {t('player.stillWatching.stop')}
          </button>
        </div>
        <p style={{ margin: 0, marginTop: 4, color: colors.textDim, fontSize: 13 }}>{t('player.stillWatching.hint')}</p>
      </section>
    </div>
  );
}
