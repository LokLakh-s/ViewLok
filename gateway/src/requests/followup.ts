// What follows a title becoming available, as JellyCrowd's AvailabilityFollowUp does
// (JC/Services/AvailabilityFollowUp.cs, LanguagePolicy.cs, SubtitlePicker.cs, line references
// below), three minutes later - the time Jellyfin needs to probe the new files (lesson 38):
//   - each subtitle language the requester wants and the file lacks is fetched through the
//     subtitle providers installed in Jellyfin (GET/POST /Items/{id}/RemoteSearch/Subtitles…);
//   - a requester whose version (VO, VF, VOSTFR) is not met gets one short notice; nothing is said
//     when it cannot be sure.
// Only while LanguagePreferencesEnabled or SubtitleDownloadsEnabled; 60 videos per title at most.

import type { FastifyBaseLogger } from 'fastify';
import { parseDetails } from '../catalog/parse.js';
import { findLanguageInfo } from '../catalog/jellyfin-localization.js';
import { threeLetter, twoLetter } from '../activity/routes.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { LibraryIndex } from '../library/index.js';
import type { ServerSettings } from '../members/directory.js';
import { normalizeLanguagePreference, type PrefsStore } from '../members/prefs.js';
import type { NotificationService } from '../notify/service.js';
import { wasUnreleasedRequest } from '../notify/messages.js';
import type { SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { RequestRecord } from './model.js';

export const FOLLOW_UP_DELAY_MS = 3 * 60_000; // :29
export const MAX_VIDEOS_PER_TITLE = 60; // :26

export type LanguageNotice = 'None' | 'DubbedOnly' | 'OriginalOnly' | 'NoSubtitles';

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!a.trim() && a.trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * LanguagePolicy.Evaluate (:112-143): says nothing when unsure - no preference, an unknown
 * original language, an untagged or missing audio track, or an original that is the dub.
 */
export function evaluateNotice(preference: string, originalLanguage: string | null, audio: readonly (string | null)[], subtitles: readonly (string | null)[], dub: string): LanguageNotice {
  const pref = normalizeLanguagePreference(preference);
  if (!pref || !originalLanguage || !originalLanguage.trim() || !dub.trim() || audio.length === 0
    || audio.some((l) => !l || !l.trim()) || same(originalLanguage, dub)) return 'None';
  const hasOriginal = audio.some((l) => same(l, originalLanguage));
  const hasDub = audio.some((l) => same(l, dub));
  const hasSubtitles = subtitles.some((l) => same(l, dub));
  if (pref === 'original' && !hasOriginal && hasDub) return 'DubbedOnly';
  if (pref === 'dubbed' && !hasDub && hasOriginal) return 'OriginalOnly';
  if (pref === 'subtitled' && !hasOriginal && hasDub) return 'DubbedOnly';
  if (pref === 'subtitled' && hasOriginal && !hasSubtitles) return 'NoSubtitles';
  return 'None';
}

/** LanguagePolicy.SubtitlesWanted (:153-166): those picked, plus the dub language for VOSTFR first. */
export function subtitlesWanted(preference: string, picked: readonly string[], dub: string): string[] {
  const wanted = [...picked];
  if (normalizeLanguagePreference(preference) === 'subtitled' && dub.trim()) wanted.unshift(dub);
  return [...new Set(wanted.filter((l) => l && l.trim()).map((l) => l.trim().toLowerCase()))];
}

/** A provider's result (Jellyfin's RemoteSubtitleInfo), the fields the choice reads. */
export interface RemoteSubtitle {
  Id?: string | null;
  IsHashMatch?: boolean | null;
  HearingImpaired?: boolean | null;
  DownloadCount?: number | null;
  CommunityRating?: number | null;
  AiTranslated?: boolean | null;
  MachineTranslated?: boolean | null;
  Forced?: boolean | null;
}

/**
 * SubtitlePicker.Pick (:20-30): never AI- or machine-translated, never forced; then an exact match
 * of the file, regular before hearing-impaired, most downloaded, best rated.
 */
export function pickSubtitle(results: readonly RemoteSubtitle[]): RemoteSubtitle | null {
  const ok = results.map((r, i) => ({ r, i }))
    .filter(({ r }) => r && typeof r.Id === 'string' && r.Id.length > 0 && r.AiTranslated !== true && r.MachineTranslated !== true && r.Forced !== true);
  ok.sort((a, b) => Number(b.r.IsHashMatch === true) - Number(a.r.IsHashMatch === true)
    || Number(a.r.HearingImpaired === true) - Number(b.r.HearingImpaired === true)
    || (b.r.DownloadCount ?? 0) - (a.r.DownloadCount ?? 0)
    || (b.r.CommunityRating ?? 0) - (a.r.CommunityRating ?? 0)
    || a.i - b.i);
  return ok[0]?.r ?? null;
}

export interface FollowUpDeps {
  settings: SettingsStore;
  prefs: PrefsStore;
  index: LibraryIndex;
  jellyfin: JellyfinClient;
  server: ServerSettings;
  tmdb: CachingTmdbClient;
  notifications: NotificationService;
  log: FastifyBaseLogger;
  delayMs?: number;
}

export class AvailabilityFollowUp {
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(private readonly d: FollowUpDeps) {}

  /** LanguageCodes.DubLanguage (:104-109): DubbedLanguage, else the server's metadata language, else English. */
  async dubLanguage(): Promise<string> {
    const configured = this.d.settings.get('DubbedLanguage') as string;
    const language = configured.trim() ? configured : await this.d.server.metadataLanguage().catch(() => '');
    return twoLetter(language) ?? 'en';
  }

  /** Schedule (:84-108). */
  schedule(available: readonly RequestRecord[]): void {
    const s = this.d.settings.all();
    if (available.length === 0 || !(s.LanguagePreferencesEnabled === true || s.SubtitleDownloadsEnabled === true)) return;
    const snapshot = [...available];
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.process(snapshot).catch((err: unknown) => this.d.log.warn({ err: (err as Error).message }, 'language follow-up failed'));
    }, this.d.delayMs ?? FOLLOW_UP_DELAY_MS);
    timer.unref();
    this.timers.add(timer);
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  /** ProcessAsync (:116-129): one requester and title (or season) at a time. */
  async process(available: readonly RequestRecord[]): Promise<void> {
    const groups = new Map<string, RequestRecord[]>();
    for (const r of available) {
      const key = `${r.userId}|${r.tmdbId}|${r.mediaType}|${r.season ?? ''}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    for (const group of groups.values()) {
      try {
        await this.processTitle(group);
      } catch (err) {
        this.d.log.warn({ err: (err as Error).message, title: group[0]!.title }, 'could not follow up a title');
      }
    }
  }

  // ProcessTitleAsync (:131-176).
  private async processTitle(requests: RequestRecord[]): Promise<void> {
    const s = this.d.settings.all();
    const first = requests[0]!;
    const prefs = this.d.prefs.get(first.userId);
    const preference = s.LanguagePreferencesEnabled === true ? normalizeLanguagePreference(prefs.languagePreference) : '';
    const dub = await this.dubLanguage();
    const wanted = s.SubtitleDownloadsEnabled === true ? subtitlesWanted(preference, prefs.subtitleLanguages, dub) : [];
    if (!preference && wanted.length === 0) return;
    const original = preference ? await this.originalLanguage(first) : null;
    let notice: LanguageNotice = 'None';
    for (const videoId of this.videos(requests)) {
      const streams = await this.streams(videoId);
      if (streams === null) continue;
      const subtitles = streams.filter((x) => x.Type === 'Subtitle').map((x) => twoLetter(x.Language));
      for (const language of wanted.filter((l) => !subtitles.some((x) => (x ?? '').toLowerCase() === l.toLowerCase()))) {
        if (await this.fetchSubtitle(videoId, language)) subtitles.push(language);
      }
      if (notice === 'None' && preference) {
        const audio = streams.filter((x) => x.Type === 'Audio').map((x) => twoLetter(x.Language));
        notice = evaluateNotice(preference, original, audio, subtitles, dub);
      }
    }
    if (notice !== 'None') await this.announce(first, notice, dub);
  }

  // Videos (:179-208): the movie, the episode, or a season's / series' episodes in order; 60 at most.
  private videos(requests: RequestRecord[]): string[] {
    const ids: (string | null)[] = [];
    for (const r of requests) {
      if (r.mediaType !== 'tv') ids.push(this.d.index.findItemId(r.mediaType, r.tmdbId));
      else if (r.episode !== null) ids.push(this.d.index.findEpisodeItemId(r.tmdbId, r.season, r.episode));
      else {
        for (const k of [...this.d.index.listEpisodeKeys(r.tmdbId, r.season)].sort((a, b) => a.season - b.season || a.episode - b.episode)) {
          ids.push(this.d.index.findEpisodeItemId(r.tmdbId, k.season, k.episode));
        }
      }
    }
    return [...new Set(ids.filter((x): x is string => !!x))].slice(0, MAX_VIDEOS_PER_TITLE);
  }

  // The file's tracks (GetMediaStreams): GET /Items?ids=…&fields=MediaStreams; null when gone.
  private async streams(itemId: string): Promise<{ Type: string; Language: string | null }[] | null> {
    const item = await this.d.jellyfin.item(itemId, 'MediaStreams');
    if (!item) return null;
    const list = Array.isArray(item.MediaStreams) ? item.MediaStreams : [];
    return list.flatMap((m) => (typeof m === 'object' && m !== null
      ? [{ Type: String((m as Record<string, unknown>).Type ?? ''), Language: typeof (m as Record<string, unknown>).Language === 'string' ? (m as Record<string, string>).Language! : null }]
      : []));
  }

  // FetchSubtitleAsync (:211-236): whether one was added.
  private async fetchSubtitle(itemId: string, language: string): Promise<boolean> {
    const three = threeLetter(language);
    if (!three) return false;
    try {
      const best = pickSubtitle(await this.d.jellyfin.searchSubtitles(itemId, three) as RemoteSubtitle[]);
      if (!best) return false;
      await this.d.jellyfin.downloadSubtitle(itemId, best.Id!);
      return true;
    } catch (err) {
      this.d.log.info({ language, itemId, err: (err as Error).message }, 'no subtitle could be added');
      return false;
    }
  }

  // OriginalLanguageAsync (:238-249).
  private async originalLanguage(r: RequestRecord): Promise<string | null> {
    try {
      return twoLetter(parseDetails(await this.d.tmdb.details(r.mediaType, r.tmdbId, 'en-US'), r.mediaType)?.OriginalLanguage ?? null);
    } catch {
      return null;
    }
  }

  /**
   * Announce (:251-278): one short message, in the member's language; the dub's own label when the
   * texts have one ("VF"), else "<language> dub"; Available(Un)Released as the request was.
   */
  private async announce(r: RequestRecord, notice: LanguageNotice, dub: string): Promise<void> {
    const kind = wasUnreleasedRequest(r) ? 'AvailableUnreleased' : 'AvailableReleased';
    await this.d.notifications.personal(r.userId, kind, (t) => {
      const nameKey = `lang_${dub}`;
      const name = t(nameKey);
      const language = !name || name === nameKey ? findLanguageInfo(dub)?.displayName ?? dub : name;
      const dubKey = `lang_dub_${dub}`;
      let dubLabel = t(dubKey);
      if (dubLabel === dubKey) dubLabel = t('lang_dub_label').replaceAll('{language}', language);
      const title = r.season !== null && r.mediaType === 'tv' ? `${r.title} (S${r.season})` : r.title;
      const key = notice === 'DubbedOnly' ? 'lang_notice_dubbed_only' : notice === 'OriginalOnly' ? 'lang_notice_original_only' : 'lang_notice_no_subtitles';
      const body = t(key).replaceAll('{title}', title).replaceAll('{dub}', dubLabel).replaceAll('{language}', language);
      return { title: r.title, subject: t('lang_notice_subject'), body };
    }, r.posterPath);
  }
}
