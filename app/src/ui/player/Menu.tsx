// A menu of the player (audio, subtitles, settings): sections of items - choices (radio, the
// current one checked), switches (checkbox) and actions (the subtitle offset's steps, which keep
// the menu open), and sliders (the offset, the subtitles' place). Arrows move across all of them
// (Left and Right inside a row of chips; on a slider, they move it), Enter or Space choose, Escape
// closes; it opens on the current choice. Over the controls on a computer, a sheet at the bottom on
// a phone. A section of short choices shows them side by side ("chips": words, colours, or samples
// of a style - the subtitles' appearance); a sub-menu has a way back and a tool in its title row.

import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors, radius } from '../theme';
import { Slider } from './Slider';

export interface MenuOption {
  key: string;
  label: string;
  detail?: string | null;
  badges?: string[];
  /** 'radio' (default): one of a section; 'check': on or off; 'action': does something, nothing to check. */
  kind?: 'radio' | 'check' | 'action';
  selected: boolean;
  disabled?: boolean;
  /** An action's icon (Ionicons), where a choice has its check. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** The action to prefer, put forward: its label and icon in the accent colour, bold ("Rechercher des sous-titres"). */
  emphasis?: boolean;
  /** In a section of chips: a colour shown instead of the label (said to a screen reader); "transparent": none. */
  swatch?: string;
  /** In a section of chips: this text in this style instead of the label (a size, a shadow, a font). */
  glyph?: { text: string; style: CSSProperties };
  /** In a section of chips: shorter words to show ("+1 s"), the label staying what a screen reader says. */
  short?: string;
  /** A long entry (subtitles found): its detail wraps, its badges under it rather than beside. */
  stacked?: boolean;
  onSelect(): void;
}

export interface MenuSlider {
  key: string;
  label: string;
  /** The label shown on its left ("Hauteur"); else only said. */
  caption?: boolean;
  value: number;
  min?: number;
  max: number;
  step: number;
  bigStep?: number;
  mark?: number;
  valueText: string;
  /** The value shown on its right. */
  showValue?: boolean;
  /** While dragged: shown at once. */
  onScrub(value: number): void;
  /** Let go, or moved by a key. */
  onCommit(value: number): void;
}

export interface MenuSection {
  key: string;
  /** Said above the section (the offset's value, "Format de l'image"). */
  title?: string;
  /** Shown after the title, dimmer: the current choice of chips that say no words. */
  value?: string;
  /** Before the options. */
  sliders?: MenuSlider[];
  options: MenuOption[];
  /** 'chips': side by side, as words, colours or samples. */
  layout?: 'list' | 'chips';
}

/** A button of the title row (back, a tool): an item of the menu like the others. */
export interface MenuButton {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  onPress(): void;
}

/** A colour light enough for a dark check over it. */
function light(color: string): boolean {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!hex) return false;
  const [r, g, b] = hex.slice(1).map((h) => parseInt(h, 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 150;
}

const ITEM = '[data-menu-item]';
const ROLES = { radio: 'menuitemradio', check: 'menuitemcheckbox', action: 'menuitem' } as const;
const pressKeys = (run: () => void) => (e: KeyboardEvent<HTMLElement>) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); run(); }
};

const badge = (b: string) => (
  <span key={b} style={{ color: colors.gold, border: `1px solid ${colors.gold}66`, borderRadius: 4, padding: '1px 6px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{b}</span>
);

function TitleButton({ button }: { button: MenuButton }) {
  const press = () => { if (!button.disabled) button.onPress(); };
  return (
    <div data-menu-item role="menuitem" tabIndex={-1} aria-label={button.label} title={button.label} aria-disabled={button.disabled || undefined}
      onClick={press} onKeyDown={pressKeys(press)} className="lv-menu-item"
      style={{ width: 32, height: 32, flexShrink: 0, borderRadius: radius.sm, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: 'none',
        cursor: button.disabled ? 'default' : 'pointer', opacity: button.disabled ? 0.4 : 1 }}>
      <Ionicons name={button.icon} size={20} color={colors.text} />
    </div>
  );
}

function Chip({ o }: { o: MenuOption }) {
  const kind = o.kind ?? 'radio';
  const select = () => { if (!o.disabled) o.onSelect(); };
  const common = {
    'data-menu-item': true, role: ROLES[kind], 'aria-checked': kind === 'action' ? undefined : o.selected, 'aria-disabled': o.disabled || undefined,
    tabIndex: -1, onClick: select, onKeyDown: pressKeys(select), className: 'lv-menu-chip',
  };
  const ring = o.selected ? `0 0 0 2px ${colors.bg}, 0 0 0 4px ${colors.accent}` : 'inset 0 0 0 1px rgba(255,255,255,0.35)';
  if (o.swatch) {
    const none = o.swatch === 'transparent';
    // A see-through colour (ViewLok's box) over a checkerboard, as drawing tools show one.
    const background = o.swatch.startsWith('rgba(')
      ? `linear-gradient(${o.swatch}, ${o.swatch}), repeating-conic-gradient(#a0a0a0 0 25%, #e0e0e0 0 50%) 50% / 10px 10px` : o.swatch;
    return (
      // As wide as the row lets it, up to 28 px: twelve fit side by side.
      <div {...common} aria-label={o.label} title={o.label}
        style={{ flex: '0 1 28px', minWidth: 18, aspectRatio: '1', borderRadius: '50%', background, cursor: 'pointer', outline: 'none', position: 'relative',
          display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: ring, overflow: 'hidden' }}>
        {/* None: the dot crossed out. */}
        {none ? <span aria-hidden style={{ position: 'absolute', left: '-10%', right: '-10%', top: '50%', height: 2, marginTop: -1, background: '#e5484d', transform: 'rotate(-45deg)' }} /> : null}
        {o.selected ? <Ionicons name="checkmark" size={16} color={none ? colors.text : light(o.swatch) ? '#000' : '#fff'} style={{ position: 'relative' }} /> : null}
      </div>
    );
  }
  if (o.glyph) {
    return (
      <div {...common} aria-label={o.label} title={o.label}
        style={{ flex: '0 1 40px', minWidth: 30, height: 34, borderRadius: radius.sm, cursor: 'pointer', outline: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: o.selected ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)', boxShadow: o.selected ? `inset 0 0 0 2px ${colors.accent}` : `inset 0 0 0 1px ${colors.border}`,
          lineHeight: 1, overflow: 'hidden', whiteSpace: 'nowrap' }}>
        <span style={o.glyph.style}>{o.glyph.text}</span>
      </div>
    );
  }
  const on = o.selected && kind !== 'action';
  return (
    <div {...common} aria-label={o.short ? o.label : undefined} title={o.short ? o.label : undefined}
      style={{ padding: '5px 10px', borderRadius: 14, cursor: o.disabled ? 'default' : 'pointer', outline: 'none', fontSize: 13, whiteSpace: 'nowrap',
        fontWeight: on ? 700 : 500, opacity: o.disabled ? 0.45 : 1, fontVariantNumeric: 'tabular-nums',
        color: on ? colors.accentText : colors.text, background: on ? colors.accent : 'rgba(255,255,255,0.06)', border: `1px solid ${on ? colors.accent : colors.border}` }}>
      {o.short ?? o.label}
    </div>
  );
}

export function Menu({ id, title, back, tool, header, options, sections, onClose, sheet, bottom, right, width = 340 }: {
  id: string;
  title: string;
  /** A sub-menu's way back (left of the title). */
  back?: MenuButton;
  /** A tool right of the title (the look's reset). */
  tool?: MenuButton;
  /** Shown under the title, out of the list (the subtitles' preview). */
  header?: ReactNode;
  /** A single section without a title (the audio, the subtitles' choices). */
  options?: MenuOption[];
  sections?: MenuSection[];
  onClose(): void;
  /** Phone: full width at the bottom. */
  sheet: boolean;
  bottom: number;
  right: number;
  /** On a computer. */
  width?: number;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const items = box.current?.querySelectorAll<HTMLElement>(ITEM);
    const current = box.current?.querySelector<HTMLElement>('[role=menuitemradio][aria-checked=true]') ?? items?.[0];
    current?.focus({ preventScroll: false });
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>(ITEM) ?? []);
    const focused = document.activeElement as HTMLElement;
    const at = items.indexOf(focused);
    const go = (i: number) => { e.preventDefault(); e.stopPropagation(); items[(i + items.length) % items.length]?.focus(); };
    const inRow = focused?.classList.contains('lv-menu-chip');
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (inRow && e.key === 'ArrowRight') go(at + 1);
    else if (inRow && e.key === 'ArrowLeft') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'Tab') onClose();
    else if (['ArrowLeft', 'ArrowRight', ' ', 'k', 'K', 'f', 'F', 'm', 'M'].includes(e.key)) e.stopPropagation();
  };

  return (
    <div
      ref={box}
      id={id}
      role="menu"
      aria-label={title}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', bottom, right: sheet ? 12 : right, left: sheet ? 12 : undefined, width: sheet ? undefined : width,
        maxHeight: 'min(75vh, 620px)', display: 'flex', flexDirection: 'column', background: 'rgba(16,26,21,0.97)',
        border: `1px solid ${colors.border}`, borderRadius: radius.md, boxShadow: '0 16px 40px rgba(0,0,0,0.6)', zIndex: 5, overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: back || tool ? '6px 8px 4px' : '12px 16px 8px', minHeight: back || tool ? 36 : undefined }}>
        {back ? <TitleButton button={back} /> : null}
        <span style={{ flex: 1, minWidth: 0, color: colors.textDim, fontSize: 13, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingLeft: back ? 2 : 0 }}>{title}</span>
        {tool ? <TitleButton button={tool} /> : null}
      </div>
      {header}
      <div style={{ overflowY: 'auto', padding: '0 6px 6px' }}>
        {(sections ?? [{ key: 'all', options: options ?? [] }]).map((section, i) => (
          <div key={section.key} role="group" aria-label={section.title} style={{ display: 'flex', flexDirection: 'column' }}>
            {section.title ? (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: section.layout === 'chips' ? '8px 10px 5px' : '10px 10px 4px', color: colors.textDim,
                fontSize: 12, fontWeight: 700, letterSpacing: 0.3, borderTop: i > 0 ? `1px solid ${colors.border}` : undefined }}>
                <span>{section.title}</span>
                {section.value ? <span style={{ fontWeight: 500, color: colors.text, opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{section.value}</span> : null}
              </div>
            ) : null}
            {section.sliders?.map((s) => (
              <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 10px 2px' }}>
                {s.caption ? <span style={{ width: 96, flexShrink: 0, color: colors.text, fontSize: 13 }}>{s.label}</span> : null}
                <Slider label={s.label} value={s.value} min={s.min} max={s.max} step={s.step} bigStep={s.bigStep} mark={s.mark} valueText={s.valueText}
                  onScrub={s.onScrub} onCommit={s.onCommit} menuItem style={{ flex: 1, minWidth: 0 }} />
                {s.showValue ? (
                  <span style={{ width: 86, flexShrink: 0, textAlign: 'right', color: colors.textDim, fontSize: 12, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{s.valueText}</span>
                ) : null}
              </div>
            ))}
            {section.layout === 'chips' ? (
              // Dots and samples shrink to stay on one row; words wrap.
              <div style={{ display: 'flex', flexWrap: section.options.every((o) => o.swatch || o.glyph || o.short) ? 'nowrap' : 'wrap', alignItems: 'center', gap: 5,
                padding: '2px 10px 8px' }}>
                {section.options.map((o) => <Chip key={o.key} o={o} />)}
              </div>
            ) : section.options.map((o) => {
              const kind = o.kind ?? 'radio';
              const select = () => { if (!o.disabled) o.onSelect(); };
              return (
                <div
                  key={o.key}
                  data-menu-item
                  role={ROLES[kind]}
                  aria-checked={kind === 'action' ? undefined : o.selected}
                  aria-disabled={o.disabled || undefined}
                  tabIndex={-1}
                  onClick={select}
                  onKeyDown={pressKeys(select)}
                  className="lv-menu-item"
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 10px', borderRadius: radius.sm, cursor: o.disabled ? 'default' : 'pointer',
                    outline: 'none', opacity: o.disabled ? 0.45 : 1 }}
                >
                  <span style={{ width: 20, display: 'inline-flex', justifyContent: 'center' }}>
                    {kind === 'check'
                      ? <Ionicons name={o.selected ? 'checkbox' : 'square-outline'} size={20} color={o.selected ? colors.accent : colors.textDim} />
                      : o.selected && kind === 'radio' ? <Ionicons name="checkmark" size={20} color={colors.accent} />
                        : o.icon ? <Ionicons name={o.icon} size={20} color={o.emphasis ? colors.accent : colors.textDim} /> : null}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {/* A file's name may have no space (a subtitle's "Dune.Part.Two.2024.1080p…"): broken anywhere. */}
                    <span style={{ color: o.emphasis ? colors.accent : colors.text, fontSize: 15, fontWeight: (o.selected && kind === 'radio') || o.emphasis ? 700 : 500, overflowWrap: 'anywhere' }}>{o.label}</span>
                    {o.detail && <span style={{ color: colors.textDim, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: o.stacked ? 'normal' : 'nowrap' }}>{o.detail}</span>}
                    {o.stacked && o.badges?.length ? <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>{o.badges.map(badge)}</span> : null}
                  </span>
                  {o.stacked ? null : o.badges?.map(badge)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
