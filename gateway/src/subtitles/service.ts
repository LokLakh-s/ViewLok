// Subtitles, ViewLok's own (asked 02/10/2026):
//   - insights: each text subtitle track of a media source read once (detect.ts) - its language when the file says
//     none, and whether it is for the deaf - kept in subtitle_insights; reading an embedded track makes Jellyfin
//     extract it, so two at a time at most;
//   - remote subtitles: searched and added for every member (decided 02/10), through the gateway's key, ten
//     additions a day per member, Open Subtitles' quota being the server's.

import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import { cueTexts, detectLanguage, looksHearingImpaired } from './detect.js';

export interface Insight {
  index: number;
  /** ISO 639-2/B when the file says none and the text told it; null otherwise. */
  language: string | null;
  hearingImpaired: boolean;
  /** The file of an external track, as Jellyfin lists it (an auto track is known by it: translator.ts). */
  path: string | null;
}

interface Stream {
  Index: number;
  Type: string;
  Codec?: string | null;
  Title?: string | null;
  Language?: string | null;
  IsExternal?: boolean;
  IsTextSubtitleStream?: boolean;
  Path?: string | null;
}

const UNDEFINED = new Set(['', 'und', 'unknown', 'undetermined', 'mul', 'zxx']);
const hasLanguage = (s: Stream) => !UNDEFINED.has((s.Language ?? '').trim().toLowerCase());
const signature = (s: Stream) => [s.Codec ?? '', s.Title ?? '', s.Language ?? '', s.IsExternal ? 'ext' : ''].join('|');

/** Additions a member may make in a day. */
export const DOWNLOADS_PER_DAY = 10;
const DAY_MS = 86_400_000;
const PARALLEL_READS = 2;

export class SubtitleService {
  private readonly running = new Map<string, Promise<Insight[]>>();
  private readonly downloads = new Map<string, number[]>();
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly o: { db: Db; jellyfin: JellyfinClient; log: FastifyBaseLogger; now: () => Date }) {}

  /** The media source's streams, as Jellyfin lists them (a second version read for the member); null when the item or the source is unknown. */
  private async streams(itemId: string, mediaSourceId: string, userId: string): Promise<Stream[] | null> {
    const item = await this.o.jellyfin.item(itemId, 'MediaSources', userId) as { MediaSources?: { Id: string; MediaStreams?: Stream[] }[] } | null;
    const source = item?.MediaSources?.find((m) => normalizeId(m.Id) === normalizeId(mediaSourceId));
    return source ? source.MediaStreams ?? [] : null;
  }

  private async slot<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= PARALLEL_READS) await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }

  /** Each text subtitle track of the source, read once; tracks that cannot be read are left out. */
  insights(itemId: string, mediaSourceId: string, userId: string): Promise<Insight[]> {
    const key = `${normalizeId(itemId)}|${mediaSourceId}`;
    const running = this.running.get(key);
    if (running) return running;
    const work = this.read(normalizeId(itemId) ?? itemId, mediaSourceId, userId).finally(() => this.running.delete(key));
    this.running.set(key, work);
    return work;
  }

  private async read(itemId: string, mediaSourceId: string, userId: string): Promise<Insight[]> {
    const streams = await this.streams(itemId, mediaSourceId, userId);
    if (!streams) return [];
    const out: Insight[] = [];
    for (const s of streams.filter((x) => x.Type === 'Subtitle' && x.IsTextSubtitleStream)) {
      const row = this.o.db.prepare('SELECT signature, language, hearing_impaired FROM subtitle_insights WHERE item_id = ? AND media_source_id = ? AND stream_index = ?')
        .get(itemId, mediaSourceId, s.Index) as { signature: string; language: string | null; hearing_impaired: number } | undefined;
      if (row && row.signature === signature(s)) {
        out.push({ index: s.Index, language: row.language, hearingImpaired: row.hearing_impaired !== 0, path: s.Path ?? null });
        continue;
      }
      try {
        const cues = cueTexts(await this.slot(() => this.o.jellyfin.subtitleText(itemId, mediaSourceId, s.Index)));
        const insight = { index: s.Index, language: hasLanguage(s) ? null : detectLanguage(cues), hearingImpaired: looksHearingImpaired(cues), path: s.Path ?? null };
        this.o.db.prepare(`INSERT INTO subtitle_insights (item_id, media_source_id, stream_index, signature, language, hearing_impaired, analyzed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (item_id, media_source_id, stream_index) DO UPDATE SET signature = excluded.signature,
          language = excluded.language, hearing_impaired = excluded.hearing_impaired, analyzed_at = excluded.analyzed_at`)
          .run(itemId, mediaSourceId, s.Index, signature(s), insight.language, insight.hearingImpaired ? 1 : 0, this.o.now().toISOString());
        out.push(insight);
      } catch (err) {
        this.o.log.info({ itemId, index: s.Index, err: (err as Error).message }, 'subtitles: a track could not be read');
      }
    }
    return out;
  }

  /** The item's insights go (an external file added shifts the indexes). */
  forget(itemId: string): void {
    this.o.db.prepare('DELETE FROM subtitle_insights WHERE item_id = ?').run(normalizeId(itemId) ?? itemId);
  }

  /** Whether the member may add one more today; counts it when so. */
  takeDownload(userId: string): boolean {
    const now = this.o.now().getTime();
    const recent = (this.downloads.get(userId) ?? []).filter((t) => now - t < DAY_MS);
    if (recent.length >= DOWNLOADS_PER_DAY) {
      this.downloads.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.downloads.set(userId, recent);
    return true;
  }
}
