// Reports and their reminder (JC/Api/ReportsController.cs, JC/Services/JsonReportStore.cs,
// ReportDigest.cs, JC/Tasks/ReportReminderTask.cs).
//   - A member files one about a title or, without a media type, a general one (no title); a child
//     account files none (decided 03/10: their parents do).
//   - Since JellyCrowd 1.11 (16/10/2026), one filed from a Jellyfin page keeps the season and episode it was
//     filed from and that page's item: "Dark · S2E5" wherever it is named, a link in the administrators' queue.
//   - The administrators hear of it at once (bell, Discord, mailbox, text channels); the member
//     hears of its resolution in the bell and, since 02/10/2026, on their own channels (2-membres §0.5).
//   - 500 reports at most, the resolved ones going first (:43-55).
//   - A brick may take a new one elsewhere (Provided.takeReport, bricks.ts): this queue keeps those from before, and
//     what the brick could not take.
//   - Every hour, a recap to the administrators when a report has waited ReportReminderDays days
//     and the last recap is as old (ReportDigest.PlanReminder, :73-97).

import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { body, field, intField, message, noContent, notFound, ok, routeGuid, stringField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import type { ActivityLog } from '../members/activity.js';
import type { NotificationService } from '../notify/service.js';
import type { Translate } from '../notify/strings.js';
import type { Caller } from '../api/caller.js';
import type { SettingsStore } from '../settings.js';

const MAX_REPORTS = 500;
const MAX_MESSAGE = 2000;
const KNOWN_TYPES = ['bug', 'subtitles', 'audio', 'quality', 'account', 'other'];

/** JC/Models/MediaReport.cs */
export interface Report {
  Id: string;
  MediaType: string;
  TmdbId: number;
  Title: string;
  /** The season a series report is about; null: the whole title. */
  Season: number | null;
  /** The episode within Season; null: the whole season or title. */
  Episode: number | null;
  /** The Jellyfin item of the page it was filed from (32 hex), '' when none. */
  ItemId: string;
  UserId: string;
  UserName: string;
  Message: string;
  Type: string;
  CreatedAt: string;
  Resolved: boolean;
  AdminResponse: string;
}

interface Row {
  id: string;
  media_type: string;
  tmdb_id: number;
  title: string;
  season: number | null;
  episode: number | null;
  item_id: string;
  user_id: string;
  user_name: string;
  message: string;
  type: string;
  created_at: string;
  resolved: number;
  admin_response: string;
}

const toReport = (r: Row): Report => ({
  Id: r.id, MediaType: r.media_type, TmdbId: r.tmdb_id, Title: r.title, Season: r.season, Episode: r.episode, ItemId: r.item_id,
  UserId: r.user_id, UserName: r.user_name, Message: r.message, Type: r.type, CreatedAt: r.created_at, Resolved: r.resolved !== 0,
  AdminResponse: r.admin_response,
});

/** NormalizeType (:54-65): a known type without regard to case, else "other". */
export const normalizeType = (type: string | null | undefined) => KNOWN_TYPES.find((k) => k === (type ?? '').toLowerCase()) ?? 'other';

/** NormalizeScope (JC 1.11): a season only on a series, an episode only within a season; what does not fit is dropped. */
export function normalizeScope(mediaType: string, season: number | undefined, episode: number | undefined): { Season: number | null; Episode: number | null } {
  if (mediaType !== 'tv' || season === undefined || season < 0) return { Season: null, Episode: null };
  return { Season: season, Episode: episode !== undefined && episode >= 0 ? episode : null };
}

/** NormalizeItemId (JC 1.11): it ends up in a link, so only a well-formed Jellyfin id is kept (32 hex, lower case). */
export function normalizeItemId(itemId: string | null | undefined): string {
  const hex = (itemId ?? '').trim().replace(/^\{|\}$/g, '').replace(/-/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(hex) && !/^0+$/.test(hex) ? hex : '';
}

/** MediaReport.TitleOf (JC 1.11): "Dark · S2E5", "Dark · S2", the title, or '' for a general report. SxEy untranslated. */
export function titleOf(r: Pick<Report, 'Title' | 'Season' | 'Episode'>): string {
  if (!r.Title.trim() || r.Season === null || r.Season === undefined) return r.Title;
  return `${r.Title} · S${r.Season}${r.Episode !== null && r.Episode !== undefined ? `E${r.Episode}` : ''}`;
}

/** ReportDigest.LogSubjectOf (:22-26). */
export const logSubjectOf = (r: Report) => (r.Title.trim() ? titleOf(r) : '(general)');

/** ReportDigest.SubjectOf (:35-40). */
export const subjectOf = (r: Report, t: Translate) => (r.Title.trim() ? titleOf(r) : t('report_general'));

/** ReportDigest.NewReportBody (:48-57). */
export function newReportBody(r: Report, t: Translate): string {
  return t('notif_report_new_body').replaceAll('{user}', r.UserName).replaceAll('{type}', t(`report_type_${r.Type}`))
    .replaceAll('{subject}', subjectOf(r, t)).replaceAll('{message}', r.Message);
}

export interface ReportReminder {
  openCount: number;
  oldest: Report;
  oldestAgeDays: number;
}

/** ReportDigest.PlanReminder (:73-97). */
export function planReminder(reports: Report[], now: Date, reminderDays: number, lastReminder: string | null): ReportReminder | null {
  if (reports.length === 0 || reminderDays <= 0) return null;
  const windowMs = reminderDays * 86_400_000;
  const waiting = reports
    .map((r, i) => ({ r, i, at: Date.parse(r.CreatedAt) }))
    .filter((x) => !x.r.Resolved && now.getTime() - x.at >= windowMs)
    .sort((a, b) => a.at - b.at || a.i - b.i);
  if (waiting.length === 0) return null;
  if (lastReminder && now.getTime() - Date.parse(lastReminder) < windowMs) return null;
  const oldest = waiting[0]!;
  return { openCount: waiting.length, oldest: oldest.r, oldestAgeDays: Math.floor((now.getTime() - oldest.at) / 86_400_000) };
}

/** ReportDigest.ReminderBody (:105-113). */
export function reminderBody(reminder: ReportReminder, t: Translate): string {
  return t('notif_report_reminder_body').replaceAll('{n}', String(reminder.openCount)).replaceAll('{subject}', subjectOf(reminder.oldest, t))
    .replaceAll('{days}', String(reminder.oldestAgeDays));
}

export class ReportStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  /** GetAllAsync (:67-79): newest first. */
  all(): Report[] {
    return (this.db.prepare('SELECT * FROM reports ORDER BY created_at DESC, rowid ASC').all() as Row[]).map(toReport);
  }

  byId(id: string): Report | null {
    const r = this.db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as Row | undefined;
    return r ? toReport(r) : null;
  }

  /** AddAsync (:32-64). */
  add(report: Omit<Report, 'Id' | 'CreatedAt' | 'Resolved' | 'AdminResponse'>): Report {
    return this.db.transaction(() => {
      const row: Row = {
        id: randomUUID().replace(/-/g, ''), media_type: report.MediaType, tmdb_id: report.TmdbId, title: report.Title, season: report.Season,
        episode: report.Episode, item_id: report.ItemId, user_id: report.UserId, user_name: report.UserName, message: report.Message,
        type: report.Type, created_at: this.now().toISOString(), resolved: 0, admin_response: '',
      };
      this.db.prepare(`INSERT INTO reports (id, media_type, tmdb_id, title, season, episode, item_id, user_id, user_name, message, type,
        created_at, resolved, admin_response)
        VALUES (@id, @media_type, @tmdb_id, @title, @season, @episode, @item_id, @user_id, @user_name, @message, @type, @created_at, @resolved,
        @admin_response)`).run(row);
      // Over the cap: open ones first, then by date, newest first (:46-55).
      this.db.prepare(`DELETE FROM reports WHERE id NOT IN (
        SELECT id FROM reports ORDER BY resolved ASC, created_at DESC, rowid ASC LIMIT ${MAX_REPORTS})`).run();
      return toReport(row);
    })();
  }

  /** SetResolvedAsync (:82-107): the response replaced only by a non-blank one, trimmed. */
  resolve(id: string, response: string | null | undefined): Report | null {
    const existing = this.byId(id);
    if (!existing) return null;
    const answer = response && response.trim() ? response.trim() : existing.AdminResponse;
    this.db.prepare('UPDATE reports SET resolved = 1, admin_response = ? WHERE id = ?').run(answer, id);
    return this.byId(id);
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM reports WHERE id = ?').run(id).changes > 0;
  }
}

/** A report as a member files it, before it is kept. */
export type ReportDraft = Omit<Report, 'Id' | 'CreatedAt' | 'Resolved' | 'AdminResponse'>;

/** A brick taking a new report elsewhere (bricks.ts, Provided.takeReport): true, taken, not kept here. */
export type TakeReport = (caller: Caller, report: ReportDraft, userAgent: string) => Promise<boolean>;

export function reportRoutes(r: Router, deps: {
  store: ReportStore; activity: ActivityLog; notifications: NotificationService; log: FastifyBaseLogger; isChild?: (userId: string) => boolean;
  /** A brick taking a new report elsewhere (hooks.ts); absent, or not taken: it stays here. */
  take?: TakeReport;
}) {
  const member = { access: 'member' as const, filters: true };
  const admin = { access: 'admin' as const, filters: true };

  /** POST Reports (:77-130); Season, Episode and ItemId since JellyCrowd 1.11. */
  r.post('/Reports', member, async (req, reply, caller) => {
    if (deps.isChild?.(caller.id)) return message(reply, 403, 'Reports are filed by the parents of a child account.');
    const b = body(req);
    const text = stringField(b, 'Message');
    if (b === null || text === undefined || !text.trim()) return message(reply, 400, 'A message is required.');
    const mediaType = stringField(b, 'MediaType') ?? '';
    const general = !mediaType.trim();
    if (!general && mediaType !== 'movie' && mediaType !== 'tv') return message(reply, 400, "The 'mediaType' must be 'movie', 'tv', or empty for a general report.");
    const scope = general ? { Season: null, Episode: null } : normalizeScope(mediaType, intField(b, 'Season'), intField(b, 'Episode'));
    const draft: ReportDraft = {
      MediaType: general ? '' : mediaType, TmdbId: general ? 0 : intField(b, 'TmdbId') ?? 0, Title: general ? '' : stringField(b, 'Title') ?? '',
      ...scope, ItemId: general ? '' : normalizeItemId(stringField(b, 'ItemId')),
      UserId: caller.id, UserName: caller.name, Message: text.trim().slice(0, MAX_MESSAGE),
      Type: normalizeType(field(b, 'Type') === undefined ? 'other' : stringField(b, 'Type')),
    };
    if (await deps.take?.(caller, draft, String(req.headers['user-agent'] ?? ''))) {
      return ok(reply, { ...draft, Id: randomUUID().replace(/-/g, ''), CreatedAt: new Date().toISOString(), Resolved: false, AdminResponse: '' });
    }
    const created = deps.store.add(draft);
    deps.activity.log('info', 'report', `New report (${created.Type}): ${logSubjectOf(created)} - ${created.UserName}`, created.UserName);
    // Fire and forget, as JellyCrowd does (:124-127).
    void deps.notifications.admins((t) => ({ subject: t('notif_report_new_subject'), body: newReportBody(created, t) }))
      .catch((err: unknown) => deps.log.warn({ err: (err as Error).message }, 'report notification failed'));
    return ok(reply, created);
  });

  /** GET Reports (:138-144), administrators: newest first. */
  r.get('/Reports', admin, (_req, reply) => ok(reply, deps.store.all()));

  /** POST Reports/{id}/Resolve (:155-179): the member is told in the bell, and by e-mail or ntfy when theirs are on. */
  r.post('/Reports/:id/Resolve', admin, (req, reply) => {
    const id = routeGuid((req.params as { id: string }).id);
    const updated = id === null ? null : deps.store.resolve(id, stringField(body(req), 'Response'));
    if (!updated) return notFound(reply);
    deps.activity.log('info', 'report', `Report resolved: ${logSubjectOf(updated)}`, updated.UserName);
    // A general report has no title: JellyCrowd said `"" has been resolved` (2-membres §11.6);
    // ViewLok names it as the new-report message does (a text, no rule).
    // Also on the member's own channels (e-mail, ntfy) when their notifications are on: decided 02/10/2026,
    // JellyCrowd kept it to the bell (point 11 of docs/sortie-jellycrowd/README.md).
    void deps.notifications.personal(updated.UserId, 'None', (t) => ({
      title: subjectOf(updated, t),
      subject: t('notif_report_resolved_subject'),
      body: (updated.AdminResponse.trim()
        ? t('notif_report_resolved_body_note').replaceAll('{note}', updated.AdminResponse)
        : t('notif_report_resolved_body')).replaceAll('{title}', subjectOf(updated, t)),
    }), null, 'always').catch((err: unknown) => deps.log.warn({ err: (err as Error).message }, 'report resolution notification failed'));
    return ok(reply, updated);
  });

  /** POST Reports/{id}/Delete (:189-196). */
  r.post('/Reports/:id/Delete', admin, (req, reply) => {
    const id = routeGuid((req.params as { id: string }).id);
    return id !== null && deps.store.delete(id) ? noContent(reply) : notFound(reply);
  });
}

/**
 * ReportReminderTask.ExecuteAsync (:59-82): the recap, then LastReportReminderUtc stamped (after
 * the sending, so that a failure does not consume the window).
 */
export async function remindReports(deps: { store: ReportStore; settings: SettingsStore; notifications: NotificationService; log: FastifyBaseLogger; now: () => Date }): Promise<boolean> {
  const s = deps.settings.all();
  const reminder = planReminder(deps.store.all(), deps.now(), s.ReportReminderDays as number, s.LastReportReminderUtc as string | null);
  if (!reminder) return false;
  await deps.notifications.admins((t) => ({ subject: t('notif_report_reminder_subject'), body: reminderBody(reminder, t) }));
  deps.settings.update({ LastReportReminderUtc: deps.now().toISOString() }, { internal: true });
  deps.log.info({ count: reminder.openCount }, 'reports: reminded the administrators');
  return true;
}
