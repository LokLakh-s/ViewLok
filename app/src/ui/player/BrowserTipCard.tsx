// « Cette vidéo est convertie pour Firefox » over the web player (lib/playback/browserTip.ts): shown once per device, in a
// corner, the video playing on; the desktop app's page opens beside it (a new tab), « Compris » closes it.

import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { prefsHrefs } from '@/lib/nav';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors, radius } from '../theme';

export function BrowserTipCard({ narrow, top, onClose }: { narrow: boolean; top: number; onClose(): void }) {
  return (
    <section id="lv-browser-tip" role="status" aria-labelledby="lv-browser-tip-title" onPointerMove={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', top, right: narrow ? 12 : 24, left: narrow ? 12 : undefined, width: narrow ? undefined : 400, zIndex: 4,
        display: 'flex', gap: 12, padding: 16, background: 'rgba(16,26,21,0.96)', border: `1px solid ${colors.border}`,
        borderRadius: radius.lg, boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
      }}>
      <Ionicons name="information-circle" size={24} color={colors.accent} style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h2 id="lv-browser-tip-title" style={{ margin: 0, color: colors.text, fontSize: 15, fontWeight: 800, lineHeight: 1.3 }}>{t('player.browserTip.title')}</h2>
        <p style={{ margin: 0, color: colors.textDim, fontSize: 14, lineHeight: 1.45 }}>{t('player.browserTip.text')}</p>
        <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <a href={String(prefsHrefs.apps)} target="_blank" rel="noopener" onClick={onClose}
            style={{ background: colors.accent, color: colors.accentText, fontWeight: 700, fontSize: 14, padding: '8px 14px', borderRadius: radius.sm, textDecoration: 'none' }}>
            {t('player.browserTip.install')}
          </a>
          <button type="button" onClick={onClose}
            style={{ background: colors.surfaceHigh, color: colors.text, fontWeight: 600, fontSize: 14, padding: '8px 14px', borderRadius: radius.sm }}>
            {t('player.browserTip.ok')}
          </button>
        </div>
      </div>
    </section>
  );
}
