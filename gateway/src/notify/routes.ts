// Notifications/… : the member's bell and preferences (JC/Api/UserNotificationsController.cs,
// visibility and rate-limit filters) and the administrators' channel test
// (JC/Api/NotificationsController.cs, no filter). ViewLok adds Notifications/Mine/Language, where
// the app declares the member's language.

import { boolField, body, field, message, noContent, ok, problem, routeGuid, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { ActivityLog } from '../members/activity.js';
import { PrefsStore } from '../members/prefs.js';
import { scrubSecrets } from '../settings.js';
import type { Bell } from './bell.js';
import { failureDetail, type NotificationService } from './service.js';
import { twoLetters } from './strings.js';

/** IsValidEmail (UserNotificationsController.cs:207-221). */
export function isValidEmail(email: string): boolean {
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@') || at === email.length - 1) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return !/\s/.test(email) && local.length > 0 && domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.');
}

/** A declared language: two letters ("fr-FR" read as "fr"), "" or null to forget it; undefined when invalid. */
function declaredLanguage(value: unknown): string | null | undefined {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  return twoLetters(value) ?? undefined;
}

export function notificationRoutes(
  r: Router,
  deps: {
    bell: Bell; prefs: PrefsStore; notifications: NotificationService; activity: ActivityLog; accountEmail?: (userId: string) => string | null;
    /** The secrets' values, masked in a test's failure (settings.ts, scrubSecrets). */
    secrets?: () => string[];
  },
) {
  /** The prefs, with the provider account's e-mail: where e-mails go when the member gives none (ViewLok's own field). */
  const withAccount = (dto: Record<string, unknown>, userId: string) => ({ ...dto, AccountEmail: deps.accountEmail?.(userId) ?? null });
  const member = { access: 'member' as const, filters: true };

  /** GET Notifications/Mine (:57-64): newest first, with the unread count. */
  r.get('/Notifications/Mine', member, (_req, reply, caller) => {
    const items = deps.bell.mine(caller.id);
    return ok(reply, { Items: items, Unread: items.filter((n) => !n.Read).length });
  });

  /** POST Notifications/Mine/Read (:72-79): every one read. */
  r.post('/Notifications/Mine/Read', member, (_req, reply, caller) => {
    deps.bell.markAllRead(caller.id);
    return noContent(reply);
  });

  /**
   * POST Notifications/Mine/Read/{id} (ViewLok's own, 24/11/2026): one read, a tap on the phone's notification opening it
   * in the app (a brick's relay, bricks.ts); 204 even for an unknown id, as Clear/{id}.
   */
  r.post('/Notifications/Mine/Read/:id', member, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    if (id === null) return problem(reply, 400, "The value is not valid for 'id'.");
    deps.bell.markRead(caller.id, id);
    return noContent(reply);
  });

  /** POST Notifications/Mine/Clear (:87-94). */
  r.post('/Notifications/Mine/Clear', member, (_req, reply, caller) => {
    deps.bell.clear(caller.id, null);
    return noContent(reply);
  });

  /** POST Notifications/Mine/Clear/{id} (:196-203): 204 even for an unknown id. */
  r.post('/Notifications/Mine/Clear/:id', member, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    // An id that is not a GUID cannot be bound: 400, as ASP.NET answers.
    if (id === null) return problem(reply, 400, "The value is not valid for 'id'.");
    deps.bell.clear(caller.id, id);
    return noContent(reply);
  });

  /** GET Notifications/Mine/Prefs (:102-108): the record, or the defaults. */
  r.get('/Notifications/Mine/Prefs', member, (_req, reply, caller) => ok(reply, withAccount(PrefsStore.toDto(deps.prefs.get(caller.id)), caller.id)));

  /**
   * POST Notifications/Mine/Prefs (:117-153): a blank e-mail means the provider account's (ViewLok's own rule since
   * 16/10/2026; JellyCrowd's turned e-mail off), ByEmail false turns e-mail off (kept when the body says nothing), an
   * invalid address is a 400; the fields of the other screens are kept (and Language, unless the body gives one).
   */
  r.post('/Notifications/Mine/Prefs', member, async (req, reply, caller) => {
    const b = body(req);
    const raw = stringField(b, 'Email');
    const email = raw === undefined || !raw.trim() ? null : raw.trim();
    if (email !== null && !isValidEmail(email)) return message(reply, 400, 'Enter a valid e-mail address, or leave it blank to use your account’s.');
    const language = field(b, 'Language') === undefined ? undefined : declaredLanguage(field(b, 'Language'));
    const saved = deps.prefs.update(caller.id, (p) => {
      p.enabled = boolField(b, 'Enabled') ?? true;
      p.email = email;
      p.ntfyTopic = stringField(b, 'NtfyTopic') ?? null;
      p.notifyAvailableUnreleased = boolField(b, 'NotifyAvailableUnreleased') ?? false;
      p.notifyAvailableReleased = boolField(b, 'NotifyAvailableReleased') ?? false;
      p.notifyDecisions = boolField(b, 'NotifyDecisions') ?? false;
      p.notifyQuotaExpiry = boolField(b, 'NotifyQuotaExpiry') ?? false;
      if (language !== undefined) p.language = language;
      const byEmail = boolField(b, 'ByEmail');
      if (byEmail !== undefined) p.byEmail = byEmail;
      // ViewLok's (10/11/2026): kept when the body says nothing (an app from before them never turns them off).
      p.likedReleases = boolField(b, 'LikedReleases') ?? p.likedReleases;
      p.notifyLikedReleases = boolField(b, 'NotifyLikedReleases') ?? p.notifyLikedReleases;
    });
    deps.activity.log('info', 'user', `${caller.name} updated their notification preferences`, caller.name);
    return ok(reply, withAccount(PrefsStore.toDto(saved), caller.id));
  });

  /**
   * POST Notifications/Mine/Language (ViewLok): the language the member's app runs in, for their
   * notifications; { "Language": "fr" } (two letters, "fr-FR" read as "fr"), "" or null to forget
   * it. 204, or 400 when it is not a language code.
   */
  r.post('/Notifications/Mine/Language', member, (req, reply, caller) => {
    const value = field(body(req), 'Language');
    const language = declaredLanguage(value === undefined ? null : value);
    if (language === undefined) return message(reply, 400, 'The language must be a two-letter code (or empty).');
    deps.prefs.update(caller.id, (p) => {
      p.language = language;
    });
    return noContent(reply);
  });

  /** POST Notifications/Mine/Test (:163-187): 204, or 400 with what went wrong. */
  r.post('/Notifications/Mine/Test', member, async (_req, reply, caller) => {
    try {
      await deps.notifications.sendPersonalTest(caller.id);
      return noContent(reply);
    } catch (err) {
      return problem(reply, 400, failureDetail(err));
    }
  });

  /** POST Notifications/Test/{channel} (NotificationsController.cs:40-63), administrators. */
  r.post('/Notifications/Test/:channel', { access: 'admin' }, async (req, reply) => {
    try {
      await deps.notifications.sendTest((req.params as { channel: string }).channel);
      return noContent(reply);
    } catch (err) {
      return problem(reply, 400, scrubSecrets(failureDetail(err), deps.secrets?.() ?? []));
    }
  });
}
