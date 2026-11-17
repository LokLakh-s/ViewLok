// Subtitles translated into French by a local LLM while a member watches (asked 17/11/2026, docs/SOUS-TITRES-AUTO.md):
// the pure part, without network.
//   - the source: a text track, not forced, in a known language other than French; English first, then a track not for
//     the deaf;
//   - a SubRip text read as cues, their tags dropped (a cue wholly in italics noted, put back after);
//   - the batch to translate next: from the cue the member watches, the ones not translated yet that follow it;
//   - what the model is asked, and its answer matched back by cue id: a model asked for "N strings" merges or splits
//     lines and keeps the count, so that the cues drift (seen on 17/11/2026); by id, none did;
//   - the French text wrapped (two lines of 42 signs) and written as SubRip again.

export interface SourceCue {
  /** Seconds. */
  start: number;
  end: number;
  /** One line, without tags. */
  text: string;
  /** The whole cue was in italics. */
  italic: boolean;
}

/** A subtitle stream as Jellyfin lists it (MediaSources[].MediaStreams[]). */
export interface SubtitleStream {
  Index: number;
  Type: string;
  Language?: string | null;
  IsTextSubtitleStream?: boolean;
  IsForced?: boolean;
  IsHearingImpaired?: boolean;
  IsExternal?: boolean;
  Path?: string | null;
}

/** What ViewLok read of a track (service.ts insights): its language when the file says none, SDH. */
export interface TrackReading {
  language: string | null;
  hearingImpaired: boolean;
}

const UNDEFINED = new Set(['', 'und', 'unknown', 'undetermined', 'mul', 'zxx']);
const FRENCH = new Set(['fre', 'fra', 'fr', 'french', 'français', 'francais']);

/** A stream's language: the file's, else the one ViewLok read; null when unknown. */
function languageOf(s: SubtitleStream, readings: ReadonlyMap<number, TrackReading>): string | null {
  const own = (s.Language ?? '').trim().toLowerCase();
  if (!UNDEFINED.has(own)) return own;
  return readings.get(s.Index)?.language?.toLowerCase() ?? null;
}

export const isFrench = (language: string | null | undefined) => FRENCH.has((language ?? '').trim().toLowerCase());

/** Whether the video has French subtitles already (text or pictures, by the file or as ViewLok read them). */
export function hasFrenchSubtitles(streams: readonly SubtitleStream[], readings: ReadonlyMap<number, TrackReading>): boolean {
  return streams.some((s) => s.Type === 'Subtitle' && isFrench(languageOf(s, readings)));
}

/** The track to translate from; null when none can be. */
export function chooseSource(streams: readonly SubtitleStream[], readings: ReadonlyMap<number, TrackReading>): { index: number; language: string } | null {
  const candidates = streams
    .filter((s) => s.Type === 'Subtitle' && s.IsTextSubtitleStream === true && s.IsForced !== true)
    .map((s) => ({ s, language: languageOf(s, readings), deaf: s.IsHearingImpaired === true || readings.get(s.Index)?.hearingImpaired === true }))
    .filter((c): c is { s: SubtitleStream; language: string; deaf: boolean } => !!c.language && !isFrench(c.language));
  const english = (l: string) => l === 'eng' || l === 'en' || l === 'english';
  candidates.sort((a, b) => Number(english(b.language)) - Number(english(a.language)) || Number(a.deaf) - Number(b.deaf) || a.s.Index - b.s.Index);
  const best = candidates[0];
  return best ? { index: best.s.Index, language: best.language } : null;
}

const TIME = /^\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*$/;

/** "00:01:02,500" in seconds; NaN otherwise. */
export function parseSrtTime(text: string): number {
  const m = TIME.exec(text);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000;
}

/** Seconds as SubRip writes them: "00:01:02,500". */
export function formatSrtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&quot;': '"', '&#39;': "'" };

/** The cues of a SubRip text, in their order; blocks without times or text left out. */
export function parseSrt(text: string): SourceCue[] {
  const cues: SourceCue[] = [];
  for (const block of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [from, to] = lines[at]!.split('-->');
    const start = parseSrtTime(from ?? '');
    const end = parseSrtTime((to ?? '').trim().split(/\s+/)[0] ?? '');
    const raw = lines.slice(at + 1).map((l) => l.trim()).filter(Boolean).join(' ');
    // ASS overrides some SubRip files carry ({\an8}), then the tags.
    const clean = raw.replace(/\{\\[^}]*\}/g, '');
    const italic = /^<i>/i.test(clean) && /<\/i>$/i.test(clean);
    const plain = clean.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|nbsp|quot|#39);/g, (e) => ENTITIES[e] ?? e).replace(/\s+/g, ' ').trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && plain) cues.push({ start, end, text: plain, italic });
  }
  return cues;
}

/**
 * The cues to translate next, by index: from the first one not translated that ends after `position` (the member
 * watches there), those not translated that follow it, `size` at most; when everything after is done, from the first
 * one not translated. [] when all are.
 */
export function batchAt(cues: readonly SourceCue[], translated: readonly (string | null)[], position: number, size: number): number[] {
  const open = (i: number) => translated[i] === null || translated[i] === undefined;
  let from = cues.findIndex((c, i) => open(i) && c.end > position);
  if (from < 0) from = cues.findIndex((_, i) => open(i));
  if (from < 0) return [];
  const out: number[] = [];
  for (let i = from; i < cues.length && out.length < size && open(i); i++) out.push(i);
  return out;
}

const SYSTEM = [
  "Tu traduis des sous-titres de film ou de série vers le français.",
  "Français parlé et naturel, comme des sous-titres de cinéma : phrases courtes, argot et jurons rendus par leur équivalent français.",
  "Garde le tutoiement ou le vouvoiement des répliques déjà traduites.",
  "Traduis chaque réplique séparément et garde son id : une entrée de sortie par id d'entrée, sans fusionner deux répliques même si la phrase continue sur la suivante, sans en sauter.",
  "Garde les noms propres. Réponds seulement avec le JSON demandé.",
].join(' ');

/** What the model is asked for these cues: the system's rules, the cues before them as context, the JSON's shape. */
export function translationPrompt(cues: readonly SourceCue[], translated: readonly (string | null)[], indexes: readonly number[], sourceLanguage: string): {
  system: string; user: string; schema: Record<string, unknown>;
} {
  const first = indexes[0] ?? 0;
  const context = cues.slice(Math.max(0, first - 3), first).map((c, k) => {
    const fr = translated[Math.max(0, first - 3) + k];
    return fr ? { texte: c.text, traduction: fr } : { texte: c.text };
  });
  const items = indexes.map((i) => ({ id: i, texte: cues[i]!.text }));
  const user = [
    `Langue des répliques : ${sourceLanguage}.`,
    context.length ? `Répliques précédentes (contexte, à ne pas traduire) : ${JSON.stringify(context)}` : '',
    `Traduis ces ${items.length} répliques. JSON : {"fr": [{"id": n, "fr": "..."}]}.`,
    JSON.stringify(items),
  ].filter(Boolean).join('\n\n');
  const schema = {
    type: 'object',
    properties: { fr: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, fr: { type: 'string' } }, required: ['id', 'fr'] } } },
    required: ['fr'],
  };
  return { system: SYSTEM, user, schema };
}

/** The model's answer, by cue id: only the ids asked, the first answer for each, none empty. */
export function readAnswer(content: string, indexes: readonly number[]): Map<number, string> {
  const asked = new Set(indexes);
  const out = new Map<number, string>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return out;
  }
  const list = (parsed as { fr?: unknown } | null)?.fr;
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    const id = (e as { id?: unknown })?.id;
    const fr = (e as { fr?: unknown })?.fr;
    if (typeof id !== 'number' || !asked.has(id) || out.has(id) || typeof fr !== 'string') continue;
    const text = fr.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    if (text) out.set(id, text);
  }
  return out;
}

/** One line, or two at the space that balances them best, when longer than `width`. */
export function wrap(text: string, width = 42): string {
  if (text.length <= width) return text;
  const words = text.split(' ');
  let best: { score: number; text: string } | null = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const score = Math.max(a.length, b.length);
    if (!best || score < best.score) best = { score, text: `${a}\n${b}` };
  }
  return best?.text ?? text;
}

/** A translated cue as shown: wrapped, in italics when the source was. */
export function cueText(text: string, italic: boolean): string {
  const lines = wrap(text);
  return italic ? `<i>${lines}</i>` : lines;
}

/** The SubRip file of the translation; a cue never translated keeps its source text. */
export function toSrt(cues: readonly SourceCue[], translated: readonly (string | null)[]): string {
  return cues.map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${cueText(translated[i] ?? c.text, c.italic)}\n`).join('\n');
}
