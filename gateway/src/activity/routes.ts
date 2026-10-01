// The member's own activity and viewing preferences, behind the visibility and rate-limit filters:
//   - History/… (JC/Api/HistoryController.cs);
//   - ContinueWatching/… (JC/Api/ContinueWatchingController.cs);
//   - Viewing/Mine (JC/Api/ViewingController.cs): the version (original, dubbed, subtitled) and the
//     subtitle languages, written to the member's Jellyfin playback settings too;
//   - AutoRequests/Mine (JC/Api/AutoRequestsController.cs): the "next season" option. The requests
//     it makes are step 3's.

import type { FastifyBaseLogger } from 'fastify';
import { body, field, message, noContent, notFound, ok, queryBool, routeGuid, stringField, stringListField } from '../api/http.js';
import type { Router } from '../api/router.js';
import { findLanguageInfo, threeLetterOf } from '../catalog/jellyfin-localization.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { ServerSettings } from '../members/directory.js';
import { normalizeLanguagePreference, type MemberPrefs, type PrefsStore } from '../members/prefs.js';
import type { SettingsStore } from '../settings.js';
import type { HistoryStore } from './history.js';
import type { HiddenResumeStore } from './resume.js';

const MAX_RETURNED = 1000; // HistoryController.cs:30
const MAX_SUBTITLE_LANGUAGES = 5; // ViewingController.cs:33

/** LanguageCodes.TwoLetter (JC/Services/LanguageCodes.cs:35-50). */
export function twoLetter(language: string | null | undefined): string | null {
  if (!language || !language.trim() || language.trim().toLowerCase() === 'und') return null;
  const trimmed = language.trim();
  const two = findLanguageInfo(trimmed)?.twoLetter;
  if (two && two.trim()) return two.toLowerCase();
  return trimmed.length === 2 ? trimmed.toLowerCase() : null;
}

/** LanguageCodes.ThreeLetter (:57-58). */
export const threeLetter = (language: string | null | undefined) => (!language || !language.trim() ? null : threeLetterOf(findLanguageInfo(language.trim())));

/** LanguagePolicy.PlaybackFor (JC/Services/LanguagePolicy.cs:178-187). */
export function playbackFor(preference: string, dub3: string, firstSubtitle3: string | null) {
  switch (normalizeLanguagePreference(preference)) {
    case 'dubbed': return { setAudio: true, audioLanguage: dub3 as string | null, playDefaultAudioTrack: false, subtitleLanguage: firstSubtitle3, alwaysSubtitles: false };
    case 'original': return { setAudio: true, audioLanguage: null, playDefaultAudioTrack: true, subtitleLanguage: firstSubtitle3, alwaysSubtitles: false };
    case 'subtitled': return { setAudio: true, audioLanguage: null, playDefaultAudioTrack: true, subtitleLanguage: dub3 as string | null, alwaysSubtitles: true };
    default: return { setAudio: false, audioLanguage: null, playDefaultAudioTrack: true, subtitleLanguage: firstSubtitle3, alwaysSubtitles: false };
  }
}

export interface ActivityDeps {
  history: HistoryStore;
  resume: HiddenResumeStore;
  prefs: PrefsStore;
  settings: SettingsStore;
  server: ServerSettings;
  jellyfin: JellyfinClient;
  log: FastifyBaseLogger;
}

export function activityRoutes(r: Router, d: ActivityDeps) {
  const member = { access: 'member' as const, filters: true };

  // ---- history

  /**
   * GET History/Mine (:55-68): hidden, or the 1 000 latest. With the item and its series (ViewLok's, 15/10/2026: the app
   * shows their pictures; JellyCrowd gave names only).
   */
  r.get('/History/Mine', member, (_req, reply, caller) => {
    if (d.prefs.get(caller.id).historyHidden) return ok(reply, { Hidden: true, Entries: [] });
    return ok(reply, {
      Hidden: false,
      Entries: d.history.byUser(caller.id, MAX_RETURNED).map((x) => ({
        Id: x.id, Title: x.itemName, ItemType: x.itemType, SeriesName: x.seriesName, Season: x.season, Episode: x.episode,
        LibraryName: x.libraryName, PlayedAtUtc: x.playedAt, Minutes: x.minutes, ItemId: x.itemId, SeriesId: x.seriesId || null,
      })),
    });
  });

  /** POST History/Mine/Hidden?hidden= (:77-88): recording goes on. */
  r.post('/History/Mine/Hidden', member, (req, reply, caller) => {
    const hidden = queryBool(req, 'hidden');
    d.prefs.update(caller.id, (p) => {
      p.historyHidden = hidden;
    });
    return noContent(reply);
  });

  /** POST History/Mine/Clear (:96-103): the count; the admin statistics lose them too (shared store). */
  r.post('/History/Mine/Clear', member, (_req, reply, caller) => ok(reply, d.history.deleteByUser(caller.id)));

  /** POST History/Mine/{id}/Delete (:113-121). */
  r.post('/History/Mine/:id/Delete', member, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    return id !== null && d.history.deleteOne(caller.id, id) ? noContent(reply) : notFound(reply);
  });

  // ---- "Continue watching"

  /** GET ContinueWatching/Hidden (:53-59). */
  r.get('/ContinueWatching/Hidden', member, (_req, reply, caller) => ok(reply, d.resume.mine(caller.id)));

  /** POST ContinueWatching/Hide/{itemId} (:69-92): 404 for an item Jellyfin does not have. A second version counts. */
  r.post('/ContinueWatching/Hide/:itemId', member, async (req, reply, caller) => {
    const itemId = routeGuid((req.params as { itemId: string }).itemId);
    if (itemId === null) return notFound(reply);
    const item = await d.jellyfin.item(itemId, '', caller.id);
    if (!item) return notFound(reply);
    const seriesId = item.Type === 'Episode' ? normalizeId(String(item.SeriesId ?? '')) : item.Type === 'Series' ? itemId : null;
    const seriesName = typeof item.SeriesName === 'string' ? item.SeriesName : '';
    const title = item.Type === 'Episode' && seriesName ? seriesName : (item.Name ?? '');
    d.resume.hide(caller.id, itemId, seriesId === '00000000000000000000000000000000' ? null : seriesId, title);
    return noContent(reply);
  });

  /** POST ContinueWatching/Unhide/{itemId} (:102-109). */
  r.post('/ContinueWatching/Unhide/:itemId', member, (req, reply, caller) => {
    const itemId = routeGuid((req.params as { itemId: string }).itemId);
    return itemId !== null && d.resume.unhide(caller.id, itemId) ? noContent(reply) : notFound(reply);
  });

  // ---- viewing preferences

  // LanguageCodes.DubLanguage (:73-78): DubbedLanguage, else the server's metadata language; "en" at worst.
  const dubLanguage = async () => {
    const configured = d.settings.get('DubbedLanguage') as string;
    const language = configured.trim() ? configured : await d.server.metadataLanguage();
    return twoLetter(language) ?? 'en';
  };

  // ViewingController.Mine (:73-88).
  const viewing = async (p: MemberPrefs) => {
    const s = d.settings.all();
    return {
      LanguagePreferencesAvailable: s.LanguagePreferencesEnabled === true,
      SubtitleDownloadsAvailable: s.SubtitleDownloadsEnabled === true,
      DubLanguage: await dubLanguage(),
      LanguagePreference: normalizeLanguagePreference(p.languagePreference),
      SubtitleLanguages: p.subtitleLanguages,
    };
  };

  r.get('/Viewing/Mine', member, async (_req, reply, caller) => ok(reply, await viewing(d.prefs.get(caller.id))));

  /**
   * POST Viewing/Mine (:99-143): the version must be original, dubbed, subtitled or empty;
   * subtitles five two-letter codes at most; each saved only when the admin offers it. Then the
   * member's Jellyfin playback settings (:150-191): best-effort, the preferences stay saved.
   */
  r.post('/Viewing/Mine', member, async (req, reply, caller) => {
    const b = body(req);
    if (b === null) return message(reply, 400, 'Preferences are required.');
    const raw = stringField(b, 'LanguagePreference');
    const preference = normalizeLanguagePreference(raw);
    if (preference === '' && raw !== undefined && raw.trim() !== '') return message(reply, 400, "The version must be 'original', 'dubbed', 'subtitled' or empty.");
    const languages = [...new Set((field(b, 'SubtitleLanguages') === undefined ? [] : stringListField(b, 'SubtitleLanguages') ?? []).map((l) => (l ?? '').trim().toLowerCase()))];
    if (languages.length > MAX_SUBTITLE_LANGUAGES || languages.some((l) => !/^[a-z]{2}$/.test(l))) {
      return message(reply, 400, 'Subtitle languages must be up to five two-letter codes.');
    }
    const s = d.settings.all();
    const before = d.prefs.get(caller.id).languagePreference;
    const saved = d.prefs.update(caller.id, (p) => {
      if (s.LanguagePreferencesEnabled === true) p.languagePreference = preference;
      if (s.SubtitleDownloadsEnabled === true) p.subtitleLanguages = languages;
    });
    await applyPlayback(caller.id, saved, before);
    return ok(reply, await viewing(d.prefs.get(caller.id)));
  });

  // ApplyPlaybackAsync (:150-191), through POST /Users/Configuration with the gateway's key. Leaving the VOSTFR
  // puts back the subtitle mode the member had before it (decided 02/10/2026; JellyCrowd left Always).
  const applyPlayback = async (userId: string, p: MemberPrefs, before: string) => {
    try {
      const s = d.settings.all();
      const user = await d.jellyfin.getUser(userId);
      const configuration = user?.Configuration as Record<string, unknown> | undefined;
      if (!configuration || typeof configuration !== 'object') return;
      const dub3 = threeLetter(await dubLanguage());
      const firstSubtitle = s.SubtitleDownloadsEnabled === true ? p.subtitleLanguages[0] ?? null : null;
      const settings = playbackFor(s.LanguagePreferencesEnabled === true ? p.languagePreference : '', dub3 ?? '', firstSubtitle === null ? null : threeLetter(firstSubtitle));
      const next = { ...configuration };
      if (settings.setAudio) {
        next.AudioLanguagePreference = settings.audioLanguage;
        next.PlayDefaultAudioTrack = settings.playDefaultAudioTrack;
      }
      if (settings.subtitleLanguage) next.SubtitleLanguagePreference = settings.subtitleLanguage;
      const current = typeof configuration.SubtitleMode === 'string' ? configuration.SubtitleMode : null;
      let keep: string | null | undefined;
      if (settings.alwaysSubtitles) {
        next.SubtitleMode = 'Always';
        // Entering the VOSTFR: what the member had, Always included; saved again as VOSTFR: kept as it was.
        if (before !== 'subtitled') keep = current;
      } else if (before === 'subtitled' && current === 'Always') {
        next.SubtitleMode = p.subtitleModeBefore ?? 'Default';
        keep = null;
      }
      await d.jellyfin.updateUserConfiguration(userId, next);
      if (keep !== undefined) d.prefs.update(userId, (q) => { q.subtitleModeBefore = keep; });
    } catch (err) {
      d.log.warn({ err: (err as Error).message }, 'viewing: could not set the member\'s playback settings');
    }
  };

  // ---- next season

  /** GET AutoRequests/Mine (:48-61). */
  r.get('/AutoRequests/Mine', member, (_req, reply, caller) => {
    const s = d.settings.all();
    return ok(reply, {
      Available: s.AutoNextSeasonEnabled === true,
      Enabled: d.prefs.get(caller.id).autoRequestNextSeason,
      EpisodesLeft: Math.min(10, Math.max(0, s.AutoNextSeasonEpisodesLeft as number)),
    });
  });

  /** POST AutoRequests/Mine?enabled= (:71-89): 403 to turn it on when not offered; off always. */
  r.post('/AutoRequests/Mine', member, (req, reply, caller) => {
    const enabled = queryBool(req, 'enabled');
    if (enabled && d.settings.get('AutoNextSeasonEnabled') !== true) return message(reply, 403, 'Automatic requests are not offered on this server.');
    d.prefs.update(caller.id, (p) => {
      p.autoRequestNextSeason = enabled;
    });
    return noContent(reply);
  });
}
