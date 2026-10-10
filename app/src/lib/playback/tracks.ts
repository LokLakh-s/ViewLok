// Which audio and subtitle tracks to play, and how they read in the menus.
//
// The member's own Jellyfin settings decide (UserConfiguration: audio language, "play
// the default track", subtitle language and mode). Jellyfin applies them itself when it
// sends an item (MediaSource.DefaultAudioStreamIndex / DefaultSubtitleStreamIndex), with
// the tracks the member chose last time on top: that answer comes first, as in
// jellyfin-web. The same rules, ported from the server (Emby.Server.Implementations/
// Library/MediaStreamSelector.cs, Jellyfin 12.1), decide when the server said nothing,
// or when the audio track was chosen another way.

import { locale, t } from '@/i18n';
import type { MediaSourceInfo, MediaStream, SubtitleMode, UserConfiguration } from '../jellyfin/types';
import { NO_SUBTITLE } from './stream';

/** ISO 639-1, 639-2/B, 639-2/T (when it differs): the languages likely on this server. */
const LANGUAGES = `fr fre fra|en eng|de ger deu|es spa|it ita|pt por|nl dut nld|ja jpn|zh chi zho|ko kor|ru rus|ar ara
|sv swe|no nor|nb nob|nn nno|da dan|fi fin|pl pol|cs cze ces|sk slo slk|el gre ell|he heb|hi hin|tr tur|hu hun
|ro rum ron|uk ukr|bg bul|hr hrv|sr srp|sl slv|et est|lv lav|lt lit|is ice isl|ga gle|ca cat|eu baq eus|gl glg
|fa per fas|th tha|vi vie|id ind|ms may msa|ta tam|te tel|bn ben|ur urd|sq alb sqi|mk mac mkd|hy arm hye
|ka geo kat|cy wel cym|br bre|co cos|oc oci|la lat|tl tgl|af afr|sw swa|bs bos|be bel|kk kaz|mn mon|ne nep`
  .split('|').map((row) => row.trim().split(/\s+/));

function languageRow(code: string): string[] | undefined {
  const c = code.toLowerCase();
  return LANGUAGES.find((row) => row.includes(c));
}

/**
 * A language preference as the server compares it (NormalizeLanguage): a known language
 * becomes its three-letter codes ("fr", "fre" or "fra" → ["fre", "fra"]); anything else
 * stays as it is; nothing means no preference.
 */
export function normalizeLanguage(pref: string | null | undefined): string[] {
  if (!pref) return [];
  const row = languageRow(pref);
  return row ? row.slice(1) : [pref];
}

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

const inList = (list: string[], value: string | null | undefined) => list.some((l) => sameText(l, value));

/** An empty preference means "any language" (MatchesPreferredLanguage). */
const matchesPreferred = (language: string | null | undefined, prefs: string[]) => prefs.length === 0 || inList(prefs, language);

const UNDEFINED_LANGUAGES = ['und', 'unknown', 'undetermined', 'mul', 'zxx'];
const isUndefinedLanguage = (language: string | null | undefined) => !language || inList(UNDEFINED_LANGUAGES, language);

/** GetStreamScore: language rank first, then forced, default, external-capable, text, external. */
function streamScore(s: MediaStream, prefs: string[]): number {
  const index = prefs.findIndex((p) => sameText(p, s.Language));
  let score = index === -1 ? 1 : 101 - index;
  score = score * 10 + (s.IsForced ? 2 : 1);
  score = score * 10 + (s.IsDefault ? 2 : 1);
  score = score * 10 + (s.SupportsExternalStream ? 2 : 1);
  score = score * 10 + (s.IsTextSubtitleStream ? 2 : 1);
  score = score * 10 + (s.IsExternal ? 2 : 1);
  return score;
}

/** A stable sort on keys, highest first (LINQ's OrderByDescending().ThenByDescending()). */
function sortDesc<T>(items: T[], ...keys: ((x: T) => number | boolean)[]): T[] {
  return [...items].sort((a, b) => {
    for (const key of keys) {
      const d = Number(key(b)) - Number(key(a));
      if (d) return d;
    }
    return 0;
  });
}

const ofType = (streams: MediaStream[], type: 'Audio' | 'Subtitle') => streams.filter((s) => s.Type === type);

/** The audio track the member's settings pick (GetDefaultAudioStreamIndex, SetDefaultAudioStreamIndex). */
export function defaultAudioIndex(streams: MediaStream[], config: UserConfiguration): number | null {
  const preferDefault = config.PlayDefaultAudioTrack !== false;
  const audio = ofType(streams, 'Audio');
  if (config.AudioLanguagePreference === 'OriginalLanguage') {
    // The server knows the title's original language; here, the stream flagged as such.
    const original = audio.find((s) => s.IsOriginal);
    if (original && !preferDefault) return original.Index;
    const prefs = original?.Language ? normalizeLanguage(original.Language) : [];
    return pickAudio(audio, prefs, preferDefault);
  }
  return pickAudio(audio, normalizeLanguage(config.AudioLanguagePreference), preferDefault);
}

function pickAudio(audio: MediaStream[], prefs: string[], preferDefault: boolean): number | null {
  const sorted = sortDesc(audio, (s) => streamScore(s, prefs));
  if (preferDefault) {
    const flagged = sorted.find((s) => s.IsDefault);
    if (flagged) return flagged.Index;
  }
  return sorted[0]?.Index ?? null;
}

/** Forced tracks in a preferred language, or without one (BehaviorOnlyForced). */
function onlyForced(sorted: MediaStream[], prefs: string[]): MediaStream[] {
  return sortDesc(
    sorted.filter((s) => s.IsForced && (matchesPreferred(s.Language, prefs) || isUndefinedLanguage(s.Language))),
    (s) => matchesPreferred(s.Language, prefs),
    (s) => isUndefinedLanguage(s.Language),
  );
}

/**
 * The subtitles the member's settings pick, or NO_SUBTITLE (GetDefaultSubtitleStreamIndex):
 * - None: never;
 * - Default: an external file, else a track flagged default or forced;
 * - Always: a full track in a preferred language, else as OnlyForced;
 * - OnlyForced: a forced track in a preferred language (or of no language);
 * - Smart: when the audio is not in a preferred subtitle language, a track in one;
 *   otherwise as OnlyForced.
 */
export function defaultSubtitleIndex(streams: MediaStream[], config: UserConfiguration, audioLanguage: string | null | undefined): number {
  const mode = (config.SubtitleMode ?? 'Default') as SubtitleMode;
  if (mode === 'None') return NO_SUBTITLE;
  const prefs = normalizeLanguage(config.SubtitleLanguagePreference);
  const sorted = sortDesc(
    ofType(streams, 'Subtitle'),
    (s) => !!s.IsExternal,
    (s) => !!s.IsDefault,
    (s) => !s.IsForced && matchesPreferred(s.Language, prefs),
    (s) => !!s.IsForced && matchesPreferred(s.Language, prefs),
    (s) => !!s.IsForced && isUndefinedLanguage(s.Language),
    (s) => !!s.IsForced,
  );
  let stream: MediaStream | undefined;
  switch (mode) {
    case 'Default':
      stream = sorted.find((s) => s.IsExternal || s.IsDefault || s.IsForced);
      break;
    case 'Smart':
      stream = inList(prefs, audioLanguage)
        ? onlyForced(sorted, prefs)[0]
        : sorted.find((s) => matchesPreferred(s.Language, prefs));
      break;
    case 'Always':
      stream = sorted.find((s) => !s.IsForced && matchesPreferred(s.Language, prefs)) ?? onlyForced(sorted, prefs)[0];
      break;
    case 'OnlyForced':
      stream = onlyForced(sorted, prefs)[0];
      break;
    default:
      stream = undefined;
  }
  return stream?.Index ?? NO_SUBTITLE;
}

export interface TrackChoice {
  audio: number | null;
  /** A subtitle stream's index, or NO_SUBTITLE. */
  subtitle: number;
}

export interface TrackHints {
  audio?: number | null;
  subtitle?: number | null;
}

const isAudio = (streams: MediaStream[], i: number | null | undefined): i is number =>
  typeof i === 'number' && streams.some((s) => s.Index === i && s.Type === 'Audio');
const isSubtitle = (streams: MediaStream[], i: number | null | undefined): i is number =>
  i === NO_SUBTITLE || (typeof i === 'number' && streams.some((s) => s.Index === i && s.Type === 'Subtitle'));

/**
 * The tracks to start with, first valid answer wins:
 * 1. asked for (the address, the menus);
 * 2. carried over from the previous episode (see carryOverTracks);
 * 3. the server's choice for this member (settings + remembered tracks);
 * 4. the member's settings, applied here.
 * The subtitles follow the server's choice only with its audio choice (Smart mode
 * depends on the audio language).
 */
export function initialTracks(o: {
  streams: MediaStream[];
  config: UserConfiguration;
  server?: TrackHints | null;
  requested?: TrackHints;
  carried?: TrackHints;
}): TrackChoice {
  const { streams, config } = o;
  const fromServer = isAudio(streams, o.server?.audio);
  let audio: number | null;
  let audioFromServer = false;
  if (isAudio(streams, o.requested?.audio)) audio = o.requested.audio;
  else if (isAudio(streams, o.carried?.audio)) audio = o.carried.audio;
  else if (fromServer) { audio = o.server!.audio!; audioFromServer = true; }
  else audio = defaultAudioIndex(streams, config);

  let subtitle: number;
  if (isSubtitle(streams, o.requested?.subtitle)) subtitle = o.requested.subtitle;
  else if (isSubtitle(streams, o.carried?.subtitle)) subtitle = o.carried.subtitle;
  else if (audioFromServer) subtitle = isSubtitle(streams, o.server?.subtitle) ? o.server!.subtitle! : NO_SUBTITLE;
  else {
    const language = streams.find((s) => s.Index === audio)?.Language;
    subtitle = defaultSubtitleIndex(streams, config, language);
  }
  return { audio, subtitle };
}

/**
 * The track of the next episode most like the one played in the previous episode
 * (jellyfin-web's rankStreamType): same codec +1, same rank among its kind +1, same
 * title +2, same language +2; at least 3 to count. NO_SUBTITLE stays NO_SUBTITLE.
 */
export function carryTrack(prev: MediaStream[], prevIndex: number, next: MediaStream[], type: 'Audio' | 'Subtitle'): number | undefined {
  if (prevIndex === NO_SUBTITLE) return type === 'Subtitle' ? NO_SUBTITLE : undefined;
  const prevOfType = ofType(prev, type);
  const prevRank = prevOfType.findIndex((s) => s.Index === prevIndex);
  const before = prevOfType[prevRank];
  if (!before) return undefined;
  let best: number | undefined;
  let bestScore = 0;
  ofType(next, type).forEach((s, rank) => {
    let score = 0;
    if (before.Codec === s.Codec) score += 1;
    if (prevRank === rank) score += 1;
    if (before.DisplayTitle && before.DisplayTitle === s.DisplayTitle) score += 2;
    if (before.Language && before.Language !== 'und' && before.Language === s.Language) score += 2;
    if (score > bestScore && score >= 3) {
      bestScore = score;
      best = s.Index;
    }
  });
  return best;
}

// A subtitle file added to the video (lib/subtitles.ts download): Jellyfin 12.1 re-reads the item, lists the external
// subtitles first and numbers every stream again (FFProbeVideoInfo), so one added shifts all the others, those of the
// file included (checked on a throwaway 12.1, 12/10/2026). An external stream is found again by its file, a stream of
// the file by its rank among them.
const fileKey = (s: MediaStream) => s.Path ?? [s.Type, s.Codec, s.Language, s.Title, s.DisplayTitle].join('|');
const inFile = (streams: MediaStream[]) => streams.filter((s) => !s.IsExternal).sort((a, b) => a.Index - b.Index);

/** The index a stream has once the item was read again; null when it is gone. */
export function sameStreamIndex(prev: MediaStream[], next: MediaStream[], index: number): number | null {
  const old = prev.find((s) => s.Index === index);
  if (!old) return null;
  if (old.IsExternal) return next.find((s) => s.IsExternal && s.Type === old.Type && fileKey(s) === fileKey(old))?.Index ?? null;
  const found = inFile(next)[inFile(prev).indexOf(old)];
  return found && found.Type === old.Type && found.Codec === old.Codec && found.Language === old.Language ? found.Index : null;
}

/** The external subtitles listed now and not before (those just added): in that language first, if several. */
export function addedSubtitle(prev: MediaStream[], next: MediaStream[], language?: string | null): MediaStream | null {
  const known = new Set(prev.filter((s) => s.IsExternal && s.Type === 'Subtitle').map(fileKey));
  const added = next.filter((s) => s.IsExternal && s.Type === 'Subtitle' && !known.has(fileKey(s)));
  const row = language ? languageRow(language) : undefined;
  return added.find((s) => !!row && !!s.Language && row.includes(s.Language.toLowerCase())) ?? added[0] ?? null;
}

/** The previous episode's tracks, for the next one, as far as the member wants them kept. */
export function carryOverTracks(
  prev: { streams: MediaStream[]; audio: number | null; subtitle: number },
  next: MediaStream[],
  config: UserConfiguration,
): TrackHints {
  const out: TrackHints = {};
  if (config.RememberAudioSelections !== false && prev.audio !== null) out.audio = carryTrack(prev.streams, prev.audio, next, 'Audio');
  if (config.RememberSubtitleSelections !== false) out.subtitle = carryTrack(prev.streams, prev.subtitle, next, 'Subtitle');
  return out;
}

// ------------------------------------------------------------------ how tracks read

/** "Français", "Anglais"; null when unknown. */
export function languageName(code: string | null | undefined): string | null {
  if (!code || isUndefinedLanguage(code)) return null;
  const tag = languageRow(code)?.[0] ?? (code.length === 2 ? code.toLowerCase() : null);
  if (!tag) return null;
  try {
    const name = new Intl.DisplayNames([locale()], { type: 'language' }).of(tag);
    if (!name || name === tag) return null;
    return name.charAt(0).toLocaleUpperCase(locale()) + name.slice(1);
  } catch {
    return null;
  }
}

const AUDIO_CODECS: Record<string, string> = {
  aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital+', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC',
  opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', pcm_s16le: 'PCM', pcm_s24le: 'PCM', alac: 'ALAC',
};
const SUBTITLE_CODECS: Record<string, string> = {
  subrip: 'SRT', srt: 'SRT', ass: 'ASS', ssa: 'SSA', webvtt: 'WebVTT', vtt: 'WebVTT', mov_text: 'TX3G',
  pgssub: 'PGS', dvd_subtitle: 'VobSub', dvdsub: 'VobSub', dvb_subtitle: 'DVB',
};

function channelsLabel(n: number | null | undefined): string | null {
  if (!n) return null;
  if (n === 1) return t('player.tracks.mono');
  if (n === 2) return t('player.tracks.stereo');
  if (n === 6) return '5.1';
  if (n === 8) return '7.1';
  return t('player.tracks.channels', { count: n });
}

export interface TrackOption {
  index: number;
  /** The language (from the file, else as read by ViewLok's server), else the title, else "Langue inconnue (piste 2)". */
  label: string;
  /** What the title adds (a variant: "VFF", "Europe"), the format, the channels. */
  detail: string | null;
  isDefault: boolean;
  isForced: boolean;
  /** For the deaf and hard of hearing (SDH): flagged by Jellyfin, said by the title, or seen in the text. */
  isHearingImpaired: boolean;
}

/** What ViewLok's server learned of a subtitle track by reading it (lib/subtitleInsights.ts). */
export interface TrackInsight {
  /** ISO 639-2, when the file says none. */
  language?: string | null;
  hearingImpaired?: boolean;
  /** Translated by ViewLok's local LLM (gateway/src/subtitles/translator.ts): called "<language> (auto)". */
  machineTranslated?: boolean;
}

// Words of a track title that say what the badges already say, or the format: left out of the detail. Word edges
// in Unicode terms (JavaScript's \b knows no accents: "forcé").
const words = (alternatives: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, flags);
const HEARING_IMPAIRED = words('sdh|cc|hoh|hi|closed[ -]?captions?|malentendants?|sourds?');
const FORCED = words('forced|forc[ée]e?s?');
const NOISE = words('sdh|cc|hoh|hi|closed[ -]?captions?|malentendants?|sourds?(?: et)?|forced|forc[ée]e?s?|full|complete?|complets?|default|d[ée]faut|srt|subrip|ass|ssa|pgs|pgssub|vobsub|webvtt|vtt|sub(?:title)?s?|sous[- ]titres?', 'giu');

/** The title without what the label and the badges say already; null when nothing is left. */
function titleRest(title: string | null, language: string | null, code: string | null | undefined): string | null {
  if (!title) return null;
  let rest = title.replace(NOISE, ' ');
  const names = [language, languageName(code), ...(languageRow(code ?? '') ?? [])].filter((x): x is string => !!x);
  // The language in this app's words and in English, French and its codes ("French", "Français", "fre").
  for (const lang of ['en', 'fr']) {
    try {
      const tag = languageRow(code ?? '')?.[0];
      const n = tag ? new Intl.DisplayNames([lang], { type: 'language' }).of(tag) : null;
      if (n) names.push(n);
    } catch {
      // no Intl.DisplayNames: the app's own name is enough
    }
  }
  for (const n of names) rest = rest.replace(words(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), ' ');
  rest = rest.replace(/[()[\]{}]/g, ' ').replace(/\s*[-–\u2014|/,·:]+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return rest.length > 0 ? rest : null;
}

function describe(s: MediaStream, rank: number, type: 'Audio' | 'Subtitle', insight?: TrackInsight): TrackOption {
  const code = s.Language && !isUndefinedLanguage(s.Language) ? s.Language : insight?.language ?? null;
  const language = languageName(code);
  const title = s.Title?.trim() || null;
  const isHearingImpaired = type === 'Subtitle' && (!!s.IsHearingImpaired || (!!title && HEARING_IMPAIRED.test(title)) || !!insight?.hearingImpaired);
  const isForced = !!s.IsForced || (type === 'Subtitle' && !!title && FORCED.test(title));
  const unknown = type === 'Subtitle' ? t('player.tracks.unknown', { n: rank + 1 }) : t('player.tracks.track', { n: rank + 1 });
  const label = type === 'Subtitle' && insight?.machineTranslated && language ? t('player.tracks.auto', { language }) : language ?? title ?? unknown;
  const codec = s.Codec ? (type === 'Audio' ? AUDIO_CODECS : SUBTITLE_CODECS)[s.Codec.toLowerCase()] ?? s.Codec.toUpperCase() : null;
  const extra = language ? (type === 'Subtitle' ? titleRest(title, language, code) : title && !sameText(title, language) ? title : null) : null;
  const parts = [extra, codec, type === 'Audio' ? channelsLabel(s.Channels) : null].filter((x): x is string => !!x);
  return { index: s.Index, label, detail: parts.length ? parts.join(' · ') : null, isDefault: !!s.IsDefault, isForced, isHearingImpaired };
}

/**
 * A media source's audio or subtitle tracks, in their order, as the menus list them; `insights`: what ViewLok's
 * server read of subtitle tracks the file says little about, by stream index.
 */
export function trackOptions(source: MediaSourceInfo | null | undefined, type: 'Audio' | 'Subtitle', insights?: Record<number, TrackInsight>): TrackOption[] {
  return ofType(source?.MediaStreams ?? [], type).map((s, rank) => describe(s, rank, type, insights?.[s.Index]));
}
