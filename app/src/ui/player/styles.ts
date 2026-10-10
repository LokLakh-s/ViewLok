// The player's own page styles: subtitles readable on any picture, the focus ring on its
// sliders and menu items, hover on its buttons. Written on first use, again when the colours changed.

// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors } from '../theme';

/** Writes the styles, in the colours of the moment (a theme may have changed since the last player). */
export function installPlayerStyles(): void {
  if (typeof document === 'undefined') return;
  let style = document.getElementById('lv-player');
  if (!style) {
    style = document.createElement('style');
    style.id = 'lv-player';
    document.head.appendChild(style);
  }
  const text = `
    video.lv-video::cue { background: rgba(0, 0, 0, 0.62); color: #fff; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; line-height: 1.3; }
    .lv-player .lv-cue { color: var(--cue-color, #fff); font-weight: var(--cue-weight, 500); background: var(--cue-bg, rgba(0, 0, 0, 0.6));
      padding: 1px 10px; border-radius: 4px; text-shadow: var(--cue-shadow, 0 1px 2px rgba(0, 0, 0, 0.9));
      -webkit-box-decoration-break: clone; box-decoration-break: clone; }
    .lv-player [role=slider]:focus-visible, .lv-player [role=menuitemradio]:focus-visible {
      outline: none; box-shadow: 0 0 0 2px ${colors.bg}, 0 0 0 4px ${colors.accent};
    }
    .lv-player button { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer; }
    .lv-player .lv-ctl:hover { background: rgba(255, 255, 255, 0.14) !important; }
    .lv-player .lv-menu-item:hover, .lv-player .lv-menu-item:focus { background: ${colors.surfaceHigh}; }
    .lv-player .lv-menu-chip:hover { filter: brightness(1.3); }
    .lv-player .lv-menu-chip:focus-visible { outline: 2px solid ${colors.accent} !important; outline-offset: 2px; }
  `;
  if (style.textContent !== text) style.textContent = text;
}
