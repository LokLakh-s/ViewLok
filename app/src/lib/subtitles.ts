// ViewLok's own subtitle calls (gateway/src/subtitles/), with this device's header and the session's token:
//   - what each text track of a media source says once the server read it (its language when the file says
//     none, whether it is for the deaf), for the player's menus;
//   - the subtitles the providers (Open Subtitles) offer for a movie or an episode, and adding one (any member,
//     ten a day: decided 02/10/2026);
//   - subtitles translated into French by the server's local LLM while the member watches (any member, no limit:
//     decided 17/11/2026; lib/subtitleTranslation.ts).

import { currentLang, t } from '@/i18n';
import { sessionStore } from './auth/store';
import { gatewayUrl } from './config';
import { deviceInfo } from './device';
import { buildAuthorizationHeader } from './jellyfin/header';
import type { TrackInsight } from './playback/tracks';

export interface RemoteSubtitle {
  Id: string;
  Name?: string | null;
  /** ISO 639-2 ("fre"). */
  Language?: string | null;
  Format?: string | null;
  Provider?: string | null;
  Author?: string | null;
  Comment?: string | null;
  Downloads?: number | null;
  Rating?: number | null;
  HearingImpaired?: boolean;
  Forced?: boolean;
  MachineTranslated?: boolean;
  /** Made for this very file. */
  HashMatch?: boolean;
}

/** Whether a video's subtitles can be translated (GET Subtitles/Translation/{id}). */
export interface TranslationState {
  Possible: boolean;
  /** Why not: off (the administrator's switch), french (it has French subtitles), source (nothing to translate from). */
  Reason?: 'off' | 'french' | 'source';
  /** ISO 639-2: the language translated from. */
  SourceLanguage?: string | null;
  Status?: 'running' | 'done' | 'failed' | 'replaced';
  /** 0–1. */
  Progress?: number;
}

/** The cues translated since a call (GET Subtitles/Translation/{id}/Cues): seconds, the text may hold <i>. */
export interface TranslatedCues {
  Status: 'running' | 'done' | 'failed' | 'replaced';
  Progress: number;
  Seq: number;
  Cues: { Start: number; End: number; Text: string }[];
}

export class SubtitleCallError extends Error {
  constructor(readonly status: number) {
    super(`subtitles: ${status}`);
    this.name = 'SubtitleCallError';
  }
}

/** The languages a search offers (ISO 639-2/B, as the providers take them). */
export const SEARCH_LANGUAGES = ['fre', 'eng', 'spa', 'ger', 'ita', 'por', 'dut', 'swe', 'dan', 'nor', 'fin', 'pol', 'rus', 'tur', 'ara', 'heb', 'jpn', 'kor', 'chi'];

/** A search's first language: the app's. */
export const defaultSearchLanguage = () => (currentLang() === 'fr' ? 'fre' : 'eng');

/** What a failed search or addition tells the member. */
export function subtitleErrorText(e: unknown): string {
  const status = e instanceof SubtitleCallError ? e.status : 0;
  if (status === 429) return t('title.subtitles.tooMany');
  if (status === 503) return t('title.subtitles.unavailable');
  return t('title.subtitles.failed');
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export function createSubtitlesClient(o: { authorization(): string; fetchFn?: FetchFn; base?: string }) {
  const fetchFn = o.fetchFn ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const base = o.base ?? gatewayUrl();
  const call = async <T>(method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal): Promise<T> => {
    let res: Response;
    try {
      res = await fetchFn(`${base}${path}`, {
        method, signal,
        headers: { authorization: o.authorization(), accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new SubtitleCallError(0);
    }
    if (!res.ok) throw new SubtitleCallError(res.status);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  };
  const q = encodeURIComponent;
  return {
    /** By stream index: what the server read of each text track (nothing for tracks it could not read). */
    async insights(itemId: string, mediaSourceId: string, signal?: AbortSignal): Promise<Record<number, TrackInsight>> {
      const answer = await call<{ Tracks?: { Index: number; Language?: string | null; HearingImpaired?: boolean; MachineTranslated?: boolean }[] }>(
        'GET', `/Subtitles/Insights/${q(itemId)}?mediaSourceId=${q(mediaSourceId)}`, undefined, signal);
      const out: Record<number, TrackInsight> = {};
      for (const t of answer?.Tracks ?? []) {
        out[t.Index] = { language: t.Language ?? null, hearingImpaired: t.HearingImpaired === true, ...(t.MachineTranslated ? { machineTranslated: true } : {}) };
      }
      return out;
    },
    search: (itemId: string, language: string, signal?: AbortSignal) =>
      call<RemoteSubtitle[]>('GET', `/Subtitles/Search/${q(itemId)}?language=${q(language)}`, undefined, signal).then((l) => l ?? []),
    download: (itemId: string, subtitleId: string) => call<void>('POST', `/Subtitles/Download/${q(itemId)}`, { SubtitleId: subtitleId }),
    translation: (itemId: string, mediaSourceId: string, signal?: AbortSignal) =>
      call<TranslationState>('GET', `/Subtitles/Translation/${q(itemId)}?mediaSourceId=${q(mediaSourceId)}`, undefined, signal),
    /** Starts the translation (or joins it), from where the member watches. */
    translate: (itemId: string, mediaSourceId: string, position: number) =>
      call<TranslationState>('POST', `/Subtitles/Translation/${q(itemId)}`, { MediaSourceId: mediaSourceId, Position: Math.max(0, position) }),
    translatedCues: (itemId: string, since: number, position: number, signal?: AbortSignal) =>
      call<TranslatedCues>('GET', `/Subtitles/Translation/${q(itemId)}/Cues?since=${since}&position=${Math.max(0, position).toFixed(1)}`, undefined, signal),
  };
}

export const subtitles = createSubtitlesClient({ authorization: () => buildAuthorizationHeader(deviceInfo(), sessionStore.token()) });
