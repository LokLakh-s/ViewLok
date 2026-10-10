// What Hermes (the native app's JavaScript engine) lacks and the app uses: the Web Crypto API's random values and
// SHA-256 (PKCE, the device's id), from expo-crypto; the names of languages and countries (Intl.DisplayNames: every
// language list, the player's tracks, the calendar), from FormatJS in the app's two languages - without them they
// read as codes, « fre » for « Français » (seen 08/10/2026). Its locale codes canonicalised by FormatJS too, so that
// Jellyfin's three-letter codes (« fre », « chi ») find their names. Imported first by the root layout.

import '@formatjs/intl-getcanonicallocales/polyfill-force.js';
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-displaynames/polyfill.js';
import '@formatjs/intl-displaynames/locale-data/fr.js';
import '@formatjs/intl-displaynames/locale-data/en.js';
import * as Crypto from 'expo-crypto';

type Subtle = { digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer> };
const g = globalThis as unknown as { crypto?: { getRandomValues?: <T extends ArrayBufferView>(a: T) => T; subtle?: Subtle } };
g.crypto ??= {};
g.crypto.getRandomValues ??= <T extends ArrayBufferView>(array: T): T => Crypto.getRandomValues(array as unknown as Uint8Array) as unknown as T;
g.crypto.subtle ??= {
  digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer> {
    if (algorithm.toUpperCase().replace('-', '') !== 'SHA256') return Promise.reject(new Error(`digest ${algorithm}: SHA-256 only`));
    return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
  },
};
