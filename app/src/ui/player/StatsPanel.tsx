// « Statistiques de lecture » over the web player (lib/playback/stats.ts): a panel at the top left, under the title, its
// sections one under the other, closed by its cross or the same entry of "Réglages". DOM, as the rest of the web
// player's layers; always dark (ui/theme.ts playerColors). The phone's: StatsPanel.native.tsx.

import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import type { StatsSection } from '@/lib/playback/stats';
import { playerColors as colors, radius } from '../theme';

export function StatsPanel({ sections, top, left, maxHeight, onClose }: { sections: StatsSection[]; top: number; left: number; maxHeight: number; onClose(): void }) {
  return (
    <section aria-label={t('player.stats.toggle')} data-testid="lv-stats"
      style={{ position: 'absolute', top, left, zIndex: 4, width: 360, maxWidth: `calc(100% - ${left * 2}px)`, maxHeight, overflowY: 'auto', padding: '12px 14px',
        borderRadius: radius.md, background: 'rgba(7,13,10,0.86)', border: '1px solid rgba(255,255,255,0.14)', backdropFilter: 'blur(6px)', fontSize: 13, lineHeight: '18px' }}>
      <button type="button" aria-label={t('player.stats.close')} title={t('player.stats.close')} onClick={onClose} className="lv-ctl"
        style={{ position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: 'transparent' }}>
        <Ionicons name="close" size={18} color={colors.text} />
      </button>
      {sections.map((section, i) => (
        <div key={section.key} style={{ marginTop: i ? 12 : 0 }}>
          <h2 style={{ margin: '0 32px 6px 0', fontSize: 13, fontWeight: 800, color: colors.accent, letterSpacing: 0.3 }}>{section.title}</h2>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '9.5em 1fr', columnGap: 12, rowGap: 2 }}>
            {section.rows.map((row, j) => (
              <div key={`${row.label}${j}`} style={{ display: 'contents' }}>
                <dt style={{ color: colors.textDim, fontWeight: 600 }}>{row.label}</dt>
                <dd style={{ margin: 0, color: colors.text, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
