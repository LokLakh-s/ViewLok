// "Épisode suivant" at the end of an episode: its picture and title, and either a
// countdown before it plays by itself (the member's EnableNextEpisodeAutoPlay), which can
// be cancelled, or just the button.

import { t } from '@/i18n';
import type { BaseItem } from '@/lib/jellyfin/types';
import { landscapeImage } from '@/lib/jellyfin/urls';
import { ItemImage } from '../ItemImage';
import { cardText } from '../itemText';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors, radius } from '../theme';

export function NextEpisodeCard({ next, queued = false, countdown, total, onPlay, onCancel, narrow, bottom }: {
  next: BaseItem;
  /** The next video of a play queue (lib/playback/queue.ts), not an episode: « À suivre ». */
  queued?: boolean;
  /** Seconds left, or null: no countdown (cancelled, or autoplay off). */
  countdown: number | null;
  total: number;
  onPlay(): void;
  onCancel(): void;
  narrow: boolean;
  bottom: number;
}) {
  const text = cardText(next);
  const imageWidth = narrow ? 112 : 168;
  return (
    <section
      aria-label={t(queued ? 'player.next.upNext' : 'player.next.title')}
      onPointerMove={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', right: narrow ? 12 : 24, left: narrow ? 12 : undefined, bottom, width: narrow ? undefined : 440, zIndex: 4,
        display: 'flex', gap: 14, padding: 14, background: 'rgba(16,26,21,0.96)', border: `1px solid ${colors.border}`,
        borderRadius: radius.lg, boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
      }}
    >
      <ItemImage image={landscapeImage(next)} width={imageWidth} height={Math.round((imageWidth * 9) / 16)} title={next.Name} />
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ color: colors.accent, fontSize: 12, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t(queued ? 'player.next.upNext' : 'player.next.title')}</span>
        <span style={{ color: colors.text, fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{next.Type === 'Episode' ? text.subtitle ?? text.title : text.title}</span>
        {countdown !== null && (
          <>
            <span role="timer" aria-live="polite" style={{ color: colors.textDim, fontSize: 13 }}>{t('player.next.countdown', { count: countdown })}</span>
            <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${((total - countdown) / total) * 100}%`, background: colors.accent, transition: 'width 1s linear' }} />
            </div>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
          <button type="button" onClick={onPlay}
            style={{ background: colors.accent, color: colors.accentText, fontWeight: 700, fontSize: 14, padding: '8px 14px', borderRadius: radius.sm }}>
            {countdown !== null ? t('player.next.playNow') : t(queued ? 'player.nextItem' : 'player.nextEpisode')}
          </button>
          {countdown !== null && (
            <button type="button" onClick={onCancel}
              style={{ background: colors.surfaceHigh, color: colors.text, fontWeight: 600, fontSize: 14, padding: '8px 14px', borderRadius: radius.sm }}>
              {t('player.next.cancel')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
