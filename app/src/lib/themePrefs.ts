// Where the account keeps ViewLok's own look (lib/theme.tsx): Jellyfin's display preferences, in a record of ViewLok's
// own ("lokview-theme"), each choice as a JSON string under its key (lib/jellyfin/displayPreferences.ts says why): the
// theme, shapes and font, and, when no brick shares them with other apps (lib/sharedLook.ts; decided 09/12/2026 for the
// public version: « sur le compte »), the language and the interface's sizes per kind of device. A POST replaces the
// whole record: everything is always written together.

import { brand } from '@/brand';
import { parseShape, parseTheme, type Shape, type ThemeChoice } from '@/ui/theme';
import { parseFont, type FontId } from '@/ui/fontIds';
import { displayPreferencesBody, type DisplayPreferencesDto } from './jellyfin/displayPreferences';
import type { DeviceKind } from './deviceKind';
import { parseLangChoice, type LangChoice } from './sharedLook';
import type { UiScaleChoice } from './uiScaleRules';

export const THEME_PREFS_ID = 'lokview-theme';
export const THEME_PREFS_CLIENT = brand.name;
export const THEME_PREF_KEY = 'theme';
export const SHAPE_PREF_KEY = 'shape';
export const FONT_PREF_KEY = 'font';
export const LANG_PREF_KEY = 'lang';
export const SIZES_PREF_KEY = 'sizes';

type Prefs = { CustomPrefs?: Record<string, string | null> } | null | undefined;

/** The account's choice, from its display preferences (null when none was saved there). */
export function themeFromPrefs(prefs: { CustomPrefs?: Record<string, string | null> } | null | undefined): ThemeChoice | null {
  try {
    return parseTheme(JSON.parse(prefs?.CustomPrefs?.[THEME_PREF_KEY] ?? 'null'));
  } catch {
    return null;
  }
}

/** The account's shapes, from the same record (null when none were saved there). */
export function shapeFromPrefs(prefs: { CustomPrefs?: Record<string, string | null> } | null | undefined): Shape | null {
  try {
    return parseShape(JSON.parse(prefs?.CustomPrefs?.[SHAPE_PREF_KEY] ?? 'null'));
  } catch {
    return null;
  }
}

/** The account's font, from the same record (null when none was saved there). */
export const fontFromPrefs = (prefs: { CustomPrefs?: Record<string, string | null> } | null | undefined): FontId | null =>
  parseFont(prefs?.CustomPrefs?.[FONT_PREF_KEY]);

/** The account's language, from the same record (null when none was saved there). */
export const langFromPrefs = (prefs: Prefs): LangChoice | null => parseLangChoice(prefs?.CustomPrefs?.[LANG_PREF_KEY]);

const KINDS: readonly DeviceKind[] = ['phone', 'computer', 'tv'];
const isSize = (v: unknown): v is UiScaleChoice => v === 'auto' || (typeof v === 'number' && Number.isFinite(v) && v > 0);

/** The account's interface sizes per kind of device, from the same record (a kind missing: none saved). */
export function sizesFromPrefs(prefs: Prefs): Partial<Record<DeviceKind, UiScaleChoice>> {
  try {
    const o = JSON.parse(prefs?.CustomPrefs?.[SIZES_PREF_KEY] ?? 'null') as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return {};
    return Object.fromEntries(KINDS.flatMap((k) => (isSize(o[k]) ? [[k, o[k]]] : [])));
  } catch {
    return {};
  }
}

/** ViewLok's own look as the account keeps it; null: nothing saved for it. */
export interface OwnLook {
  theme: ThemeChoice | null;
  shape: Shape | null;
  font: FontId | null;
  lang: LangChoice | null;
  sizes: Partial<Record<DeviceKind, UiScaleChoice>>;
}

export const ownLookFromPrefs = (prefs: Prefs): OwnLook => ({
  theme: themeFromPrefs(prefs), shape: shapeFromPrefs(prefs), font: fontFromPrefs(prefs), lang: langFromPrefs(prefs), sizes: sizesFromPrefs(prefs),
});

/** The whole record, what is saved of it. */
export const ownLookBody = (o: OwnLook): DisplayPreferencesDto =>
  displayPreferencesBody(THEME_PREFS_CLIENT, {
    ...(o.theme ? { [THEME_PREF_KEY]: JSON.stringify(o.theme) } : {}),
    ...(o.shape ? { [SHAPE_PREF_KEY]: JSON.stringify(o.shape) } : {}),
    ...(o.font && o.font !== 'system' ? { [FONT_PREF_KEY]: o.font } : {}),
    ...(o.lang ? { [LANG_PREF_KEY]: o.lang } : {}),
    ...(Object.keys(o.sizes).length ? { [SIZES_PREF_KEY]: JSON.stringify(o.sizes) } : {}),
  });
