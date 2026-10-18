// « Cette vidéo est convertie pour Firefox » (lib/playback/browserTip.ts, 23/10/2026): Firefox on Windows only, when the
// picture itself is converted, once per device.

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { browserTipSeen, markBrowserTipSeen, needsBrowserTip, transcodeReasons } from '../src/lib/playback/browserTip';
import { memoryStore } from '../src/lib/storage';

const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:158.0) Gecko/20100101 Firefox/158.0';
const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:158.0) Gecko/20100101 Firefox/158.0';
const CHROME_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const url = (reasons: string) => `/videos/a/master.m3u8?PlaySessionId=p&TranscodeReasons=${encodeURIComponent(reasons)}&ApiKey=t`;

test('transcodeReasons: Jellyfin\'s reasons, read from its stream\'s address', () => {
  assert.deepEqual(transcodeReasons(url('ContainerNotSupported,VideoCodecNotSupported')), ['ContainerNotSupported', 'VideoCodecNotSupported']);
  assert.deepEqual(transcodeReasons('https://tv.example/videos/a/master.m3u8?ApiKey=t'), []);
  assert.deepEqual(transcodeReasons(null), []);
});

test('needsBrowserTip: Firefox on Windows, its picture converted (not its sound nor its size)', () => {
  const video = url('ContainerNotSupported,AudioCodecNotSupported,VideoCodecNotSupported');
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_WINDOWS, method: 'Transcode', transcodingUrl: video }), true);
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_WINDOWS, method: 'Transcode', transcodingUrl: url('VideoBitDepthNotSupported') }), true);
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_WINDOWS, method: 'Transcode', transcodingUrl: url('ContainerNotSupported,AudioCodecNotSupported') }), false);
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_WINDOWS, method: 'Transcode', transcodingUrl: url('ContainerBitrateExceedsLimit') }), false);
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_WINDOWS, method: 'DirectPlay', transcodingUrl: video }), false);
  assert.equal(needsBrowserTip({ userAgent: FIREFOX_MAC, method: 'Transcode', transcodingUrl: video }), false);
  assert.equal(needsBrowserTip({ userAgent: CHROME_WINDOWS, method: 'Transcode', transcodingUrl: video }), false);
});

test('the tip once per device', () => {
  const store = memoryStore();
  assert.equal(browserTipSeen(store), false);
  markBrowserTipSeen(store);
  assert.equal(browserTipSeen(store), true);
});
