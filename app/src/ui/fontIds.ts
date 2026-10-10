// The interface's fonts the member's apps offers (ui/fonts.ts draws them): their ids, apart from React Native so that
// what reads a choice (the account's record, the tests) needs none of it.

export const FONTS = ['system', 'atkinson', 'nunito', 'lexend', 'literata'] as const;
export type FontId = (typeof FONTS)[number];
export const parseFont = (v: unknown): FontId | null => ((FONTS as readonly unknown[]).includes(v) ? (v as FontId) : null);
