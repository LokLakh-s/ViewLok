// What LevelSlider takes, on the web (LevelSlider.tsx) and in the Android app (LevelSlider.native.tsx).

export interface LevelSliderProps {
  label: string;
  value: number;
  /** 0 unless said. */
  min?: number;
  max: number;
  /** A key (web) or a screen reader's swipe (Android) moves by this much; Page Up/Down by `bigStep`. */
  step: number;
  bigStep?: number;
  /** A value the thumb holds to when dragged close to it, marked on the track. */
  mark?: number;
  valueText: string;
  /** While dragged: to show the value at once. */
  onScrub?(value: number): void;
  /** Let go, or moved by a key. */
  onCommit(value: number): void;
  /** The player's dark colours rather than the app's theme. */
  player?: boolean;
}
