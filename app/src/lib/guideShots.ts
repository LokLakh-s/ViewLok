// The guide's pictures: each one's width over its height, its width in pixels (twice the points it was taken at, at
// most), and its numbered marks (left, top, width, height, as fractions of the picture). Made by
// scripts/guide-assets.py from e2e/guide-shots.spec.ts: not edited by hand.

export const GUIDE_SHOTS = {
  'account-menu': { ratio: 1.3246, px: 604, marks: [[0.04, 0.053, 0.921, 0.193], [0.04, 0.303, 0.921, 0.193], [0.04, 0.504, 0.921, 0.193], [0.04, 0.754, 0.921, 0.193]] },
  'activity': { ratio: 1.8875, px: 1600, marks: [] },
  'apps': { ratio: 1.8875, px: 1600, marks: [] },
  'bell': { ratio: 1.2393, px: 808, marks: [] },
  'calendar': { ratio: 1.7257, px: 1600, marks: [] },
  'device-playback': { ratio: 1.9484, px: 1600, marks: [] },
  'discover': { ratio: 1.8875, px: 1600, marks: [[0.172, 0.359, 0.132, 0.466], [0.026, 0.359, 0.132, 0.466]] },
  'display': { ratio: 2.4453, px: 1600, marks: [] },
  'friends': { ratio: 2.1268, px: 1600, marks: [] },
  'home': { ratio: 1.6000, px: 1600, marks: [[0, 0.095, 0.16, 0.63], [0.183, 0.027, 0.069, 0.026], [0.006, 0.86, 0.149, 0.078], [0.006, 0.942, 0.123, 0.049], [0.13, 0.947, 0.025, 0.04]] },
  'home-layout': { ratio: 1.9484, px: 1600, marks: [] },
  'home-phone': { ratio: 0.4621, px: 780, marks: [[0.882, 0.01, 0.097, 0.045], [0.779, 0.011, 0.092, 0.043], [0, 0.934, 1, 0.066], [0, 0.935, 0.2, 0.065]] },
  'kids': { ratio: 1.4000, px: 1176, marks: [] },
  'language': { ratio: 4.3610, px: 1600, marks: [] },
  'library': { ratio: 2.1571, px: 1600, marks: [[0.729, 0.132, 0.081, 0.068], [0.9, 0.132, 0.074, 0.068], [0.866, 0.316, 0.108, 0.068]] },
  'liked': { ratio: 2.1571, px: 1600, marks: [] },
  'my-media': { ratio: 1.4047, px: 1600, marks: [[0.122, 0.087, 0.057, 0.042], [0.641, 0.247, 0.318, 0.042], [0.944, 0.527, 0.036, 0.051]] },
  'notifications': { ratio: 2.2165, px: 1600, marks: [] },
  'photo': { ratio: 8.9846, px: 1600, marks: [] },
  'playback': { ratio: 1.7257, px: 1600, marks: [] },
  'player': { ratio: 6.0000, px: 1600, marks: [[0.075, 0.65, 0.096, 0.275], [0.729, 0.65, 0.046, 0.275], [0.779, 0.65, 0.046, 0.275], [0.879, 0.65, 0.046, 0.275], [0.929, 0.65, 0.046, 0.275]] },
  'player-subtitles': { ratio: 0.7738, px: 732, marks: [[0.052, 0.184, 0.896, 0.118], [0.052, 0.421, 0.896, 0.091], [0.052, 0.512, 0.896, 0.182], [0.052, 0.693, 0.896, 0.266]] },
  'quick-connect': { ratio: 3.5740, px: 1600, marks: [] },
  'quota': { ratio: 1.7239, px: 462, marks: [] },
  'request': { ratio: 0.9169, px: 1324, marks: [[0.042, 0.35, 0.246, 0.058], [0.042, 0.43, 0.284, 0.047], [0.715, 0.551, 0.242, 0.044], [0.547, 0.633, 0.153, 0.046]] },
  'requests': { ratio: 3.2000, px: 1600, marks: [] },
  'search': { ratio: 2.1571, px: 1600, marks: [[0.026, 0.043, 0.259, 0.07], [0.06, 0.136, 0.551, 0.079], [0.9, 0.264, 0.074, 0.068], [0.817, 0.264, 0.077, 0.068]] },
  'series': { ratio: 2.4148, px: 1600, marks: [[0.014, 0.033, 0.16, 0.09], [0.014, 0.735, 0.17, 0.232], [0.197, 0.782, 0.098, 0.037]] },
  'settings': { ratio: 1.5176, px: 1600, marks: [[0.026, 0.104, 0.947, 0.133], [0.026, 0.396, 0.306, 0.397], [0.346, 0.396, 0.306, 0.42], [0.666, 0.396, 0.306, 0.397], [0.026, 0.835, 0.306, 0.163]] },
  'subtitles': { ratio: 1.5895, px: 1600, marks: [] },
  'theme': { ratio: 1.9484, px: 1600, marks: [] },
  'title': { ratio: 1.6215, px: 1508, marks: [[0.048, 0.619, 0.327, 0.112], [0.048, 0.766, 0.217, 0.189], [0.305, 0.766, 0.064, 0.157], [0.398, 0.766, 0.111, 0.189], [0.532, 0.766, 0.211, 0.157], [0.757, 0.766, 0.093, 0.157], [0.889, 0.766, 0.064, 0.157]] },
  'viewing': { ratio: 1.8875, px: 1600, marks: [] },
  'watchlist': { ratio: 2.6261, px: 1600, marks: [] },
} as const;

export type GuideShotId = keyof typeof GUIDE_SHOTS;
