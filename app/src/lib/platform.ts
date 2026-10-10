// Which kind of app runs: the site (a browser) or the native one (Android). React Native says so in
// navigator.product; read that way, this file stays importable by the tests (Node), which have no react-native.

export const isNative = typeof navigator !== 'undefined' && (navigator as { product?: string }).product === 'ReactNative';
