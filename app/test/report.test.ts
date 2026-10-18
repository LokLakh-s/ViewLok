import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { brand } from '@/brand';
import { describeError, reportProblem, resetReports, setReportRoute } from '@/lib/report';
import { worthReporting } from '@/lib/report/filter';
import { JellyfinError, NetworkError } from '@/lib/jellyfin/client';
import { APP_VERSION } from '@/lib/config';

interface Sent { url: string; init: RequestInit; body: Record<string, any> }

function capture(answer: () => Promise<Response> = async () => new Response(null, { status: 204 })) {
  const sent: Sent[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(url), init: init!, body: JSON.parse(String(init!.body)) });
    return answer();
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = original; } };
}

afterEach(() => resetReports());

test('a report: to the gateway, with the app\'s header, version, screen and the cleaned context', async () => {
  const c = capture();
  setReportRoute('/title/tv/1');
  await reportProblem('render', new TypeError('x is undefined'), { status: 500, skipped: undefined, ok: false });
  c.restore();
  assert.equal(c.sent.length, 1);
  const { url, init, body } = c.sent[0]!;
  assert.equal(url, '/lokview-api/ClientLog');
  assert.equal(init.method, 'POST');
  assert.match(String((init.headers as Record<string, string>).authorization), new RegExp(`^MediaBrowser Client="${brand.name}", Device="[^"]*", DeviceId="[\\w-]+", Version="[^"]+"$`));
  assert.equal(body.Kind, 'render');
  assert.equal(body.Message, 'TypeError: x is undefined');
  assert.match(body.Stack, /TypeError: x is undefined/);
  assert.equal(body.Route, '/title/tv/1');
  assert.equal(body.Platform, 'web');
  assert.equal(body.AppVersion, APP_VERSION);
  assert.equal(body.Count, 1);
  assert.deepEqual(body.Context, { status: 500, ok: false });
});

test('the same failure: once a minute, its repeats counted in the next; 50 a run at most', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const c = capture();
  await reportProblem('error', 'boom');
  await reportProblem('error', 'boom');
  await reportProblem('error', 'boom');
  await reportProblem('warning', 'boom');
  assert.equal(c.sent.length, 2, 'another kind is another failure');
  t.mock.timers.tick(61_000);
  await reportProblem('error', 'boom');
  assert.equal(c.sent.at(-1)!.body.Count, 3, 'itself and the two folded');
  for (let i = 0; i < 60; i++) await reportProblem('error', `other ${i}`);
  c.restore();
  assert.equal(c.sent.length, 50);
});

test('a report never throws: no network, a server refusing it', async () => {
  const down = capture(async () => { throw new TypeError('Failed to fetch'); });
  await reportProblem('error', 'no network');
  down.restore();
  assert.equal(down.sent.length, 1);
  const refusing = capture(async () => new Response(null, { status: 429 }));
  await reportProblem('error', 'too many');
  refusing.restore();
});

test('what is thrown, read; what is not worth a report among the unhandled rejections', () => {
  assert.deepEqual(describeError('plain'), { message: 'plain', stack: null });
  assert.deepEqual(describeError({ a: 1 }), { message: '{"a":1}', stack: null });
  assert.equal(describeError(new RangeError('r')).message, 'RangeError: r');
  assert.equal(worthReporting(new DOMException('x', 'AbortError')), false);
  assert.equal(worthReporting(new NetworkError('/Items')), false);
  assert.equal(worthReporting(new JellyfinError(401, '/Items')), false);
  assert.equal(worthReporting(new JellyfinError(503, '/Items')), false, 'the client reported it already');
  assert.equal(worthReporting(new JellyfinError(404, '/Items')), true);
  assert.equal(worthReporting(new TypeError('x')), true);
  assert.equal(worthReporting('a string'), true);
});
