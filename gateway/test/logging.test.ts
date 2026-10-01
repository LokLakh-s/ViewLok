// The gateway's log for fixing bugs: daily files that outlive the container (logfiles.ts), one line
// per request with the app and the member (requestlog.ts), the apps' own reports (clientlog.ts,
// POST /ClientLog), every playback and how it streams (watch/playback.ts). Never a token.
//
// Run with: npm test

import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseClientReport, redactSecrets } from '../src/clientlog.js';
import { LogFiles, localDay, tee } from '../src/logfiles.js';
import { appOf, redactUrl } from '../src/requestlog.js';
import { PlaybackTracker, playbackFacts } from '../src/watch/playback.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const m = await startMembers();
const alice = m.member('alice');
const lines = () => m.logs.map((l) => JSON.parse(l));

test('log files: one a day, owner only, the days past the retention deleted', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'lv-logs-')), 'logs');
  let now = new Date(2026, 9, 9, 23, 59);
  const files = new LogFiles({ dir, retentionDays: 3, now: () => now });
  files.write('a\n');
  writeFileSync(join(dir, 'gateway-2026-10-06.log'), 'old\n');
  writeFileSync(join(dir, 'gateway-2026-10-07.log'), 'kept\n');
  writeFileSync(join(dir, 'notes.txt'), 'not a log\n');
  now = new Date(2026, 9, 10, 0, 1);
  files.write('b\n');
  files.write('c\n');
  files.close();
  assert.equal(readFileSync(join(dir, 'gateway-2026-10-09.log'), 'utf8'), 'a\n');
  assert.equal(readFileSync(join(dir, 'gateway-2026-10-10.log'), 'utf8'), 'b\nc\n');
  assert.deepEqual(readdirSync(dir).sort(), ['gateway-2026-10-09.log', 'gateway-2026-10-10.log', 'notes.txt'],
    '3 days kept (08 to 10): the 06 and 07 go, other files stay');
  assert.equal(statSync(join(dir, 'gateway-2026-10-10.log')).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(localDay(new Date(2026, 0, 5)), '2026-01-05');
});

test('log files: a folder that cannot be made loses no line on stdout, and throws nothing', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'lv-logs-')), 'a-file');
  writeFileSync(file, '');
  const out: string[] = [];
  const sink = tee({ write: (l) => void out.push(l) }, new LogFiles({ dir: join(file, 'logs'), retentionDays: 14 }));
  sink.write('x\n');
  assert.deepEqual(out, ['x\n']);
  assert.ok(!existsSync(join(file, 'logs')));
});

test('request line: the URL without its secrets, the app from its header', () => {
  assert.equal(redactUrl('/Videos/1/master.m3u8?ApiKey=abc123&MediaSourceId=9&api_key=x'), '/Videos/1/master.m3u8?ApiKey=***&MediaSourceId=9&api_key=***');
  assert.equal(redactUrl('/cb?code=s3cr3t&state=1&languageCode=fr'), '/cb?code=***&state=1&languageCode=fr');
  assert.deepEqual(appOf('MediaBrowser Client="ViewLok", Device="Pixel 7", DeviceId="d1", Version="0.9.0", Token="t0k3n"'),
    { client: 'ViewLok', version: '0.9.0', device: 'Pixel 7', deviceId: 'd1' });
  assert.equal(appOf('Bearer xyz'), null);
  assert.equal(appOf(undefined), null);
});

test('request line: one per request, with the app, the member and the status; no token', async () => {
  m.logs.length = 0;
  const r = await m.get('/Watchlist?api_key=leak', alice);
  assert.equal(r.status, 200);
  const line = lines().find((l) => l.msg === 'request');
  assert.ok(line, 'logged');
  assert.equal(line.request.method, 'GET');
  assert.equal(line.request.url, '/Watchlist?api_key=***');
  assert.equal(line.request.user, 'alice');
  assert.deepEqual([line.request.app.client, line.request.app.version, line.request.app.device], ['ViewLok', '0.7.0', 'Phone']);
  assert.equal(line.status, 200);
  assert.equal(typeof line.ms, 'number');
  assert.ok(!lines().some((l) => l.msg === 'incoming request' || l.msg === 'request completed'), "Fastify's own lines are off");
  const token = /Token="([^"]+)"/.exec(alice.header)![1]!;
  assert.ok(!m.logs.some((l) => l.includes(token) || l.includes('leak')), 'no token in the log');

  m.logs.length = 0;
  assert.equal((await m.get('/Watchlist', null)).status, 401);
  const refused = lines().find((l) => l.msg === 'request');
  assert.equal(refused.status, 401);
  assert.equal(refused.request.user, undefined);

  m.logs.length = 0;
  await m.get('/health', null);
  assert.equal(m.logs.length, 0, 'the probe stays quiet while healthy');
});

test('app reports: masked, bounded, kept to their fields', () => {
  assert.equal(parseClientReport({}), null);
  assert.equal(parseClientReport({ Message: '   ' }), null);
  assert.equal(parseClientReport([1]), null);
  const r = parseClientReport({
    Kind: 'render', Message: 'View config not found for name input', Stack: 'at RequestDialog\n'.repeat(1000),
    Route: '/title/tv/1', Platform: 'android', Os: 'Android 11', AppVersion: '0.9.0', Count: 3,
    Context: { status: 500, url: 'https://jellyfin.example/Videos/1/master.m3u8?ApiKey=abcdef', ok: false, nested: { no: 1 }, n: Infinity },
    Extra: 'dropped',
  })!;
  assert.equal(r.kind, 'render');
  assert.equal(r.stack!.length, 6001, 'cut, with an ellipsis');
  assert.deepEqual(r.context, { status: 500, url: 'https://jellyfin.example/Videos/1/master.m3u8?ApiKey=***', ok: false });
  assert.equal(r.count, 3);
  assert.equal(parseClientReport({ Kind: 'whatever', Message: 'x' })!.kind, 'error');
  assert.equal(redactSecrets('MediaBrowser Client="ViewLok", Token="abc"'), 'MediaBrowser Client="ViewLok", Token="***"');
  assert.equal(redactSecrets('Authorization: Bearer abc.def-ghi'), 'Authorization: Bearer ***');
  assert.equal(redactSecrets('id eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl end'), 'id *** end');
  assert.equal(redactSecrets('languageCode=fr&code=xyz'), 'languageCode=fr&code=***');
});

test('POST /ClientLog: logged with the member and the app; anyone may post; a flood is cut', async () => {
  m.logs.length = 0;
  const r = await m.post('/ClientLog', alice, { Kind: 'crash', Message: 'TypeError: x is undefined', Platform: 'android', AppVersion: '0.9.0' });
  assert.equal(r.status, 204);
  const line = lines().find((l) => l.msg === 'app report');
  assert.equal(line.level, 40);
  assert.equal(line.report.message, 'TypeError: x is undefined');
  assert.equal(line.report.platform, 'android');
  assert.equal(line.request.user, 'alice');
  assert.equal(line.request.app.client, 'ViewLok');

  assert.equal((await m.post('/ClientLog', null, { Kind: 'warning', Message: 'before sign-in' })).status, 204);
  assert.equal(lines().filter((l) => l.msg === 'app report').at(-1).level, 30, 'a warning is information');
  assert.equal((await m.post('/ClientLog', null, { Nope: 1 })).status, 400);

  let status = 0;
  for (let i = 0; i < 40 && status !== 429; i++) status = (await m.post('/ClientLog', null, { Message: `again ${i}` })).status;
  assert.equal(status, 429, '30 a minute per address');
});

test('playbacks: how they stream, and a change of it reported at once', () => {
  let now = 0;
  const t = new PlaybackTracker({ now: () => now, progressEveryMs: 60_000 });
  const session = (state: Record<string, unknown>, transcoding?: Record<string, unknown>) => [{
    Id: 's1', UserId: 'a'.repeat(32), UserName: 'alice', Client: 'ViewLok', ApplicationVersion: '0.9.0', DeviceId: 'd', DeviceName: 'Pixel 7',
    NowPlayingItem: { Id: 'b'.repeat(32), Name: 'Pilot', Type: 'Episode', SeriesId: 'c'.repeat(32), SeriesName: 'Silo', ParentIndexNumber: 1, IndexNumber: 2 },
    PlayState: { PositionTicks: 0, IsPaused: false, ...state },
    ...(transcoding ? { TranscodingInfo: transcoding } : {}),
  }];
  const [start] = t.update(session({ PlayMethod: 'DirectPlay', AudioStreamIndex: 1 }));
  assert.equal(start!.appVersion, '0.9.0');
  assert.deepEqual(start!.stream, { method: 'DirectPlay', mediaSourceId: null, audioStreamIndex: 1, subtitleStreamIndex: null, transcode: null });

  now = 5000;
  const [changed] = t.update(session({ PlayMethod: 'Transcode', AudioStreamIndex: 2, PositionTicks: 5e7 }, {
    TranscodeReasons: ['AudioCodecNotSupported'], AudioCodec: 'aac', VideoCodec: 'h264', Container: 'ts', IsVideoDirect: true, IsAudioDirect: false, HardwareAccelerationType: 'nvenc',
  }));
  assert.equal(changed!.kind, 'playback-progress');
  assert.equal(changed!.streamChanged, true, 'not held back by the 60 s throttle');
  const facts = playbackFacts(changed!);
  assert.equal(facts.item.name, 'Silo S1E2 Pilot');
  assert.equal(facts.method, 'Transcode');
  assert.deepEqual(facts.transcode, { reasons: ['AudioCodecNotSupported'], video: 'h264', audio: 'aac', container: 'ts', videoDirect: true, audioDirect: false, hardware: 'nvenc' });
  assert.deepEqual(facts.app, { client: 'ViewLok', version: '0.9.0', device: 'Pixel 7' });
  assert.equal(facts.positionMin, 0.08);
  assert.equal(facts.watchedMin, 0.08);

  now = 6000;
  assert.deepEqual(t.update(session({ PlayMethod: 'Transcode', AudioStreamIndex: 2, PositionTicks: 6e7 }, {
    TranscodeReasons: ['AudioCodecNotSupported'], AudioCodec: 'aac', VideoCodec: 'h264', Container: 'ts', IsVideoDirect: true, IsAudioDirect: false, HardwareAccelerationType: 'nvenc',
  })), [], 'the same stream: throttled as before');
  assert.equal(t.update([])[0]!.kind, 'playback-stopped');
});

await run(() => m.close());
