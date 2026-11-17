// ViewLok's own subtitle routes (service.ts), for every member, on items they can see (Jellyfin answers the
// item's ancestors for that user only when the user sees it):
//
//   GET  Subtitles/Insights/{itemId}?mediaSourceId=   what each text track says once read: { Tracks: [{ Index, Language, HearingImpaired }] }
//   GET  Subtitles/Search/{itemId}?language=fre       what the subtitle providers offer, for a movie or an episode
//   POST Subtitles/Download/{itemId}                  { SubtitleId }: added next to the item (ten a day per member)
//
// And translated into French by the local LLM while the member watches (asked 17/11/2026, translator.ts), any member,
// no limit:
//   GET  Subtitles/Translation/{itemId}?mediaSourceId=          whether the video can be: { Possible, Reason?, SourceLanguage?, Status?, Progress? }
//   POST Subtitles/Translation/{itemId}                         { MediaSourceId, Position }: started, or joined
//   GET  Subtitles/Translation/{itemId}/Cues?since=&position=   the cues translated since `since` (a previous Seq), where the member watches first

import type { FastifyBaseLogger } from 'fastify';
import { body, field, message, noContent, notFound, ok, query, queryDouble, queryInt, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Caller } from '../api/caller.js';
import { JellyfinError, type JellyfinClient } from '../jellyfin.js';
import type { ActivityLog } from '../members/activity.js';
import { DOWNLOADS_PER_DAY, type SubtitleService } from './service.js';
import { TranslationError, type SubtitleTranslator } from './translator.js';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null);
const num = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'number' ? (o[k] as number) : null);

/** A translation's cues are asked every few seconds: whether the member sees the video is checked again after this. */
const SEEN_MS = 5 * 60_000;
/** After a member adds subtitles: an auto track they replace goes once Jellyfin lists them. */
const SWEEP_AFTER_MS = 90_000;

export function subtitleRoutes(r: Router, d: {
  subtitles: SubtitleService; translator: SubtitleTranslator; jellyfin: JellyfinClient; activity: ActivityLog; log: FastifyBaseLogger; now?: () => number;
}) {
  const now = d.now ?? Date.now;
  // ViewLok's own: none of JellyCrowd's visibility filters.
  const member = { access: 'member' as const };
  const itemIdOf = (req: { params: unknown }) => String((req.params as { itemId?: string }).itemId ?? '');

  /** The item, when the member sees it (its ancestors for them); else null. */
  const visible = async (caller: Caller, itemId: string) => {
    if (!/^[0-9a-f-]{32,36}$/i.test(itemId)) return null;
    const ancestors = await d.jellyfin.ancestors(itemId, caller.id);
    return ancestors.length > 0 ? d.jellyfin.item(itemId, '', caller.id) : null;
  };

  r.get('/Subtitles/Insights/:itemId', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const mediaSourceId = query(req, 'mediaSourceId') ?? itemId;
    if (!(await visible(caller, itemId))) return notFound(reply);
    const tracks = await d.subtitles.insights(itemId, mediaSourceId, caller.id);
    // An auto track (translated by ViewLok): said, so that the player calls it "(auto)".
    const auto = d.translator.autoPaths(itemId);
    return ok(reply, { Tracks: tracks.map((t) => ({
      Index: t.index, Language: t.language, HearingImpaired: t.hearingImpaired, ...(t.path && auto.has(t.path) ? { MachineTranslated: true } : {}),
    })) });
  });

  r.get('/Subtitles/Search/:itemId', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const language = (query(req, 'language') ?? '').trim().toLowerCase();
    if (!/^[a-z]{3}$/.test(language)) return message(reply, 400, "The 'language' must be a three-letter code.");
    const item = await visible(caller, itemId);
    if (!item || (item.Type !== 'Movie' && item.Type !== 'Episode')) return notFound(reply);
    let found: unknown[];
    try {
      found = await d.jellyfin.remoteSubtitles(itemId, language);
    } catch (err) {
      d.log.warn({ err: (err as Error).message }, 'subtitles: search failed');
      return message(reply, 503, 'The subtitle providers cannot be reached.');
    }
    return ok(reply, found.filter(isObject).map((s) => ({
      Id: str(s, 'Id'), Name: str(s, 'Name'), Language: str(s, 'ThreeLetterISOLanguageName'), Format: str(s, 'Format'), Provider: str(s, 'ProviderName'),
      Author: str(s, 'Author'), Comment: str(s, 'Comment'), Downloads: num(s, 'DownloadCount'), Rating: num(s, 'CommunityRating'),
      HearingImpaired: s.HearingImpaired === true, Forced: s.Forced === true, MachineTranslated: s.MachineTranslated === true || s.AiTranslated === true,
      HashMatch: s.IsHashMatch === true,
    })).filter((s) => s.Id));
  });

  r.post('/Subtitles/Download/:itemId', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const subtitleId = (stringField(body(req), 'SubtitleId') ?? '').trim();
    if (!subtitleId || subtitleId.length > 500) return message(reply, 400, 'A subtitle is required.');
    const item = await visible(caller, itemId);
    if (!item || (item.Type !== 'Movie' && item.Type !== 'Episode')) return notFound(reply);
    if (!d.subtitles.takeDownload(caller.id)) return message(reply, 429, `At most ${DOWNLOADS_PER_DAY} subtitles a day.`);
    try {
      await d.jellyfin.downloadRemoteSubtitle(itemId, subtitleId);
    } catch (err) {
      d.log.warn({ err: (err as Error).message }, 'subtitles: download failed');
      return message(reply, err instanceof JellyfinError && err.status === 404 ? 404 : 503, 'The subtitle could not be added.');
    }
    d.subtitles.forget(itemId);
    d.activity.log('info', 'subtitles', `Subtitles added: ${typeof item.Name === 'string' ? item.Name : itemId}`, caller.name);
    // French ones replace an auto track: it goes once Jellyfin lists them.
    setTimeout(() => void d.translator.sweep(itemId), SWEEP_AFTER_MS).unref();
    return noContent(reply);
  });

  // ------------------------------------------------------------ translated by the local LLM
  const video = async (caller: Caller, itemId: string) => {
    const item = await visible(caller, itemId);
    return item && (item.Type === 'Movie' || item.Type === 'Episode') ? item : null;
  };

  r.get('/Subtitles/Translation/:itemId', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const mediaSourceId = query(req, 'mediaSourceId') ?? itemId;
    if (!(await video(caller, itemId))) return notFound(reply);
    const state = await d.translator.state(itemId, mediaSourceId, caller.id);
    return state ? ok(reply, state) : notFound(reply);
  });

  r.post('/Subtitles/Translation/:itemId', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const b = body(req);
    const mediaSourceId = (stringField(b, 'MediaSourceId') ?? '').trim() || itemId;
    const at = field(b, 'Position');
    const position = typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : 0;
    const item = await video(caller, itemId);
    if (!item) return notFound(reply);
    try {
      const { created, state } = await d.translator.start(itemId, mediaSourceId, caller.id, position);
      if (created) d.activity.log('info', 'subtitles', `Subtitles being translated: ${typeof item.Name === 'string' ? item.Name : itemId}`, caller.name);
      return ok(reply, state);
    } catch (err) {
      if (err instanceof TranslationError) {
        if (err.reason === 'off') return message(reply, 503, 'Subtitles cannot be translated now.');
        if (err.reason === 'unknown') return notFound(reply);
        return message(reply, 409, err.reason === 'french' ? 'The video has French subtitles.' : 'The video has no subtitles to translate.');
      }
      d.log.warn({ err: (err as Error).message }, 'subtitles: a translation could not start');
      return message(reply, 503, 'Subtitles cannot be translated now.');
    }
  });

  // Asked every few seconds while the member watches: whether they see the video, checked once in a while.
  const seen = new Map<string, number>();
  r.get('/Subtitles/Translation/:itemId/Cues', member, async (req, reply, caller) => {
    const itemId = itemIdOf(req);
    const since = queryInt(req, 'since') ?? 0;
    const position = queryDouble(req, 'position') ?? 0;
    const key = `${caller.id}|${itemId}`;
    if ((seen.get(key) ?? 0) < now()) {
      if (!(await video(caller, itemId))) return notFound(reply);
      if (seen.size > 2000) seen.clear();
      seen.set(key, now() + SEEN_MS);
    }
    const answer = d.translator.cues(itemId, since, position);
    return answer ? ok(reply, answer) : notFound(reply);
  });
}
