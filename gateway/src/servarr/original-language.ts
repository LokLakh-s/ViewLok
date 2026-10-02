// « Toujours la VO et la VF » (asked 25/12/2026): the profiles refuse a release without the original language, but judge
// it by its name. A « MULTi » holding French and English for a Spanish show (The Innocent, BONBON's) is grabbed as French
// and Spanish, imported all the same, and kept: only the file says what it speaks.
//
// A file found without its original language:
//   - the grab that brought it had promised it: marked failed, once. Sonarr and Radarr blocklist that release and search
//     again by themselves; the file stays until a better one replaces it (the profile scores it far below).
//   - else (no grab known, or already marked): the callers search again, as for a missing French track.
// After ORIGINAL_GRABS releases taken for it, it is left as it is: TMDB's original language is not always the one spoken
// (Snowpiercer, « Korean », is mostly in English), and every release would be downloaded in turn.

import type { Json, ServarrClient } from './client.js';
import { intOf } from './parse.js';

/** Releases taken for a file, the one it came from included, before its original language is given up. */
export const ORIGINAL_GRABS = 3;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
/** « Spanish (Latino) » is Spanish. */
const baseName = (l: Json) => (typeof l.name === 'string' ? l.name.replace(/\s*\(.*\)\s*$/, '').toLowerCase() : '');
/** A real language: Sonarr's and Radarr's « Unknown », « Any » and « Original » are numbered 0 and below. */
const known = (l: unknown): l is Json => isObject(l) && (intOf(l.id) ?? 0) > 0 && baseName(l) !== '';

const speaks = (of: Json, original: Json) => objects(of.languages).some((l) => known(l) && (l.id === original.id || baseName(l) === baseName(original)));

/** Whether a file of theirs lacks the title's original language; never said when unsure (a language unknown). */
export function lacksOriginal(file: Json, original: unknown): boolean {
  if (!known(original)) return false;
  const languages = Array.isArray(file.languages) ? file.languages : [];
  return languages.length > 0 && languages.every(known) && !speaks(file, original);
}

/** Files without their original language, sorted by what to do of them (by their ids). */
export interface OriginalPass {
  /** Its release marked failed just now: Sonarr or Radarr searches by itself. */
  dismissed: Set<number>;
  /** Enough releases taken: left as it is. */
  settled: Set<number>;
}

/**
 * Marks failed the releases that promised the original language and lack it (the header). `files`: those lacking it, with
 * their episodes in Sonarr (none for Radarr's movie, whose history is its own).
 */
export async function dismissLiars(servarr: ServarrClient, at: { url: string; key: string }, forSonarr: boolean, titleId: number, original: unknown,
  files: readonly { fileId: number; episodeIds: readonly number[] }[]): Promise<OriginalPass> {
  const pass: OriginalPass = { dismissed: new Set(), settled: new Set() };
  if (files.length === 0 || !known(original)) return pass;
  const history = objects(await servarr.historyOf(at.url, at.key, forSonarr, titleId));
  const dated = (e: Json) => Date.parse(String(e.date ?? '')) || 0;
  const of = (type: string) => history.filter((e) => e.eventType === type && typeof e.downloadId === 'string' && e.downloadId !== '').sort((a, b) => dated(b) - dated(a));
  const [grabs, imports, failures] = [of('grabbed'), of('downloadFolderImported'), of('downloadFailed')];
  const marked = new Set<unknown>();
  for (const { fileId, episodeIds } of files) {
    const own = grabs.filter((g) => !forSonarr || episodeIds.includes(intOf(g.episodeId) ?? -1));
    if (new Set(own.map((g) => g.downloadId)).size >= ORIGINAL_GRABS) {
      pass.settled.add(fileId);
      continue;
    }
    const download = imports.find((e) => isObject(e.data) && Number(e.data.fileId) === fileId)?.downloadId;
    if (download === undefined || failures.some((e) => e.downloadId === download)) continue;
    // A pack brought several files: marked once for them all.
    if (!marked.has(download)) {
      const grab = grabs.find((g) => g.downloadId === download);
      const id = grab ? intOf(grab.id) : null;
      if (!grab || id === null || !speaks(grab, original)) continue;
      await servarr.markFailed(at.url, at.key, id);
      marked.add(download);
    }
    pass.dismissed.add(fileId);
  }
  return pass;
}
