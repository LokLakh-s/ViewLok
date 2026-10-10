// Random strings and base64url, with the Web Crypto API (browsers, Node; the native app's engine gets it from
// lib/polyfills).

export interface CryptoLike {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  subtle: { digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer> };
}

export const webCrypto = (): CryptoLike => globalThis.crypto as unknown as CryptoLike;

/** Base64url without padding (RFC 4648 §5), as PKCE and JWTs write it. */
export function base64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random string of `byteLength` bytes of entropy, base64url-encoded. */
export function randomToken(byteLength: number, crypto: CryptoLike = webCrypto()): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}
