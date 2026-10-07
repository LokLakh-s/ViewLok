// The app's own words in the tests, where the brand may say them its way (src/brand/types.ts, texts): what the app shows
// in French, whichever brand it bears.

import { setLang, t, type Key, type Params } from '../src/i18n';

export function say(key: Key, params?: Params): string {
  setLang('fr');
  return t(key, params);
}
