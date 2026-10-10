// The look a member shares with their other apps, when a brick keeps one (bricks/types.ts, SharedLookSource; the
// administrator's server: a brick's family theme). lib/theme.tsx follows it; without one, ViewLok keeps the member's
// theme, language and sizes on their account itself (lib/themePrefs.ts).

import type { Shape, ThemeChoice } from '@/ui/theme';
import type { FontId } from '@/ui/fontIds';
import type { DeviceKind } from './deviceKind';
import type { UiScaleChoice } from './uiScaleRules';

/** The account's language for every app; 'auto': the device's. */
export type LangChoice = 'auto' | 'fr' | 'en';

export const parseLangChoice = (v: unknown): LangChoice | null => (v === 'auto' || v === 'fr' || v === 'en' ? v : null);

/** Where the member stands with the shared look. */
export interface SharedLook {
  /** The general theme, in ViewLok's names. */
  general: ThemeChoice;
  /** The general shapes. */
  shape: Shape;
  /** The general font. */
  font: FontId;
  /** The account's interface sizes per kind of device (a kind missing: not chosen yet). */
  sizes: Partial<Record<DeviceKind, UiScaleChoice>>;
  chosen: boolean;
  /** Whether ViewLok follows it. */
  follows: boolean;
  /** The apps that follow it. */
  everywhere: string[];
  /** "Everywhere or here only?" answered once. */
  asked: boolean;
  /** The notice that the look now holds everywhere dealt with. */
  noticed: boolean;
  /** The account's language. */
  lang: LangChoice;
}

export interface LookChange {
  theme?: ThemeChoice;
  shape?: Shape;
  font?: FontId;
  size?: { kind: DeviceKind; size: UiScaleChoice };
  follows?: boolean;
  mode?: 'general' | 'per-app';
  asked?: true;
  noticed?: true;
  lang?: LangChoice;
}
