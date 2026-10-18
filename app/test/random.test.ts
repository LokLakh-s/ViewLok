import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64Url, randomToken, type CryptoLike } from '@/lib/random';

/** Web Crypto with predictable "random" bytes. */
function fakeCrypto(fill: number): CryptoLike {
  return {
    getRandomValues<T extends ArrayBufferView>(array: T): T {
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(fill);
      return array;
    },
    subtle: globalThis.crypto.subtle,
  };
}

test('base64Url: no padding, URL-safe alphabet', () => {
  assert.equal(base64Url(new Uint8Array([0xfb, 0xff, 0xfe])), '-__-');
  assert.equal(base64Url(new Uint8Array([1])), 'AQ');
  assert.equal(base64Url(new Uint8Array([])), '');
});

test('randomToken: uses the given crypto source', () => {
  assert.equal(randomToken(3, fakeCrypto(0xff)), '____');
});
