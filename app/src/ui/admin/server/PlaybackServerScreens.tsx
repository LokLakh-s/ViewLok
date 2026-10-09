// Lecture → Transcodage, Reprise, Streaming and Trickplay, as jellyfin-web 12.1 (src/apps/dashboard/routes/playback/),
// and Serveur Jellyfin → Réseau (routes/networking): their fields, their limits and when each shows (the hardware's
// own ones). Transcodage and Réseau edit the server's "encoding" and "network" parts, the others its configuration;
// a save puts only the changed fields over the configuration read again (lib/jellyfin/server/form.ts) - jellyfin-web
// sends back its whole form, and its Réseau page drops the fields it does not show.

import { t } from '@/i18n';
import type { Choice, Draft, FieldGroup } from '@/lib/jellyfin/server/form';
import { namedSource, systemSource } from '@/lib/jellyfin/server/sources';
import { ServerFormScreen } from './ServerForm';

/** jellyfin-web's hardware acceleration types (features/playback/constants/codecs.ts) and their decoders. */
const ACCELERATIONS: readonly Choice[] = [
  { value: 'none', label: 'server.transcoding.none' },
  { value: 'amf', text: 'AMD AMF' },
  { value: 'nvenc', text: 'Nvidia NVENC' },
  { value: 'qsv', text: 'Intel Quicksync (QSV)' },
  { value: 'vaapi', text: 'Video Acceleration API (VAAPI)' },
  { value: 'rkmpp', text: 'Rockchip MPP (RKMPP)' },
  { value: 'videotoolbox', text: 'Apple VideoToolBox' },
  { value: 'v4l2m2m', text: 'Video4Linux2 (V4L2)' },
];
const DECODERS: readonly { codec: string; name: string; types: readonly string[] }[] = [
  { codec: 'h264', name: 'H264', types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox', 'v4l2m2m'] },
  { codec: 'hevc', name: 'HEVC', types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'] },
  { codec: 'mpeg1video', name: 'MPEG1', types: ['rkmpp'] },
  { codec: 'mpeg2video', name: 'MPEG2', types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp'] },
  { codec: 'mpeg4', name: 'MPEG4', types: ['nvenc', 'rkmpp'] },
  { codec: 'vc1', name: 'VC1', types: ['amf', 'nvenc', 'qsv', 'vaapi'] },
  { codec: 'vp8', name: 'VP8', types: ['nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'] },
  { codec: 'vp9', name: 'VP9', types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'] },
  { codec: 'av1', name: 'AV1', types: ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'] },
];
/** The decoders of 10-bit HEVC and VP9, and of HEVC RExt. */
const TEN_BIT = ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp'];
const REXT = ['nvenc', 'qsv', 'vaapi'];
/** The types jellyfin-web calls "a hardware acceleration selected" (tone mapping on the GPU). */
const GPU = ['amf', 'nvenc', 'qsv', 'vaapi', 'rkmpp', 'videotoolbox'];

const accel = (d: Draft) => String(d.HardwareAccelerationType || 'none');
const is = (...types: string[]) => (d: Draft) => types.includes(accel(d));
const hardware = (d: Draft) => accel(d) !== 'none';
const gpu = (d: Draft) => GPU.includes(accel(d));
const softwareOrGpu = (d: Draft) => accel(d) === 'none' || gpu(d);

const plain = (...values: string[]): Choice[] => values.map((value) => ({ value, text: value }));

const TRANSCODING: FieldGroup[] = [
  {
    id: 'hardware',
    heading: 'server.transcoding.hardware',
    intro: 'server.transcoding.hardwareWarning',
    fields: [
      { key: 'HardwareAccelerationType', kind: 'select', choices: ACCELERATIONS, label: 'server.transcoding.acceleration', hint: 'server.transcoding.accelerationHint' },
      { key: 'VaapiDevice', kind: 'text', mono: true, label: 'server.transcoding.vaapiDevice', hint: 'server.transcoding.vaapiDeviceHint', when: is('vaapi') },
      { key: 'QsvDevice', kind: 'text', mono: true, label: 'server.transcoding.qsvDevice', hint: 'server.transcoding.qsvDeviceHint', when: is('qsv') },
    ],
  },
  {
    id: 'decoding',
    heading: 'server.transcoding.decoding',
    when: hardware,
    fields: [
      {
        key: 'HardwareDecodingCodecs', kind: 'flags', label: 'server.transcoding.decodingFor',
        choices: DECODERS.map((c) => ({ value: c.codec, text: c.name })),
        shown: (codec, d) => DECODERS.find((c) => c.codec === codec)!.types.includes(accel(d)),
      },
      { key: 'EnableDecodingColorDepth10Hevc', kind: 'check', label: 'server.transcoding.hevc10', when: is(...TEN_BIT) },
      { key: 'EnableDecodingColorDepth10Vp9', kind: 'check', label: 'server.transcoding.vp910', when: is(...TEN_BIT) },
      { key: 'EnableDecodingColorDepth10HevcRext', kind: 'check', label: 'server.transcoding.hevcRext10', when: is(...REXT) },
      { key: 'EnableDecodingColorDepth12HevcRext', kind: 'check', label: 'server.transcoding.hevcRext12', when: is(...REXT) },
      { key: 'EnableEnhancedNvdecDecoder', kind: 'check', label: 'server.transcoding.nvdec', hint: 'server.transcoding.nvdecHint', when: is('nvenc') },
      { key: 'PreferSystemNativeHwDecoder', kind: 'check', label: 'server.transcoding.nativeDecoder', when: is('qsv') },
    ],
  },
  {
    id: 'encoding',
    heading: 'server.transcoding.encoding',
    when: hardware,
    fields: [
      { key: 'EnableHardwareEncoding', kind: 'check', label: 'server.transcoding.hardwareEncoding' },
      { key: 'EnableIntelLowPowerH264HwEncoder', kind: 'check', label: 'server.transcoding.lowPowerH264', when: is('qsv', 'vaapi') },
      { key: 'EnableIntelLowPowerHevcHwEncoder', kind: 'check', label: 'server.transcoding.lowPowerHevc', hint: 'server.transcoding.lowPowerHint', when: is('qsv', 'vaapi') },
    ],
  },
  {
    id: 'formats',
    heading: 'server.transcoding.formats',
    intro: 'server.transcoding.formatsIntro',
    fields: [
      { key: 'AllowHevcEncoding', kind: 'check', label: 'server.transcoding.allowHevc' },
      { key: 'AllowAv1Encoding', kind: 'check', label: 'server.transcoding.allowAv1' },
    ],
  },
  {
    id: 'tonemapping',
    heading: 'server.transcoding.tonemapping',
    when: (d) => accel(d) !== 'v4l2m2m',
    fields: [
      { key: 'EnableVppTonemapping', kind: 'check', label: 'server.transcoding.vpp', hint: 'server.transcoding.vppHint', when: is('qsv', 'vaapi') },
      { key: 'VppTonemappingBrightness', kind: 'number', min: 0, max: 100, label: 'server.transcoding.vppBrightness', hint: 'server.transcoding.vppBrightnessHint', when: is('qsv', 'vaapi') },
      { key: 'VppTonemappingContrast', kind: 'number', min: 1, max: 2, label: 'server.transcoding.vppContrast', hint: 'server.transcoding.vppContrastHint', when: is('qsv', 'vaapi') },
      { key: 'EnableVideoToolboxTonemapping', kind: 'check', label: 'server.transcoding.videoToolbox', hint: 'server.transcoding.videoToolboxHint', when: is('videotoolbox') },
      { key: 'EnableTonemapping', kind: 'check', label: 'server.transcoding.tonemap', hint: 'server.transcoding.tonemapHint', when: gpu },
      {
        key: 'TonemappingAlgorithm', kind: 'select', label: 'server.transcoding.algorithm', hint: 'server.transcoding.algorithmHint', when: softwareOrGpu,
        choices: [{ value: 'none', label: 'server.transcoding.none' }, ...plain('clip', 'linear', 'gamma', 'reinhard', 'hable', 'mobius'), { value: 'bt2390', text: 'BT.2390' }],
      },
      {
        key: 'TonemappingMode', kind: 'select', label: 'server.transcoding.mode', hint: 'server.transcoding.modeHint', when: gpu,
        choices: [{ value: 'auto', label: 'server.transcoding.auto' }, { value: 'max', text: 'MAX' }, { value: 'rgb', text: 'RGB' }, { value: 'lum', text: 'LUM' }, { value: 'itp', text: 'ITP' }],
      },
      {
        key: 'TonemappingRange', kind: 'select', label: 'server.transcoding.range', hint: 'server.transcoding.rangeHint', when: softwareOrGpu,
        choices: [{ value: 'auto', label: 'server.transcoding.auto' }, { value: 'tv', text: 'TV' }, { value: 'pc', text: 'PC' }],
      },
      { key: 'TonemappingDesat', kind: 'number', min: 0, label: 'server.transcoding.desat', hint: 'server.transcoding.desatHint', when: softwareOrGpu },
      { key: 'TonemappingPeak', kind: 'number', min: 0, label: 'server.transcoding.peak', hint: 'server.transcoding.peakHint', when: softwareOrGpu },
      { key: 'TonemappingParam', kind: 'number', min: 0, empty: null, label: 'server.transcoding.param', hint: 'server.transcoding.paramHint', when: softwareOrGpu },
    ],
  },
  {
    id: 'cpu',
    heading: 'server.transcoding.cpu',
    fields: [
      {
        key: 'EncodingThreadCount', kind: 'select', numeric: true, label: 'server.transcoding.threads', hint: 'server.transcoding.threadsHint',
        choices: [{ value: '-1', label: 'server.transcoding.auto' }, ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), text: String(i + 1) })), { value: '0', label: 'server.transcoding.max' }],
      },
      { key: 'EncoderAppPathDisplay', kind: 'readonly', label: 'server.transcoding.ffmpeg', hint: 'server.transcoding.ffmpegHint' },
      { key: 'TranscodingTempPath', kind: 'path', label: 'server.transcoding.tempPath', hint: 'server.transcoding.tempPathHint' },
      { key: 'FallbackFontPath', kind: 'path', label: 'server.transcoding.fontPath', hint: 'server.transcoding.fontPathHint' },
      { key: 'EnableFallbackFont', kind: 'check', label: 'server.transcoding.fallbackFont', hint: 'server.transcoding.fallbackFontHint' },
    ],
  },
  {
    id: 'audio',
    heading: 'server.transcoding.audio',
    fields: [
      { key: 'EnableAudioVbr', kind: 'check', label: 'server.transcoding.vbr', hint: 'server.transcoding.vbrHint' },
      { key: 'DownMixAudioBoost', kind: 'number', min: 0.5, max: 3, label: 'server.transcoding.boost', hint: 'server.transcoding.boostHint' },
      {
        key: 'DownMixStereoAlgorithm', kind: 'select', label: 'server.transcoding.downmix', hint: 'server.transcoding.downmixHint',
        choices: [{ value: 'None', label: 'server.transcoding.none' }, ...plain('Dave750', 'NightmodeDialogue'), { value: 'Rfc7845', text: 'RFC7845' }, { value: 'Ac4', text: 'AC-4' }],
      },
      { key: 'HlsAudioSeekStrategy', kind: 'select', label: 'server.transcoding.seek', hint: 'server.transcoding.seekHint', choices: plain('TrimCopiedAudio', 'TranscodeAudio') },
    ],
  },
  {
    id: 'quality',
    heading: 'server.transcoding.quality',
    fields: [
      { key: 'MaxMuxingQueueSize', kind: 'int', min: 0, label: 'server.transcoding.muxing', hint: 'server.transcoding.muxingHint' },
      {
        key: 'EncoderPreset', kind: 'select', label: 'server.transcoding.preset', hint: 'server.transcoding.presetHint',
        choices: [{ value: 'auto', label: 'server.transcoding.auto' }, ...plain('veryslow', 'slower', 'slow', 'medium', 'fast', 'faster', 'veryfast', 'superfast', 'ultrafast')],
      },
      { key: 'H265Crf', kind: 'int', min: 0, max: 51, label: 'server.transcoding.h265Crf' },
      { key: 'H264Crf', kind: 'int', min: 0, max: 51, label: 'server.transcoding.h264Crf', hint: 'server.transcoding.crfHint' },
      {
        key: 'DeinterlaceMethod', kind: 'select', label: 'server.transcoding.deinterlace', hint: 'server.transcoding.deinterlaceHint',
        choices: [{ value: 'yadif', text: 'Yet Another DeInterlacing Filter (YADIF)' }, { value: 'bwdif', text: 'Bob Weaver DeInterlacing Filter (BWDIF)' }],
      },
      { key: 'DeinterlaceDoubleRate', kind: 'check', label: 'server.transcoding.doubleRate', hint: 'server.transcoding.doubleRateHint' },
    ],
  },
  {
    id: 'streams',
    heading: 'server.transcoding.streams',
    fields: [
      { key: 'EnableSubtitleExtraction', kind: 'check', label: 'server.transcoding.extraction', hint: 'server.transcoding.extractionHint' },
      { key: 'EnableThrottling', kind: 'check', label: 'server.transcoding.throttling', hint: 'server.transcoding.throttlingHint' },
      { key: 'EnableSegmentDeletion', kind: 'check', label: 'server.transcoding.segmentDeletion', hint: 'server.transcoding.segmentDeletionHint' },
      { key: 'ThrottleDelaySeconds', kind: 'int', min: 10, max: 3600, label: 'server.transcoding.throttleDelay', hint: 'server.transcoding.throttleDelayHint' },
      { key: 'SegmentKeepSeconds', kind: 'int', min: 10, max: 3600, label: 'server.transcoding.segmentKeep', hint: 'server.transcoding.segmentKeepHint' },
    ],
  },
];

export function TranscodingScreen() {
  return <ServerFormScreen title={t('admin.sections.playback')} subtitle={t('server.transcoding.subtitle')} groups={TRANSCODING} source={namedSource('encoding')} />;
}

const RESUME: FieldGroup[] = [
  {
    id: 'videos',
    heading: 'server.resume.videos',
    fields: [
      { key: 'MinResumePct', kind: 'int', min: 0, max: 100, label: 'server.resume.minPct', hint: 'server.resume.minPctHint' },
      { key: 'MaxResumePct', kind: 'int', min: 1, max: 100, label: 'server.resume.maxPct', hint: 'server.resume.maxPctHint' },
      { key: 'MinResumeDurationSeconds', kind: 'int', min: 0, label: 'server.resume.minDuration', hint: 'server.resume.minDurationHint' },
    ],
  },
  {
    id: 'audiobooks',
    heading: 'server.resume.audiobooks',
    fields: [
      { key: 'MinAudiobookResume', kind: 'int', min: 0, label: 'server.resume.minAudiobook', hint: 'server.resume.minAudiobookHint' },
      { key: 'MaxAudiobookResume', kind: 'int', min: 1, label: 'server.resume.maxAudiobook', hint: 'server.resume.maxAudiobookHint' },
    ],
  },
];

export function ResumeScreen() {
  return <ServerFormScreen title={t('admin.sections.playback')} subtitle={t('server.resume.subtitle')} groups={RESUME} source={systemSource} />;
}

const STREAMING: FieldGroup[] = [
  {
    id: 'internet',
    heading: 'server.streaming.internet',
    fields: [{ key: 'RemoteClientBitrateLimit', kind: 'number', min: 0, empty: 0, scale: 1e6, label: 'server.streaming.limit', hint: 'server.streaming.limitHint' }],
  },
];

export function StreamingScreen() {
  return <ServerFormScreen title={t('admin.sections.playback')} subtitle={t('server.streaming.subtitle')} groups={STREAMING} source={systemSource} />;
}

const T = 'TrickplayOptions.';
const TRICKPLAY: FieldGroup[] = [
  {
    id: 'hardware',
    heading: 'server.trickplay.hardware',
    fields: [
      { key: `${T}EnableHwAcceleration`, kind: 'check', label: 'server.trickplay.hwDecoding' },
      { key: `${T}EnableHwEncoding`, kind: 'check', label: 'server.trickplay.hwEncoding', hint: 'server.trickplay.hwEncodingHint' },
      { key: `${T}EnableKeyFrameOnlyExtraction`, kind: 'check', label: 'server.trickplay.keyFrames', hint: 'server.trickplay.keyFramesHint' },
    ],
  },
  {
    id: 'generation',
    heading: 'server.trickplay.generation',
    fields: [
      {
        key: `${T}ScanBehavior`, kind: 'select', label: 'server.trickplay.scan', hint: 'server.trickplay.scanHint',
        choices: [{ value: 'NonBlocking', label: 'server.trickplay.nonBlocking' }, { value: 'Blocking', label: 'server.trickplay.blocking' }],
      },
      {
        key: `${T}ProcessPriority`, kind: 'select', label: 'server.trickplay.priority', hint: 'server.trickplay.priorityHint',
        choices: (['High', 'AboveNormal', 'Normal', 'BelowNormal', 'Idle'] as const).map((p) => ({ value: p, label: `server.trickplay.priorities.${p}` as const })),
      },
      { key: `${T}Interval`, kind: 'int', min: 1, label: 'server.trickplay.interval', hint: 'server.trickplay.intervalHint' },
      { key: `${T}WidthResolutions`, kind: 'list', separator: 'comma', numeric: true, placeholder: '320', label: 'server.trickplay.widths', hint: 'server.trickplay.widthsHint' },
      { key: `${T}TileWidth`, kind: 'int', min: 1, label: 'server.trickplay.tileWidth', hint: 'server.trickplay.tileWidthHint' },
      { key: `${T}TileHeight`, kind: 'int', min: 1, label: 'server.trickplay.tileHeight', hint: 'server.trickplay.tileHeightHint' },
      { key: `${T}JpegQuality`, kind: 'int', min: 1, max: 100, label: 'server.trickplay.jpeg', hint: 'server.trickplay.jpegHint' },
      { key: `${T}Qscale`, kind: 'int', min: 2, max: 31, label: 'server.trickplay.qscale', hint: 'server.trickplay.qscaleHint' },
      { key: `${T}ProcessThreads`, kind: 'int', min: 0, label: 'server.trickplay.threads', hint: 'server.trickplay.threadsHint' },
    ],
  },
];

export function TrickplayScreen() {
  return <ServerFormScreen title={t('admin.sections.playback')} subtitle={t('server.trickplay.subtitle')} groups={TRICKPLAY} source={systemSource} />;
}

const NETWORK: FieldGroup[] = [
  {
    id: 'address',
    heading: 'server.network.address',
    intro: 'server.network.warning',
    fields: [
      { key: 'InternalHttpPort', kind: 'int', min: 1, max: 65535, label: 'server.network.httpPort', hint: 'server.network.httpPortHint' },
      { key: 'EnableHttps', kind: 'check', label: 'server.network.https', hint: 'server.network.httpsHint' },
      { key: 'InternalHttpsPort', kind: 'int', min: 1, max: 65535, label: 'server.network.httpsPort', hint: 'server.network.httpsPortHint' },
      { key: 'BaseUrl', kind: 'text', mono: true, label: 'server.network.baseUrl', hint: 'server.network.baseUrlHint' },
      { key: 'LocalNetworkAddresses', kind: 'list', separator: 'comma', label: 'server.network.bind', hint: 'server.network.bindHint' },
      { key: 'LocalNetworkSubnets', kind: 'list', separator: 'comma', label: 'server.network.lan', hint: 'server.network.lanHint' },
      { key: 'KnownProxies', kind: 'list', separator: 'comma', label: 'server.network.proxies', hint: 'server.network.proxiesHint' },
    ],
  },
  {
    id: 'httpsSettings',
    heading: 'server.network.httpsSettings',
    fields: [
      { key: 'RequireHttps', kind: 'check', label: 'server.network.requireHttps', hint: 'server.network.requireHttpsHint' },
      { key: 'CertificatePath', kind: 'path', files: true, label: 'server.network.certificate', hint: 'server.network.certificateHint' },
      { key: 'CertificatePassword', kind: 'secret', label: 'server.network.certificatePassword', hint: 'server.network.certificatePasswordHint' },
    ],
  },
  {
    id: 'remote',
    heading: 'server.network.remote',
    fields: [
      { key: 'EnableRemoteAccess', kind: 'check', label: 'server.network.remoteAccess', hint: 'server.network.remoteAccessHint' },
      { key: 'RemoteIPFilter', kind: 'list', separator: 'comma', label: 'server.network.filter', hint: 'server.network.filterHint' },
      {
        key: 'IsRemoteIPFilterBlacklist', kind: 'select', bool: true, label: 'server.network.filterMode',
        choices: [{ value: 'false', label: 'server.network.allowList' }, { value: 'true', label: 'server.network.denyList' }],
      },
      { key: 'PublicHttpPort', kind: 'int', min: 1, max: 65535, label: 'server.network.publicHttp', hint: 'server.network.publicHttpHint' },
      { key: 'PublicHttpsPort', kind: 'int', min: 1, max: 65535, label: 'server.network.publicHttps', hint: 'server.network.publicHttpsHint' },
    ],
  },
  {
    id: 'ip',
    heading: 'server.network.ip',
    fields: [
      { key: 'EnableIPv4', kind: 'check', label: 'server.network.ipv4' },
      { key: 'EnableIPv6', kind: 'check', label: 'server.network.ipv6' },
    ],
  },
  {
    id: 'discovery',
    heading: 'server.network.discovery',
    fields: [{ key: 'AutoDiscovery', kind: 'check', label: 'server.network.autoDiscovery', hint: 'server.network.autoDiscoveryHint' }],
  },
  {
    id: 'published',
    heading: 'server.network.published',
    fields: [{ key: 'PublishedServerUriBySubnet', kind: 'list', separator: 'line', placeholder: 'all=https://tv.example.org', label: 'server.network.publishedUris', hint: 'server.network.publishedUrisHint' }],
  },
];

export function NetworkScreen() {
  return <ServerFormScreen title={t('admin.sections.general')} subtitle={t('server.network.subtitle')} groups={NETWORK} source={namedSource('network')} />;
}
