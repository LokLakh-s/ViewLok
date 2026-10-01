// Settings/… (JC/Api/SettingsController.cs, no visibility nor rate-limit filter): what the app's
// pages need to know of ViewLok's settings, the member's own visibility, and the announcement.
//
// Fields of JellyCrowd's answers that are not ViewLok's are kept in the shape with a fixed value:
// SkipOutroEnabled and HideNativeDrawer false (segments stay with JellyCrowd, jellyfin-web's
// drawer is not ViewLok's), GuideLinkUrl "" (read by nothing, 2-membres §6.6), and the
// presentational branding fields empty (they themed jellyfin-web).
//
// ViewLok's own (asked 19/10/2026): the announcement may end (AnnouncementEndsAt, sent with it): once past, no one is
// served it any more, as if cleared; its text stays in the settings until the next one.

import { field, guidListField, message, noContent, ok, stringField } from '../api/http.js';
import type { Caller } from '../api/caller.js';
import type { Router } from '../api/router.js';
import { restrictionFor, isRestricted } from '../catalog/restriction.js';
import type { SettingsStore } from '../settings.js';
import type { MemberPolicy } from './policy.js';

export function settingsRoutes(r: Router, settings: SettingsStore, policy: MemberPolicy, now: () => Date = () => new Date(),
  /** The bricks' fields for the caller (hooks.ts): their entries in the app's menu. */
  bricks: (caller: Caller) => Promise<Record<string, unknown>> = async () => ({}),
  /** Whether the caller may report a bad media (requests/bad-media.ts, 12/11/2026: Radarr or Sonarr set up, not a child). */
  badMedia: (caller: Caller) => boolean = () => false) {
  /** The announcement's end, when it has one (ISO), and whether it is past. */
  const ending = () => {
    const at = settings.get('AnnouncementEndsAt');
    const endsAt = typeof at === 'string' ? at : null;
    return { endsAt, over: endsAt !== null && Date.parse(endsAt) <= now().getTime() };
  };
  /** GET Settings/Language (:54-83), anonymous: only a global announcement, links only when enabled. */
  r.getAnonymous('/Settings/Language', (_req, reply) => {
    const s = settings.all();
    const str = (k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');
    const level = str('AnnouncementLevel');
    const end = ending();
    return ok(reply, {
      Language: str('Language').trim() ? str('Language') : 'auto',
      Hidden: s.HiddenFromUsers === true,
      CommentsEnabled: s.CommentsEnabled === true,
      AllowUserRetrySearch: s.AllowUserRetrySearch === true,
      AnnouncementText: (s.AnnouncementGroupIds as string[]).length === 0 && !end.over ? str('AnnouncementText') : '',
      AnnouncementEndsAt: end.over ? null : end.endsAt,
      AnnouncementLevel: level.trim() ? level : 'green',
      DiscordInviteUrl: s.DiscordInviteEnabled === true ? str('DiscordInviteUrl') : '',
      SupportLinkUrl: s.SupportLinkEnabled === true ? str('SupportLinkUrl') : '',
      FeedbackLinkUrl: s.FeedbackLinkEnabled === true ? str('FeedbackLinkUrl') : '',
      GuideLinkUrl: '',
      GuideEnabled: s.GuideLinkEnabled === true,
      SkipOutroEnabled: false,
      HideNativeDrawer: false,
      MoviesEnabled: s.MoviesEnabled === true,
      SeriesEnabled: s.SeriesEnabled === true,
      AllowSeriesRequests: s.AllowSeriesRequests === true,
      AllowSeasonRequests: s.AllowSeasonRequests === true,
      AllowEpisodeRequests: s.AllowEpisodeRequests === true,
      // ViewLok's own (21/10/2026): playlists and collections in the app, off unless the administrator turns them on.
      PlaylistsEnabled: s.PlaylistsEnabled === true,
      CollectionsEnabled: s.CollectionsEnabled === true,
    });
  });

  /** GET Settings/Branding (:120-145), anonymous: the drawer links and their switch. */
  r.getAnonymous('/Settings/Branding', (_req, reply) => {
    const s = settings.all();
    return ok(reply, {
      Enabled: s.BrandingEnabled === true, LogoUrl: '', FaviconUrl: '', DefaultAvatarUrl: '', BackgroundUrl: '', BackgroundColor: '',
      AccentColor: '', FontFamily: '', FontUrl: '', CustomCss: '', PresetCompactEpisodes: false, PresetDarkIndicators: false,
      PresetNarrowChannels: false, PresetHideBackdrop: false, PresetButtonTweaks: false, DrawerLinks: s.BrandingDrawerLinks,
    });
  });

  /** GET Settings/Visibility (:153-174): the caller's view, the announcement meant for them. */
  r.get('/Settings/Visibility', { access: 'member' }, async (_req, reply, caller) => {
    const s = settings.all();
    const text = typeof s.AnnouncementText === 'string' ? s.AnnouncementText : '';
    const level = typeof s.AnnouncementLevel === 'string' && s.AnnouncementLevel.trim() ? s.AnnouncementLevel : 'green';
    const child = policy.childOf(caller.id);
    const end = ending();
    return ok(reply, {
      Visible: policy.isVisibleTo(caller.id, caller.isAdmin, s.HiddenFromUsers === true),
      IsAdmin: caller.isAdmin,
      AnnouncementText: !end.over && policy.shouldSeeAnnouncement(text, s.AnnouncementGroupIds as string[], caller.id, caller.isAdmin) ? text : '',
      AnnouncementLevel: level,
      AnnouncementEndsAt: end.over ? null : end.endsAt,
      IsChild: !caller.isAdmin && child !== null,
      IsRestricted: isRestricted(restrictionFor(caller.policy, child?.maxAge ?? null)),
      IsParent: policy.childrenOf(caller.id).length > 0,
      ...(await bricks(caller)),
      // ViewLok's own (12/11/2026): « Mauvais média » on a movie or an episode, and Réglages › Médias signalés.
      BadMedia: badMedia(caller),
    });
  });

  /**
   * POST Settings/Announcement (:182-207), administrators: text trimmed, level green, yellow or
   * red (else green), target groups replaced, without duplicates nor empty ids; 204. ViewLok's own: its end
   * (EndsAt, an ISO time) replaced too, absent or null: none; a time that is not one, or already past, is a 400.
   */
  r.post('/Settings/Announcement', { access: 'admin' }, (req, reply) => {
    const body = req.body;
    const level = (stringField(body, 'Level') ?? '').toLowerCase();
    const groups = field(body, 'GroupIds') === undefined ? [] : (guidListField(body, 'GroupIds') ?? []);
    const endsAt = stringField(body, 'EndsAt');
    const end = endsAt ? Date.parse(endsAt) : null;
    if (end !== null && (Number.isNaN(end) || end <= now().getTime())) return message(reply, 400, 'EndsAt must be a time to come.');
    settings.update({
      AnnouncementText: (stringField(body, 'Text') ?? '').trim(),
      AnnouncementLevel: level === 'green' || level === 'yellow' || level === 'red' ? level : 'green',
      AnnouncementGroupIds: groups,
      AnnouncementEndsAt: end === null ? null : new Date(end).toISOString(),
    });
    return noContent(reply);
  });
}
