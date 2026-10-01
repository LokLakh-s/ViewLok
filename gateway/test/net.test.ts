// Address helpers: IPv4-mapped addresses, CIDR parsing, network membership.
//
// Run with: npm test

import { networkMatcher, normalizeIp, parseCidr } from '../src/net.js';
import { assert, run, test } from './helpers/harness.js';

test('IPv4-mapped IPv6 addresses are brought back to IPv4', () => {
  assert.equal(normalizeIp('::ffff:192.168.1.20'), '192.168.1.20');
  assert.equal(normalizeIp('::FFFF:10.0.0.1'), '10.0.0.1');
  assert.equal(normalizeIp('2001:db8::1'), '2001:db8::1');
  assert.equal(normalizeIp('203.0.113.7'), '203.0.113.7');
});

test('CIDR networks and bare addresses are parsed; anything else is refused', () => {
  assert.deepEqual(parseCidr('192.168.1.0/24'), { address: '192.168.1.0', prefix: 24, family: 'ipv4' });
  assert.deepEqual(parseCidr(' 10.0.0.1 '), { address: '10.0.0.1', prefix: 32, family: 'ipv4' });
  assert.deepEqual(parseCidr('fd00::/8'), { address: 'fd00::', prefix: 8, family: 'ipv6' });
  assert.deepEqual(parseCidr('::1'), { address: '::1', prefix: 128, family: 'ipv6' });
  for (const bad of ['', 'lan', '192.168.1.0/33', '192.168.1.0/', '192.168.1.0/2a', '10.0.0.0/8/8', '300.1.1.1', 'fd00::/129']) {
    assert.equal(parseCidr(bad), null, bad);
  }
});

test('membership covers IPv4, IPv6 and IPv4-mapped clients', () => {
  const isLocal = networkMatcher(['192.168.1.0/24', '10.0.0.5', 'fd00::/8']);
  assert.ok(isLocal('192.168.1.20'));
  assert.ok(isLocal('::ffff:192.168.1.20'));
  assert.ok(isLocal('10.0.0.5'));
  assert.ok(isLocal('fd12:3456::1'));
  assert.ok(!isLocal('192.168.2.1'));
  assert.ok(!isLocal('10.0.0.6'));
  assert.ok(!isLocal('2001:db8::1'));
  assert.ok(!isLocal('not an address'));
});

await run();
