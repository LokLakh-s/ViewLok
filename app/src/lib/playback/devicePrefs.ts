// The player's settings of this device, chosen by the administrator on 10/10/2026 among jellyfin-web's (kept per
// device there too: appSettings, and userSettings' local keys): the quality at home and away, the largest picture,
// how subtitles look, what to do with each kind of media segment, and the cinema mode. Kept in local storage, read
// by the player at each video; "Réglages → Lecture sur cet appareil" edits them, "Réglages → Sous-titres" the
// subtitles' style (since 21/10/2026).

import { persistentStore, type KeyValueStore } from '../storage';

export type SubtitleSize = 'smaller' | 'small' | 'normal' | 'large' | 'larger' | 'extralarge';
export type SubtitleFont = '' | 'typewriter' | 'print' | 'console' | 'cursive' | 'casual' | 'smallcaps';
export type SubtitleShadow = 'dropshadow' | 'none' | 'raised' | 'depressed' | 'uniform';

/** jellyfin-web's subtitle appearance (components/subtitlesettings), its values kept. */
export interface SubtitleLook {
  size: SubtitleSize;
  weight: 'normal' | 'bold';
  font: SubtitleFont;
  color: string;
  /** "box": ViewLok's translucent black box behind each line (its look before these settings); "transparent"; or a colour. */
  background: string;
  shadow: SubtitleShadow;
  /**
   * Where the lines sit in the picture, from its bottom (0) to its top (100), with the least margin at each end (asked
   * 11/10/2026, for a slider: before, a few places above ViewLok's usual one only). USUAL_VERTICAL: ViewLok's place.
   */
  vertical: number;
  /** From the picture's left (0) to its right (100); 50: centred. */
  horizontal: number;
}

export type SegmentType = 'Intro' | 'Preview' | 'Recap' | 'Commercial' | 'Outro';
export type SegmentAction = 'Skip' | 'AskToSkip' | 'None';
/** In jellyfin-web's order (playbackSettings.js). */
export const SEGMENT_TYPES: SegmentType[] = ['Intro', 'Preview', 'Recap', 'Commercial', 'Outro'];

export interface DevicePlayerPrefs {
  /** The bitrate ceilings, in bit/s, at home (the server's network) and away; null: Auto. */
  maxBitrate: { home: number | null; away: number | null };
  /** jellyfin-web's maxVideoWidth: 0 Auto (no limit), -1 the screen's, else a width in pixels. */
  maxWidth: number;
  subtitles: SubtitleLook;
  /**
   * "Mon style partout" (Réglages › Sous-titres, 21/10/2026): ASS and SSA subtitles drawn in this look too, their
   * file's styles left out (lib/playback/ass.ts); off, Jellyfin burns them in with their own, as before.
   */
  ownStyleEverywhere: boolean;
  segments: Record<SegmentType, SegmentAction>;
  /** Play the server's intros (trailers, pre-rolls) before a video started from its beginning. */
  cinemaMode: boolean;
}

/** ViewLok's usual place: 6 % of the picture's height above its bottom (with SUBTITLE_MARGIN, for a line). */
export const USUAL_VERTICAL = 5;

/** ViewLok's look before these settings: white, in a translucent black box, a soft shadow, at its usual place. */
export const DEFAULT_LOOK: SubtitleLook = {
  size: 'normal', weight: 'normal', font: '', color: '#ffffff', background: 'box', shadow: 'dropshadow', vertical: USUAL_VERTICAL, horizontal: 50,
};

/** What ViewLok did before these settings: a button for intros, credits, recaps and previews, nothing for ads. */
export const DEFAULT_SEGMENTS: Record<SegmentType, SegmentAction> = { Intro: 'AskToSkip', Preview: 'AskToSkip', Recap: 'AskToSkip', Commercial: 'None', Outro: 'AskToSkip' };

export const DEFAULT_PREFS: DevicePlayerPrefs = {
  maxBitrate: { home: null, away: null }, maxWidth: 0, subtitles: DEFAULT_LOOK, ownStyleEverywhere: true, segments: DEFAULT_SEGMENTS, cinemaMode: false,
};

/** The ceilings offered, in bit/s (the player's quality menu's). */
export const QUALITY_CAPS = [20_000_000, 8_000_000, 4_000_000, 1_500_000] as const;
/** The largest pictures offered (jellyfin-web's list, from 4K down). */
export const MAX_WIDTHS = [0, -1, 3840, 2560, 1920, 1280, 854] as const;

const KEY = 'lokview.player';
/** Before 0.16.0, one ceiling for every network. */
const OLD_QUALITY_KEY = 'lokview.maxBitrate';

const SIZES: SubtitleSize[] = ['smaller', 'small', 'normal', 'large', 'larger', 'extralarge'];
const FONTS: SubtitleFont[] = ['', 'typewriter', 'print', 'console', 'cursive', 'casual', 'smallcaps'];
const SHADOWS: SubtitleShadow[] = ['dropshadow', 'none', 'raised', 'depressed', 'uniform'];
const ACTIONS: SegmentAction[] = ['Skip', 'AskToSkip', 'None'];
const HEX = /^#[0-9a-f]{6}$/i;

const cap = (v: unknown) => ((QUALITY_CAPS as readonly unknown[]).includes(v) ? (v as number) : null);
const oneOf = <T>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : fallback);

/** What was kept, made whole and checked (anything unknown: the default). */
export function parsePrefs(raw: unknown, oldCap: number | null = null): DevicePlayerPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const s = (r.subtitles ?? {}) as Record<string, unknown>;
  const g = (r.segments ?? {}) as Record<string, unknown>;
  const share = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : null);
  // Before 0.21.0, a place: "top", or lines above the usual one (a line: about 7 % of the room).
  const before = s.position === 'top' ? 100 : typeof s.position === 'number' && Number.isInteger(s.position) && s.position > 0 && s.position <= 10
    ? USUAL_VERTICAL + 7 * s.position : USUAL_VERTICAL;
  return {
    maxBitrate: r.maxBitrate ? { home: cap(r.maxBitrate.home), away: cap(r.maxBitrate.away) } : { home: oldCap, away: oldCap },
    maxWidth: oneOf(r.maxWidth, MAX_WIDTHS, 0),
    subtitles: {
      size: oneOf(s.size, SIZES, 'normal'),
      weight: s.weight === 'bold' ? 'bold' : 'normal',
      font: oneOf(s.font, FONTS, ''),
      color: typeof s.color === 'string' && HEX.test(s.color) ? s.color : DEFAULT_LOOK.color,
      background: typeof s.background === 'string' && (s.background === 'box' || s.background === 'transparent' || HEX.test(s.background)) ? s.background : 'box',
      shadow: oneOf(s.shadow, SHADOWS, 'dropshadow'),
      vertical: share(s.vertical) ?? before,
      horizontal: share(s.horizontal) ?? 50,
    },
    ownStyleEverywhere: r.ownStyleEverywhere !== false,
    segments: Object.fromEntries(SEGMENT_TYPES.map((type) => [type, oneOf(g[type], ACTIONS, DEFAULT_SEGMENTS[type])])) as Record<SegmentType, SegmentAction>,
    cinemaMode: r.cinemaMode === true,
  };
}

export function readDevicePrefs(store: KeyValueStore = persistentStore): DevicePlayerPrefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(store.get(KEY) ?? 'null');
  } catch {
    raw = null;
  }
  return parsePrefs(raw, cap(Number(store.get(OLD_QUALITY_KEY))));
}

export function writeDevicePrefs(prefs: DevicePlayerPrefs, store: KeyValueStore = persistentStore): void {
  store.set(KEY, JSON.stringify(prefs));
  store.remove(OLD_QUALITY_KEY);
}

/** Changes some of them and keeps the rest; the new whole. */
export function updateDevicePrefs(patch: Partial<DevicePlayerPrefs>, store: KeyValueStore = persistentStore): DevicePlayerPrefs {
  const next = { ...readDevicePrefs(store), ...patch };
  writeDevicePrefs(next, store);
  return next;
}

/** The size relative to ViewLok's usual one (jellyfin-web's em values over its "normal" 1.36 em). */
export const SUBTITLE_SCALE: Record<SubtitleSize, number> = { smaller: 0.8 / 1.36, small: 1 / 1.36, normal: 1, large: 1.72 / 1.36, larger: 2 / 1.36, extralarge: 2.2 / 1.36 };

const FONT_FAMILY: Record<SubtitleFont, string> = {
  '': '-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif',
  typewriter: '"Courier New",monospace',
  print: 'Georgia,"Times New Roman",Arial,Helvetica,serif',
  console: 'Consolas,"Lucida Console",Menlo,Monaco,monospace',
  cursive: '"Lucida Handwriting","Brush Script MT","Segoe Script",cursive,sans-serif',
  casual: 'Gabriola,"Segoe Print","Comic Sans MS",Chalkboard,"Short Stack",sans-serif',
  smallcaps: '"Copperplate Gothic","Copperplate Gothic Bold",Copperplate,sans-serif',
};

const SHADOW: Record<SubtitleShadow, string> = {
  // ViewLok's soft shadow (jellyfin-web's is "#000000 0px 0px 7px").
  dropshadow: '0 1px 2px rgba(0, 0, 0, 0.9)',
  none: 'none',
  raised: '-0.04em -0.04em #fff, 0px -0.04em #fff, -0.04em 0px #fff, 0.04em 0.04em #000, 0px 0.04em #000, 0.04em 0px #000',
  depressed: '0.04em 0.04em #fff, 0px 0.04em #fff, 0.04em 0px #fff, -0.04em -0.04em #000, 0px -0.04em #000, -0.04em 0px #000',
  uniform: '#000 0px 0.03em, #000 0px -0.03em, #000 0px 0.05em, #000 0px -0.05em, #000 0.03em 0px, #000 -0.03em 0px, #000 0.03em 0.03em, #000 -0.03em 0.03em, #000 0.03em -0.03em, #000 -0.03em -0.03em',
};

/** The background behind each line. */
export const subtitleBackground = (look: SubtitleLook) => (look.background === 'box' ? 'rgba(0, 0, 0, 0.6)' : look.background);

/**
 * The web player's cues in this look (jellyfin-web's subtitleappearancehelper.js), for ViewLok's base size: the block's
 * font, and each line's colours as CSS variables (ui/player/styles.ts reads them on .lv-cue).
 */
export function subtitleCss(look: SubtitleLook, baseSize: number): Record<string, string | number> {
  return {
    fontSize: Math.round(baseSize * SUBTITLE_SCALE[look.size]),
    fontFamily: FONT_FAMILY[look.font],
    fontVariant: look.font === 'smallcaps' ? 'small-caps' : 'normal',
    '--cue-weight': look.weight === 'bold' ? 700 : 500,
    '--cue-color': look.color,
    '--cue-bg': subtitleBackground(look),
    '--cue-shadow': SHADOW[look.shadow],
  };
}

/** The same for the native player's text (React Native has no text-shadow list: one shadow, or none). */
export function subtitleTextStyle(look: SubtitleLook, baseSize: number) {
  return {
    fontSize: Math.round(baseSize * SUBTITLE_SCALE[look.size]),
    fontWeight: (look.weight === 'bold' ? '700' : '600') as '700' | '600',
    fontFamily: look.font === 'typewriter' || look.font === 'console' ? 'monospace' : look.font === 'print' ? 'serif' : undefined,
    color: look.color,
    backgroundColor: subtitleBackground(look),
    textShadowColor: look.shadow === 'none' ? 'transparent' : '#000',
    textShadowRadius: look.shadow === 'none' ? 0 : look.shadow === 'dropshadow' ? 3 : 1,
  };
}

/** The same for a sample of a choice (the menus' tiles): its own colour and shadow, no background. */
export function subtitleGlyphCss(look: SubtitleLook, baseSize: number): Record<string, string | number> {
  return {
    fontSize: Math.round(baseSize * SUBTITLE_SCALE[look.size]),
    fontFamily: FONT_FAMILY[look.font],
    fontVariant: look.font === 'smallcaps' ? 'small-caps' : 'normal',
    fontWeight: look.weight === 'bold' ? 700 : 500,
    color: look.color,
    textShadow: SHADOW[look.shadow],
  };
}

/** The least room between the lines and the picture's edges, as a share of its height ("marge vraiment minimum"). */
export const SUBTITLE_MARGIN = 0.015;
/** The same in pixels, for a picture this high (never under 8). */
export const subtitleMargin = (pictureHeight: number) => Math.max(8, Math.round(pictureHeight * SUBTITLE_MARGIN));

/**
 * Where the lines go in the room they have (the picture less its margins and the controls on screen), as flex weights
 * of the space left around them, before and after on each axis: at 0 the lines touch the room's bottom (or left), at
 * 100 its top (or right), in between that share of the free space below them (or on their left). Flexbox does the
 * rest on the web and in React Native alike: nothing to measure, and the lines stay in the room whatever their size.
 */
export function subtitlePlace(look: Pick<SubtitleLook, 'vertical' | 'horizontal'>) {
  const v = Math.min(100, Math.max(0, look.vertical)) / 100;
  const h = Math.min(100, Math.max(0, look.horizontal)) / 100;
  return { above: 1 - v, below: v, left: h, right: 1 - h };
}

/** The width the profile limits a video to: none, the screen's (in its own pixels), or the one chosen. */
export function maxWidthFor(prefs: Pick<DevicePlayerPrefs, 'maxWidth'>, screenPixels: number): number | null {
  if (prefs.maxWidth === 0) return null;
  if (prefs.maxWidth === -1) return screenPixels > 0 ? Math.round(screenPixels) : null;
  return prefs.maxWidth;
}
