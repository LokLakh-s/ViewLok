// Packs Sonarr will not take (asked 28/10/2026): a series' integral (« INTEGRALE », « COMPLETE ») or several of its
// seasons in one torrent (« S01-S04 », « S01-02-03 », « Saisons 1 à 4 »). Sonarr 4 refuses them all
// (MultiSeasonSpecification: "Multi-season releases are not supported"), cannot read « INTEGRALE », and its season search
// asks the indexers for « S01 », which such a pack never matches. The Last Man on Earth S01 had only a VOSTFR DVDRip as a
// season pack (it failed) when an indexer had a MULTi 1080p integral with 58 seeders.
//
// ViewLok takes the season's files out of such a pack (pack-fallback.ts); here, what reads a release's name and a
// torrent's files, without a call.

import type { TorrentFile } from './torrent-file.js';

/** Lowercase, without accents. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Letters and digits only, "&" read as "and": "Grey's Anatomy" and "Greys.Anatomy" alike. */
const squash = (s: string) => fold(s).replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

/** A release name's words and where each starts, split as scene names are ("The.Last.Man.on.Earth.S01-S04.MULTi" too). */
const wordSpans = (title: string) => [...title.matchAll(/[^\s._]+/g)].map((m) => ({ text: m[0], start: m.index }));

export const releaseTokens = (title: string): string[] => wordSpans(title).map((w) => w.text);

const YEAR = /^\(?((?:19|20)\d{2})\)?$/;
const TRAILING_YEAR = /\s*\((?:19|20)\d{2}\)\s*$/;

/**
 * How many leading words of a release's name the series' title takes, with its year after it if any; null when the
 * release is not about this series. `titles`: its names (a year in parentheses at their end left out); `year`: its first
 * year, another year after the title being another show of the same name.
 */
export function titleWords(tokens: readonly string[], titles: readonly string[], year: number | null): number | null {
  for (const title of titles) {
    const want = squash(title.replace(TRAILING_YEAR, ''));
    if (!want) continue;
    let got = '';
    let i = 0;
    while (i < tokens.length && got.length < want.length) got += squash(tokens[i++]!);
    if (got !== want) continue;
    const y = i < tokens.length ? YEAR.exec(tokens[i]!) : null;
    if (y) {
      if (year !== null && Number(y[1]) !== year) continue;
      i++;
    }
    return i;
  }
  return null;
}

/** The seasons a pack holds: all of them, or these. */
export type PackSeasons = 'all' | number[];

const SEPARATOR = /^[-–\u2014:+]+$/;

const range = (a: number, b: number): number[] | null => (b > a && b - a <= 60 ? Array.from({ length: b - a + 1 }, (_, k) => a + k) : null);

/**
 * What seasons a pack's name says it holds, read just after the series' title (`from`): all (« INTEGRALE »,
 * « L'Intégrale », « COMPLETE », « Complete Series »), or several (« S01-S04 », « S01-04 », « S01-02-03 », « S01 à S04 »,
 * « S01.S02.S03 », « Saisons 1 à 4 », « Seasons 1-4 »). Null for a single season or nothing said: Sonarr's own business.
 * `words`: how many words the mark takes, from `from`.
 */
export function packMark(tokens: readonly string[], from: number): { seasons: PackSeasons; words: number } | null {
  let i = from;
  while (i < tokens.length && SEPARATOR.test(tokens[i]!)) i++;
  const text = tokens.slice(i).map(fold).join(' ');
  const taken = (match: string) => i - from + match.trim().split(' ').length;
  let m = /^(?:l'?\s?)?(?:integrale|the complete series|complete series|complete|serie complete)(?= |$)/.exec(text);
  if (m) return { seasons: 'all', words: taken(m[0]) };
  m = /^s(\d{1,2})((?: ?- ?s?\d{1,2})+)(?= |$)/.exec(text);
  if (m) {
    const numbers = [Number(m[1]), ...m[2]!.split('-').map((x) => x.trim().replace(/^s/, '')).filter(Boolean).map(Number)];
    const seasons = numbers.length === 2 ? range(numbers[0]!, numbers[1]!) : numbers.every((n, k) => k === 0 || n > numbers[k - 1]!) ? numbers : null;
    return seasons ? { seasons, words: taken(m[0]) } : null;
  }
  m = /^s(\d{1,2})((?: s\d{1,2})+)(?= |$)/.exec(text);
  if (m) {
    const numbers = [Number(m[1]), ...m[2]!.trim().split(' ').map((x) => Number(x.slice(1)))];
    return numbers.every((n, k) => k === 0 || n > numbers[k - 1]!) ? { seasons: numbers, words: taken(m[0]) } : null;
  }
  m = /^s(\d{1,2}) (?:a|au|to) s?(\d{1,2})(?= |$)/.exec(text) ?? /^(?:saisons?|seasons?) ?(\d{1,2}) ?(?:-|a|au|to|et|and|&) ?(\d{1,2})(?= |$)/.exec(text);
  if (m) {
    const seasons = range(Number(m[1]), Number(m[2]));
    return seasons ? { seasons, words: taken(m[0]) } : null;
  }
  return null;
}

/** Whether a pack holds a season. */
export const holdsSeason = (seasons: PackSeasons, season: number) => seasons === 'all' || seasons.includes(season);

/**
 * What a release's name holds, read just after the series' title (`from`): several seasons or all of them (packMark),
 * one season (« S03 », « Saison 3 »), or episodes of one (« S03E12 », « S01E07E08 »). Null when it says nothing.
 */
export function releaseScope(tokens: readonly string[], from: number): { seasons: PackSeasons; episodes: number[] | null; several: boolean } | null {
  const mark = packMark(tokens, from);
  if (mark) return { seasons: mark.seasons, episodes: null, several: true };
  let i = from;
  while (i < tokens.length && SEPARATOR.test(tokens[i]!)) i++;
  const head = fold(tokens[i] ?? '');
  const season = /^s(\d{1,2})$/.exec(head);
  if (season) return { seasons: [Number(season[1])], episodes: null, several: false };
  if (/^(?:saison|season)$/.test(head) && /^\d{1,2}$/.test(tokens[i + 1] ?? '')) return { seasons: [Number(tokens[i + 1])], episodes: null, several: false };
  const listed = /^s\d{1,2}e\d/.test(head) ? fileEpisodes(`${head}.mkv`) : [];
  if (listed.length === 0) return null;
  return { seasons: [listed[0]!.season], episodes: listed.map((e) => e.episode), several: false };
}

/** A season or episode number at the head of the words left ("S01", "S01E05", "Saison 1", "1x05"): how many words it takes. */
function numberingWords(tokens: readonly string[], from: number): number {
  const mark = packMark(tokens, from);
  if (mark) return mark.words;
  const head = fold(tokens[from] ?? '');
  if (/^s\d{1,2}(?:e\d{1,3}(?:-?e?\d{1,3})*)?$/.test(head) || /^\d{1,2}x\d{2,3}$/.test(head)) return 1;
  if (/^(?:saison|season)$/.test(head) && /^\d{1,2}$/.test(tokens[from + 1] ?? '')) return 2;
  return 0;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** One episode, a run of episodes following each other (in order), or none (the whole season). */
export type Episodes = number | readonly number[] | null;
const episodesOf = (e: Episodes): number[] => (e === null ? [] : typeof e === 'number' ? [e] : [...e]);

/**
 * The name ViewLok gives Sonarr for the files it takes out of a release: the series' title as Sonarr writes it, the
 * season (and episode), then the release's words after its title and its numbering ("The Last Man On Earth INTEGRALE
 * MULTi 1080p WEB-DL X265 10bit-Papaya" → "The Last Man on Earth S01 MULTi 1080p WEB-DL X265 10bit-Papaya"): Sonarr reads
 * its quality, languages and group as usual, written as the release writes them. A release whose name does not start
 * with the series' title keeps what follows its numbering, or all of it.
 */
export function rewrittenTitle(seriesTitle: string, releaseTitle: string, titles: readonly string[], year: number | null, season: number, episode: Episodes): string {
  const spans = wordSpans(releaseTitle);
  const tokens = spans.map((w) => w.text);
  let from = titleWords(tokens, titles, year);
  if (from === null) {
    // Its numbering anywhere: what follows it is the release's description.
    const at = tokens.findIndex((_, k) => numberingWords(tokens, k) > 0);
    from = at < 0 ? 0 : at;
  }
  const next = spans[from + numberingWords(tokens, from)];
  const rest = next ? releaseTitle.slice(next.start).trim() : '';
  // Several episodes follow each other ("S01E07E08"): Sonarr reads them as the range from the first to the last.
  const numbering = `S${pad(season)}${episodesOf(episode).map((n) => `E${pad(n)}`).join('')}`;
  return `${seriesTitle.trim()} ${numbering}${rest ? ` ${rest}` : ''}`;
}

const VIDEO = /\.(?:mkv|mp4|avi|m4v|ts|m2ts|wmv|mov|mpe?g|webm)$/i;
const SAMPLE = /(?:^|\/)sample(?:\/|[ ._-])|[ ._-]sample\.[a-z0-9]+$/i;

/**
 * The episodes a video file's name numbers: « S01E01 », « S01E01-E02 » or « S01E01-02 » (a range), « S01E01E02 »,
 * « 1x01 ». None for any other file and for a sample.
 */
export function fileEpisodes(path: string): { season: number; episode: number }[] {
  if (!VIDEO.test(path) || SAMPLE.test(path)) return [];
  const base = path.slice(path.lastIndexOf('/') + 1);
  // Up to 3 digits, or 4 when the season is written again ("S10E1004").
  const m = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\1\d{2}|\d{1,3})(?!\d)/i.exec(base);
  if (m) {
    const season = Number(m[1]);
    const numbers = [Number(m[2])];
    let rest = base.slice(m.index + m[0].length);
    for (;;) {
      const x = /^(?:[ ._]?(-)[ ._]?e?|e)(\d{1,3})(?!\d)/i.exec(rest);
      if (!x) break;
      const last = numbers[numbers.length - 1]!;
      const n = Number(x[2]);
      if (x[1]) {
        const more = range(last, n);
        if (!more || n - last > 30) break; // "-720p", "-1080": not an episode
        numbers.push(...more.slice(1));
      } else if (n > last) {
        numbers.push(n);
      } else {
        break;
      }
      rest = rest.slice(x[0].length);
    }
    return numbers.map((episode) => ({ season, episode }));
  }
  const x = /(?:^|[^a-z0-9])(\d{1,2})x(\d{2,3})(?!\d)/i.exec(base);
  return x ? [{ season: Number(x[1]), episode: Number(x[2]) }] : [];
}

/**
 * The episodes of a season a video file's name numbers. `listed`: the numbers of the season's episodes. A name writing
 * the season again before the episode ("[S04.E404]" for S04E04: Channel Zero, 22/12/2026) is read as that episode, only
 * when the season has none of the number written: the "S01E150" of a daily soap stays its 150th.
 */
export function seasonEpisodes(path: string, season: number, listed: readonly number[]): number[] {
  const written = fileEpisodes(path).filter((e) => e.season === season).map((e) => e.episode);
  if (written.some((n) => listed.includes(n))) return written;
  const short = written.map((n) => n - season * 100);
  return short.length > 0 && short.every((n) => listed.includes(n)) ? short : written;
}

export interface PackSelection {
  /** The files to fetch: every file of the season (or the one of the episode). */
  files: TorrentFile[];
  size: number;
  /** Of the episodes wanted, those no file holds. */
  lacking: number[];
}

/**
 * What to fetch of a torrent for a season (or some of its episodes, `episode`), and which of the `wanted` episodes
 * (their numbers) it lacks. `listed`: the numbers of all the season's episodes (seasonEpisodes).
 */
export function selectFiles(files: readonly TorrentFile[], season: number, episode: Episodes, wanted: readonly number[], listed: readonly number[] = []): PackSelection {
  const chosen: TorrentFile[] = [];
  const covered = new Set<number>();
  const only = episodesOf(episode);
  for (const f of files) {
    const numbers = seasonEpisodes(f.path, season, listed);
    if (numbers.length === 0 || (only.length > 0 && !numbers.some((n) => only.includes(n)))) continue;
    chosen.push(f);
    for (const n of numbers) covered.add(n);
  }
  return { files: chosen, size: chosen.reduce((sum, f) => sum + f.size, 0), lacking: wanted.filter((n) => !covered.has(n)) };
}

const FRENCH = /(?:^|[^a-z0-9])(?:multi|vff|vf2|vfi|vf|truefrench|french)(?=[^a-z0-9]|$)/i;

/** Whether a release's name says it has a French track (MULTi, VFF, TRUEFRENCH…; a VOSTFR only has subtitles). */
export const speaksFrench = (title: string) => FRENCH.test(title);

/** Whether a release's name promises the original language besides French. */
export const speaksBoth = (title: string) => /(?:^|[^a-z0-9])multi(?=[^a-z0-9]|$)/i.test(title);

/** The order packs are tried in: MULTi first (« toujours la VO et la VF », 25/12/2026), then French, then the most seeded, then the smallest. */
export function packOrder<T extends { title: string; seeders: number; size: number }>(a: T, b: T): number {
  const rank = (t: string) => Number(speaksBoth(t)) + Number(speaksFrench(t));
  return rank(b.title) - rank(a.title) || b.seeders - a.seeders || a.size - b.size;
}
