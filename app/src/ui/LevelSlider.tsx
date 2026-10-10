// A slider for a level outside the player's bar (the subtitles' place in "Réglages"): the player's own (a
// role="slider" for the mouse, a finger and the keyboard), in the app's theme. Android: LevelSlider.native.tsx.

import { Slider } from './player/Slider';
import type { LevelSliderProps } from './levelSliderProps';
import { colors } from './theme';

export function LevelSlider({ player, ...props }: LevelSliderProps) {
  return <Slider {...props} tone={player ? undefined : { track: colors.border, fill: colors.accent, ring: colors.bg, tick: colors.textDim }} style={{ width: '100%' }} />;
}
