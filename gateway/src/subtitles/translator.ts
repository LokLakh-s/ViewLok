// Subtitles translated into French by a local LLM while a member watches (asked 17/11/2026, docs/SOUS-TITRES-AUTO.md;
// the administrator's choices: any member, no limit; the file finished even when the member stops).
//
//   - start: a video without French subtitles and with a text track in another language; one translation per video,
//     joined by whoever asks next;
//   - one batch at a time for the whole server (Ollama answers one request at a time, its other users' included): first the
//     batch where a member watches (the one who asked last), then the rest of that video, then the videos nobody
//     watches any more, oldest first; a small first batch, so that the first lines come within seconds;
//   - each batch kept in the base as it comes: a restart (a deployment) carries on;
//   - the whole file deposited in Jellyfin as "<video>.fre.srt", for everyone; its path kept, which makes ViewLok call
//     the track "(auto)";
//   - an auto track goes when another French one comes (sweep: after a member adds one, and every few hours).

import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { SettingsStore } from '../settings.js';
import { OllamaError, type ChatFn } from './ollama.js';
import {
  batchAt, chooseSource, cueText, hasFrenchSubtitles, isFrench, parseSrt, readAnswer, toSrt, translationPrompt,
  type SourceCue, type SubtitleStream, type TrackReading,
} from './translate.js';

/** The language translated into, as Jellyfin names it. */
export const TARGET_LANGUAGE = 'fre';
const FIRST_BATCH = 8;
const BATCH = 25;
/** A translation asked for (its cues) this recently is being watched. */
const WATCHED_MS = 20_000;
/** After a failure (the LLM unreachable, Jellyfin refusing): the next try; given up after MAX_FAILURES in a row. */
const RETRY_MS = 60_000;
const MAX_FAILURES = 10;
/** The deposited file, looked for in the video's tracks (Jellyfin reads the item again on its own). */
const LISTED_POLL_MS = 3_000;
const LISTED_WAIT_MS = 60_000;

export type TranslationStatus = 'running' | 'done' | 'failed' | 'replaced';

/** Why a translation cannot start: off (the administrator's switch), french (there are French subtitles), source (no text track to translate from). */
export class TranslationError extends Error {
  constructor(readonly reason: 'off' | 'french' | 'source' | 'unknown') {
    super(`subtitle translation: ${reason}`);
    this.name = 'TranslationError';
  }
}

interface Job {
  itemId: string;
  mediaSourceId: string;
  sourceIndex: number;
  sourceLanguage: string | null;
  model: string;
  status: TranslationStatus;
  cues: SourceCue[];
  translated: (string | null)[];
  order: number[];
  path: string | null;
  error: string | null;
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
  // Memory only.
  /** The source's cues are read. */
  loaded: boolean;
  /** Where the member watching is (seconds), and when they last asked. */
  position: number;
  seenAt: number;
  failures: number;
  retryAt: number;
  tokens: number;
  seconds: number;
  leftInSource: number;
}

export interface TranslationState {
  Possible: boolean;
  Reason?: 'off' | 'french' | 'source';
  /** The language translated from. */
  SourceLanguage?: string | null;
  Status?: TranslationStatus;
  /** 0–1: the cues translated, over all. */
  Progress?: number;
}

export interface CuesAnswer {
  Status: TranslationStatus;
  Progress: number;
  /** Passed back as `since`: the cues translated after it come next time. */
  Seq: number;
  Cues: { Start: number; End: number; Text: string }[];
}

interface Row {
  item_id: string;
  media_source_id: string;
  source_index: number;
  source_language: string | null;
  model: string;
  status: TranslationStatus;
  cues: string;
  translated: string;
  done_order: string;
  path: string | null;
  error: string | null;
  created_by: string;
  created_at: string;
  finished_at: string | null;
}

export interface TranslatorDeps {
  db: Db;
  jellyfin: JellyfinClient;
  settings: SettingsStore;
  log: FastifyBaseLogger;
  chat: ChatFn;
  /** What ViewLok read of the text tracks (service.ts insights), for those whose file names no language. */
  readings(itemId: string, mediaSourceId: string, userId: string): Promise<Map<number, TrackReading>>;
  /** The video's subtitle tracks changed (a file deposited or removed): what was read of them goes. */
  changed(itemId: string): void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

type Source = { Id: string; MediaStreams?: SubtitleStream[] };

export class SubtitleTranslator {
  private readonly jobs = new Map<string, Job>();
  private readonly starting = new Map<string, Promise<unknown>>();
  private working: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly d: TranslatorDeps) {
    this.now = d.now ?? Date.now;
    this.sleep = d.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** On, with a server and a model. */
  enabled(): boolean {
    const s = this.d.settings;
    return s.get('SubtitleTranslationEnabled') === true && !!String(s.get('OllamaUrl') ?? '').trim() && !!String(s.get('OllamaModel') ?? '').trim();
  }

  /** What the player may offer for this video (the member sees it: the route checked). */
  async state(itemId: string, mediaSourceId: string, userId: string): Promise<TranslationState | null> {
    if (!this.enabled()) return { Possible: false, Reason: 'off' };
    const id = normalizeId(itemId) ?? itemId;
    const job = this.job(id);
    if (job?.status === 'running') return { Possible: true, SourceLanguage: job.sourceLanguage, Status: 'running', Progress: progress(job) };
    const look = await this.look(id, mediaSourceId, userId);
    if (!look) return null;
    const known = job ? { Status: job.status, Progress: progress(job) } : {};
    if (look.french) return { Possible: false, Reason: 'french', ...known };
    if (!look.source) return { Possible: false, Reason: 'source', ...known };
    return { Possible: true, SourceLanguage: look.source.language, ...known };
  }

  /**
   * Starts the video's translation, or joins the one under way; `created`: this call started it (or started it
   * again). Throws a TranslationError when it cannot.
   */
  async start(itemId: string, mediaSourceId: string, userId: string, position: number): Promise<{ created: boolean; state: TranslationState }> {
    if (!this.enabled()) throw new TranslationError('off');
    const id = normalizeId(itemId) ?? itemId;
    const running = this.job(id);
    if (running?.status === 'running') {
      this.watch(running, position);
      return { created: false, state: this.stateOf(running) };
    }
    // Two members at once: the second waits for the first, then joins.
    const pending = this.starting.get(id);
    if (pending) {
      await pending.catch(() => {});
      return this.start(itemId, mediaSourceId, userId, position);
    }
    const work = this.create(id, mediaSourceId, userId);
    this.starting.set(id, work);
    try {
      const job = await work;
      this.watch(job, position);
      return { created: true, state: this.stateOf(job) };
    } finally {
      this.starting.delete(id);
    }
  }

  private async create(id: string, mediaSourceId: string, userId: string): Promise<Job> {
    const look = await this.look(id, mediaSourceId, userId);
    if (!look) throw new TranslationError('unknown');
    if (look.french) throw new TranslationError('french');
    if (!look.source) throw new TranslationError('source');
    const before = this.job(id);
    const model = String(this.d.settings.get('OllamaModel') ?? '');
    // Asked again (given up, or its file gone): what was translated is kept.
    const job: Job = before && before.loaded
      ? { ...before, status: 'running', error: null, path: null, finishedAt: null, failures: 0, retryAt: 0 }
      : {
        itemId: id, mediaSourceId, sourceIndex: look.source.index, sourceLanguage: look.source.language, model, status: 'running',
        cues: [], translated: [], order: [], path: null, error: null, createdBy: userId, createdAt: new Date(this.now()).toISOString(),
        finishedAt: null, loaded: false, position: 0, seenAt: 0, failures: 0, retryAt: 0, tokens: 0, seconds: 0, leftInSource: 0,
      };
    this.jobs.set(id, job);
    this.save(job);
    return job;
  }

  /**
   * The cues translated since `since` (a previous answer's Seq), for a player showing them as they come; `position`:
   * where its member watches, which comes first. null when the video has no translation.
   */
  cues(itemId: string, since: number, position: number): CuesAnswer | null {
    const job = this.job(normalizeId(itemId) ?? itemId);
    if (!job) return null;
    if (job.status === 'running') this.watch(job, position);
    const from = Number.isInteger(since) && since > 0 ? since : 0;
    return {
      Status: job.status,
      Progress: progress(job),
      Seq: job.order.length,
      Cues: job.order.slice(from).map((i) => {
        const cue = job.cues[i]!;
        return { Start: cue.start, End: cue.end, Text: cueText(job.translated[i] ?? cue.text, cue.italic) };
      }),
    };
  }

  /** The files of the video's auto tracks, as Jellyfin lists them (insights' MachineTranslated). */
  autoPaths(itemId: string): Set<string> {
    const rows = this.d.db.prepare(`SELECT path FROM subtitle_translations WHERE item_id = ? AND status = 'done' AND path IS NOT NULL`)
      .all(normalizeId(itemId) ?? itemId) as { path: string }[];
    return new Set(rows.map((r) => r.path));
  }

  /** The translations left under way at the last stop carry on. */
  resume(): void {
    const rows = this.d.db.prepare(`SELECT * FROM subtitle_translations WHERE status = 'running'`).all() as Row[];
    for (const row of rows) if (!this.jobs.has(row.item_id)) this.jobs.set(row.item_id, fromRow(row));
    if (rows.length) this.d.log.info({ count: rows.length }, 'subtitle translations resumed');
    this.kick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Auto tracks that another French one replaces are removed (their file deleted), and those whose file or video went
   * are forgotten: one video's (after a member added subtitles), or all.
   */
  async sweep(itemId?: string): Promise<void> {
    const id = itemId ? normalizeId(itemId) ?? itemId : null;
    const rows = (id
      ? this.d.db.prepare(`SELECT item_id, path FROM subtitle_translations WHERE status = 'done' AND item_id = ?`).all(id)
      : this.d.db.prepare(`SELECT item_id, path FROM subtitle_translations WHERE status = 'done'`).all()) as { item_id: string; path: string | null }[];
    for (const row of rows) {
      if (!row.path) continue;
      try {
        const item = await this.d.jellyfin.item(row.item_id, 'MediaSources') as { MediaSources?: Source[] } | null;
        if (!item) {
          this.forgetRow(row.item_id);
          continue;
        }
        const streams = (item.MediaSources ?? []).flatMap((m) => m.MediaStreams ?? []);
        const ours = streams.find((s) => s.Type === 'Subtitle' && s.Path === row.path);
        if (!ours) {
          this.mark(row.item_id, 'replaced');
          continue;
        }
        const other = streams.some((s) => s.Type === 'Subtitle' && s.Path !== row.path && isFrench(s.Language));
        if (!other) continue;
        await this.d.jellyfin.deleteSubtitle(row.item_id, ours.Index);
        this.mark(row.item_id, 'replaced');
        this.d.changed(row.item_id);
        this.d.log.info({ itemId: row.item_id }, 'subtitle translation: auto track removed, another French one came');
      } catch (err) {
        this.d.log.warn({ itemId: row.item_id, err: (err as Error).message }, 'subtitle translation: sweep failed for a video');
      }
    }
  }

  // ------------------------------------------------------------ the video

  /** The video's subtitle tracks: whether some are French, the one to translate from; null when Jellyfin has no such item. */
  private async look(id: string, mediaSourceId: string, userId: string): Promise<{ french: boolean; source: { index: number; language: string } | null } | null> {
    const item = await this.d.jellyfin.item(id, 'MediaSources', userId) as { MediaSources?: Source[] } | null;
    if (!item) return null;
    const sources = item.MediaSources ?? [];
    const source = sources.find((m) => normalizeId(m.Id) === normalizeId(mediaSourceId)) ?? sources[0];
    const streams = source?.MediaStreams ?? [];
    // What ViewLok read of the tracks matters only for those whose file names no language.
    const unnamed = streams.some((s) => s.Type === 'Subtitle' && s.IsTextSubtitleStream && !named(s.Language));
    const readings = unnamed && source ? await this.d.readings(id, source.Id, userId).catch(() => new Map<number, TrackReading>()) : new Map<number, TrackReading>();
    return { french: hasFrenchSubtitles(streams, readings), source: chooseSource(streams, readings) };
  }

  /** The video's translation, from memory or the base. */
  private job(id: string): Job | null {
    const known = this.jobs.get(id);
    if (known) return known;
    const row = this.d.db.prepare(`SELECT * FROM subtitle_translations WHERE item_id = ? AND language = ?`).get(id, TARGET_LANGUAGE) as Row | undefined;
    if (!row) return null;
    const job = fromRow(row);
    this.jobs.set(id, job);
    return job;
  }

  private stateOf(job: Job): TranslationState {
    return { Possible: true, SourceLanguage: job.sourceLanguage, Status: job.status, Progress: progress(job) };
  }

  private watch(job: Job, position: number): void {
    if (Number.isFinite(position) && position >= 0) job.position = position;
    job.seenAt = this.now();
    this.kick();
  }

  // ------------------------------------------------------------ the work, one batch at a time

  private kick(): void {
    if (this.stopped || this.working) return;
    this.working = this.work().finally(() => { this.working = null; });
  }

  private async work(): Promise<void> {
    for (;;) {
      if (this.stopped) return;
      const job = this.next();
      if (!job) {
        this.wakeLater();
        return;
      }
      try {
        if (!job.loaded) await this.load(job);
        else if (job.translated.some((t) => t === null)) await this.translate(job);
        else await this.deposit(job);
        job.failures = 0;
      } catch (err) {
        this.failed(job, err);
      }
    }
  }

  /** The translation to work on: the one watched last, else the oldest; none while off. */
  private next(): Job | null {
    if (!this.enabled()) return null;
    const now = this.now();
    const open = [...this.jobs.values()].filter((j) => j.status === 'running' && j.retryAt <= now);
    const watched = open.filter((j) => now - j.seenAt < WATCHED_MS).sort((a, b) => b.seenAt - a.seenAt);
    return watched[0] ?? open.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;
  }

  /** Translations waiting after a failure: the work again when the first may be tried. */
  private wakeLater(): void {
    const waits = [...this.jobs.values()].filter((j) => j.status === 'running' && j.retryAt > this.now()).map((j) => j.retryAt);
    if (!waits.length || this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.kick(); }, Math.max(0, Math.min(...waits) - this.now()));
    this.timer.unref?.();
  }

  private async load(job: Job): Promise<void> {
    const text = await this.d.jellyfin.subtitleText(job.itemId, job.mediaSourceId, job.sourceIndex);
    const cues = parseSrt(text);
    if (!cues.length) throw new TranslationError('source');
    job.cues = cues;
    job.translated = cues.map(() => null);
    job.order = [];
    job.loaded = true;
    this.save(job);
  }

  private async translate(job: Job): Promise<void> {
    const now = this.now();
    const atPosition = job.cues.findIndex((c) => c.end > job.position);
    const waiting = now - job.seenAt < WATCHED_MS && atPosition >= 0 && job.translated[atPosition] === null;
    const indexes = batchAt(job.cues, job.translated, job.position, job.order.length === 0 || waiting ? FIRST_BATCH : BATCH);
    if (!indexes.length) return;
    const url = String(this.d.settings.get('OllamaUrl') ?? '');
    const model = String(this.d.settings.get('OllamaModel') ?? '');
    const ask = async (ids: number[]) => {
      const p = translationPrompt(job.cues, job.translated, ids, job.sourceLanguage ?? 'inconnue');
      const answer = await this.d.chat({ url, model, ...p });
      job.tokens += answer.outTokens;
      job.seconds += answer.seconds;
      return readAnswer(answer.content, ids);
    };
    const got = await ask(indexes);
    const missing = indexes.filter((i) => !got.has(i));
    if (missing.length) {
      // Asked once more, alone; still missing: left in their language.
      try {
        for (const [k, v] of await ask(missing)) got.set(k, v);
      } catch (err) {
        if (!got.size) throw err;
      }
    }
    // A model that answers nothing usable: tried again later rather than left untranslated.
    if (!got.size) throw new OllamaError('no usable answer');
    for (const i of indexes) {
      const fr = got.get(i);
      if (fr === undefined) job.leftInSource++;
      job.translated[i] = fr ?? job.cues[i]!.text;
      job.order.push(i);
    }
    this.save(job);
  }

  private async deposit(job: Job): Promise<void> {
    const listed = async () => {
      const item = await this.d.jellyfin.item(job.itemId, 'MediaSources') as { MediaSources?: Source[] } | null;
      return (item?.MediaSources ?? []).flatMap((m) => m.MediaStreams ?? []).filter((s) => s.Type === 'Subtitle' && s.IsExternal && !!s.Path);
    };
    const before = new Set((await listed()).map((s) => s.Path));
    await this.d.jellyfin.uploadSubtitle(job.itemId, { language: TARGET_LANGUAGE, format: 'srt', text: toSrt(job.cues, job.translated) });
    // Deposited: never again, whatever follows.
    job.status = 'done';
    job.finishedAt = new Date(this.now()).toISOString();
    this.save(job);
    this.d.changed(job.itemId);
    let path: string | null = null;
    for (let waited = 0; !path && waited < LISTED_WAIT_MS && !this.stopped; waited += LISTED_POLL_MS) {
      await this.sleep(LISTED_POLL_MS);
      try {
        path = (await listed()).find((s) => !before.has(s.Path) && isFrench(s.Language))?.Path ?? null;
      } catch {
        // Asked again.
      }
    }
    job.path = path;
    this.save(job);
    this.d.changed(job.itemId);
    this.d.log.info({
      itemId: job.itemId, cues: job.cues.length, leftInSource: job.leftInSource, seconds: Math.round(job.seconds), tokens: job.tokens, listed: !!path,
    }, 'subtitle translation done');
  }

  private failed(job: Job, err: unknown): void {
    const message = (err as Error).message;
    job.failures++;
    const final = err instanceof TranslationError || job.failures >= MAX_FAILURES;
    if (final) {
      job.status = 'failed';
      job.error = message;
      this.save(job);
      this.d.log.warn({ itemId: job.itemId, failures: job.failures, err: message }, 'subtitle translation given up');
      return;
    }
    job.retryAt = this.now() + RETRY_MS;
    this.d.log.warn({ itemId: job.itemId, failures: job.failures, err: message }, 'subtitle translation failed; tried again in a minute');
  }

  // ------------------------------------------------------------ the base

  private save(job: Job): void {
    this.d.db.prepare(`INSERT INTO subtitle_translations (item_id, language, media_source_id, source_index, source_language, model, status, cues,
      translated, done_order, path, error, created_by, created_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (item_id, language) DO UPDATE SET media_source_id = excluded.media_source_id, source_index = excluded.source_index,
      source_language = excluded.source_language, model = excluded.model, status = excluded.status, cues = excluded.cues,
      translated = excluded.translated, done_order = excluded.done_order, path = excluded.path, error = excluded.error,
      created_by = excluded.created_by, created_at = excluded.created_at, finished_at = excluded.finished_at`)
      .run(job.itemId, TARGET_LANGUAGE, job.mediaSourceId, job.sourceIndex, job.sourceLanguage, job.model, job.status, JSON.stringify(job.cues),
        JSON.stringify(job.translated), JSON.stringify(job.order), job.path, job.error, job.createdBy, job.createdAt, job.finishedAt);
  }

  private mark(id: string, status: TranslationStatus): void {
    this.d.db.prepare('UPDATE subtitle_translations SET status = ? WHERE item_id = ?').run(status, id);
    const job = this.jobs.get(id);
    if (job) job.status = status;
  }

  private forgetRow(id: string): void {
    this.d.db.prepare('DELETE FROM subtitle_translations WHERE item_id = ?').run(id);
    this.jobs.delete(id);
  }
}

const named = (language: string | null | undefined) => !['', 'und', 'unknown', 'undetermined', 'mul', 'zxx'].includes((language ?? '').trim().toLowerCase());

const progress = (job: Job) => (job.cues.length ? Math.round((job.order.length / job.cues.length) * 1000) / 1000 : 0);

function fromRow(row: Row): Job {
  const cues = JSON.parse(row.cues) as SourceCue[];
  return {
    itemId: row.item_id, mediaSourceId: row.media_source_id, sourceIndex: row.source_index, sourceLanguage: row.source_language, model: row.model,
    status: row.status, cues, translated: JSON.parse(row.translated) as (string | null)[], order: JSON.parse(row.done_order) as number[],
    path: row.path, error: row.error, createdBy: row.created_by, createdAt: row.created_at, finishedAt: row.finished_at,
    loaded: cues.length > 0, position: 0, seenAt: 0, failures: 0, retryAt: 0, tokens: 0, seconds: 0, leftInSource: 0,
  };
}
