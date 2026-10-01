// Sending notifications, as JellyCrowd's NotificationService does (JC/Services/NotificationService.cs,
// line references below), through every channel: the bell, the member's own e-mail and ntfy,
// Discord, the administrators' mailbox (SMTP), Telegram, ntfy, Gotify, Pushover, Slack and a
// generic webhook. Each channel is best-effort: a failure is logged and never stops the others,
// except in the tests the administrators and members run, which report it.
//
// The service takes events; step 2 sends the reports' and polls' own, step 3 plugs the
// requests' in (requestEvent, availableBatch, personal):
//   - requestEvent(request, event): a request created, approved, denied, available or failed;
//   - availableBatch(requests): several episodes of one request group arrived together;
//   - personal(userId, kind, build): a message to one member (bell, then e-mail and ntfy when they
//     opted in for the kind);
//   - admins(build): a message to the administrators (reports, reminders);
//   - bell(…): the bell only (polls).
//
// Texts are built per language (strings.ts): each member's own for what reaches them, the
// imposed one or French for the shared channels. Unlike JellyCrowd, the TMDB summary that
// enriches an e-mail or a Discord message is in that language too (JellyCrowd always fetched it in
// English, :32, 551): a text, no rule.

import type { FastifyBaseLogger } from 'fastify';
import { parseDetails } from '../catalog/parse.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { MemberPrefs, PrefsStore } from '../members/prefs.js';
import type { Settings, SettingsStore } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { Bell } from './bell.js';
import { DeliveryError, ntfy, OUTBOUND_TIMEOUT_MS, personalNtfyUrl, send, TEXT_NOTIFIERS, type TextNotifier } from './channels.js';
import { noticeEmail, requestEmail, sendEmail, subjectPrefix, type Email, type SmtpSettings } from './email.js';
import {
  buildAvailableBatch, buildRequestMessage, defaultColorFor, discordRequestPayload, discordSimplePayload, kindFor, parseColor,
  REPORT_COLOR, TEST_COLOR, type PersonalKind, type RequestEvent, type RequestLike,
} from './messages.js';
import { notificationLanguage, stringsFor, tmdbLanguage, type Translate } from './strings.js';

/** The bell key of administrators' notices (:36). */
export const ADMIN_NOTICE_EVENT = 'Report';

export type MessageBuilder = (t: Translate) => { subject: string; body: string };

export interface NotificationDeps {
  settings: SettingsStore;
  bell: Bell;
  prefs: PrefsStore;
  directory: UserDirectory;
  activity: ActivityLog;
  tmdb: CachingTmdbClient;
  log: FastifyBaseLogger;
  now?: () => Date;
  /** The SMTP sender; replaced in tests by a fake server's. */
  sendEmail?: (smtp: SmtpSettings, to: string, subject: string, email: Email) => Promise<void>;
  /** The text channels (default: JellyCrowd's six). */
  textNotifiers?: readonly TextNotifier[];
  /**
   * The e-mail of a member's provider account (links.ts), where their notifications go when they gave none of their own
   * (the administrator's choice, 16/10/2026); null: none, or not known.
   */
  accountEmail?: (userId: string) => string | null;
  /** ViewLok's address (SITE_URL), where the e-mails' buttons and banner point; empty: they have none. */
  siteUrl?: string;
}

const str = (s: Settings, key: string) => (typeof s[key] === 'string' ? (s[key] as string) : '');
const blank = (v: string | null | undefined) => !v || !v.trim();

/** A delivery failure's message, with its causes (UserNotificationsController.cs:179-185). */
export function failureDetail(err: unknown): string {
  let detail = (err as Error)?.message ?? String(err);
  for (let inner = (err as { cause?: unknown })?.cause; inner; inner = (inner as { cause?: unknown }).cause) {
    if (inner instanceof Error) detail += ` → ${inner.message}`;
    else break;
  }
  return detail;
}

export class NotificationService {
  private readonly now: () => Date;
  private readonly smtpSend: NonNullable<NotificationDeps['sendEmail']>;
  private readonly notifiers: readonly TextNotifier[];
  private readonly site: string;

  constructor(private readonly deps: NotificationDeps) {
    this.site = (deps.siteUrl ?? '').replace(/\/+$/, '');
    this.now = deps.now ?? (() => new Date());
    this.smtpSend = deps.sendEmail ?? sendEmail;
    this.notifiers = deps.textNotifiers ?? TEXT_NOTIFIERS;
  }

  // ---- languages

  /** The language of what reaches a member (null: the shared channels). */
  languageOf(userId: string | null): string {
    const setting = str(this.deps.settings.all(), 'Language');
    return notificationLanguage(setting, userId === null ? null : this.deps.prefs.get(userId).language);
  }

  translate(userId: string | null): { t: Translate; lang: string } {
    const lang = this.languageOf(userId);
    return { t: stringsFor(lang), lang };
  }

  // ---- events

  /** NotifyRequestEventAsync (:82-94). */
  async requestEvent(request: RequestLike, event: RequestEvent): Promise<void> {
    await this.fanOut(request, event, (t) => buildRequestMessage(request, event, t));
  }

  /** NotifyAvailableBatchAsync (:97-122): one message for two episodes or more, else one each. */
  async availableBatch(requests: RequestLike[]): Promise<void> {
    const episodes = requests.flatMap((r) => (r.episode !== null ? [r.episode] : []));
    if (episodes.length < 2) {
      for (const r of requests) await this.requestEvent(r, 'Available');
      return;
    }
    await this.fanOut(requests[0]!, 'Available', (t) => buildAvailableBatch(requests[0]!, episodes, t));
  }

  // FanOutAsync (:126-187): log, the requester (bell and own channels), Discord, admins' mailbox, text channels.
  private async fanOut(request: RequestLike, event: RequestEvent, build: MessageBuilder): Promise<void> {
    const s = this.deps.settings.all();
    const shared = this.translate(null);
    const { subject, body } = build(shared.t);
    const username = await this.deps.directory.name(request.userId);
    this.safe('activity', () => this.deps.activity.log('info', 'request', `${subject} - ${username}`, username));

    await this.notifyRequester(request, event, build, username);

    if (this.discordEnabledFor(s, event)) {
      const details = await this.details(request, shared.lang);
      const payload = discordRequestPayload(request, event, subject, body, details?.Overview ?? null, details?.PosterPath ?? request.posterPath,
        username, this.now(), this.discordOptions(s, event), shared.t);
      await this.discord(s, payload);
    }

    if (this.emailEnabledFor(s, event)) {
      const details = await this.details(request, shared.lang);
      const email = requestEmail(request, event, subject, body, details?.Overview ?? null, details?.PosterPath ?? request.posterPath, username, true, shared.t, shared.lang, this.site);
      await this.adminMailbox(s, subjectPrefix() + subject, email);
    }

    // The requester's name as on Discord (decided 03/10; JellyCrowd always added it here).
    const textBody = s.DiscordShowRequestedBy === true ? `${body}\n${shared.t('notif_field_requested_by')}: ${username}` : body;
    await this.textChannels(s, subject, textBody, 'notification');
  }

  // NotifyUserAsync (:373-414): approvals, refusals, failures and arrivals reach the requester.
  private async notifyRequester(request: RequestLike, event: RequestEvent, build: MessageBuilder, username: string): Promise<void> {
    if (!['Approved', 'Denied', 'Available', 'Failed'].includes(event)) return;
    const own = this.translate(request.userId);
    const { subject, body } = build(own.t);
    this.safe('bell', () => this.deps.bell.add({ userId: request.userId, event, title: request.title, message: body, posterPath: request.posterPath }));
    const kind = kindFor(event, request);
    const details = await this.details(request, own.lang);
    const email = requestEmail(request, event, subject, body, details?.Overview ?? null, details?.PosterPath ?? request.posterPath, username, false, own.t, own.lang, this.site);
    await this.deliverPersonal(request.userId, kind, subject, body, email);
  }

  /**
   * NotifyPersonalAsync (:417-442): the bell (Event = the kind), then the member's own channels
   * when they opted in for the kind (never for 'None'). `channels: 'always'`: on their channels
   * whenever their notifications are on, whatever the kind (a notice no category covers). ViewLok's own: the builder
   * gets the member's language too (a date written out), and `refId` is what the bell opens (a title: "tv:1399").
   */
  async personal(userId: string, kind: PersonalKind, build: (t: Translate, lang: string) => { title: string; subject: string; body: string },
    posterPath: string | null = null, channels: 'kind' | 'always' = 'kind', refId: string | null = null): Promise<void> {
    const own = this.translate(userId);
    const { title, subject, body } = build(own.t, own.lang);
    this.safe('bell', () => this.deps.bell.add({ userId, event: kind, title, message: body, posterPath, refId }));
    await this.deliverPersonal(userId, kind, subject, body, noticeEmail(subject, body, title, posterPath, own.t, own.lang, this.site), channels === 'always');
  }

  /** The bell only (a poll for its audience, PollsController.NotifyAudienceAsync :376-398). */
  bell(userId: string, event: string, build: (t: Translate) => { title: string; message: string }, refId: string | null = null): void {
    const { title, message } = build(this.translate(userId).t);
    this.safe('bell', () => this.deps.bell.add({ userId, event, title, message, refId }));
  }

  /** The bell only, unless the member's bell still holds one of that event about the same thing (ViewLok's own). */
  bellOnce(userId: string, event: string, build: (t: Translate) => { title: string; message: string }, refId: string): void {
    let held = false;
    this.safe('bell', () => { held = this.deps.bell.mine(userId).some((n) => n.Event === event && n.RefId === refId); });
    if (!held) this.bell(userId, event, build, refId);
  }

  /**
   * NotifyAdminsAsync (:190-254): each administrator's bell (ReportNotifyBell), Discord
   * (DiscordNotifyReports), the mailbox (EmailNotifyReports), the text channels
   * (ReportNotifyOtherChannels). `event`: the bell's key, which says where the notice leads.
   */
  async admins(build: MessageBuilder, event = ADMIN_NOTICE_EVENT): Promise<void> {
    const s = this.deps.settings.all();
    if (s.ReportNotifyBell === true) {
      for (const adminId of await this.deps.directory.administrators()) {
        const { subject, body } = build(this.translate(adminId).t);
        this.safe('bell', () => this.deps.bell.add({ userId: adminId, event, title: subject, message: body }));
      }
    }
    const shared = this.translate(null);
    const { subject, body } = build(shared.t);
    if (s.DiscordNotifyReports === true) await this.discord(s, discordSimplePayload(subject, body, REPORT_COLOR, this.now()));
    if (s.EmailNotifyReports === true) await this.adminMailbox(s, subjectPrefix() + subject, noticeEmail(subject, body, null, null, shared.t, shared.lang, this.site, true));
    if (s.ReportNotifyOtherChannels !== true) return;
    await this.textChannels(s, subject, body, 'report notification');
  }

  // ---- tests

  /** SendTestAsync (:282-320): one channel, with the saved settings; throws what went wrong. */
  async sendTest(channel: string): Promise<void> {
    const s = this.deps.settings.all();
    const shared = this.translate(null);
    const subject = shared.t('notif_test_subject');
    const body = shared.t('notif_test_body');
    if (channel.toLowerCase() === 'discord') {
      if (blank(str(s, 'DiscordWebhookUrl'))) throw new DeliveryError('The Discord webhook URL is not configured.');
      await this.discordCore(s, discordSimplePayload(subject, body, TEST_COLOR, this.now()));
    } else if (channel.toLowerCase() === 'email') {
      if (blank(str(s, 'SmtpHost')) || blank(str(s, 'SmtpFromAddress')) || blank(str(s, 'NotificationEmailTo'))) {
        throw new DeliveryError('SMTP is not fully configured (host, from address and recipient are required).');
      }
      await this.smtpSend(this.smtp(s), str(s, 'NotificationEmailTo'), subjectPrefix() + subject, noticeEmail(subject, body, null, null, shared.t, shared.lang, this.site, true));
    } else {
      const notifier = this.notifiers.find((n) => n.channel.toLowerCase() === channel.toLowerCase());
      if (!notifier) throw new DeliveryError("Unknown notification channel. (Parameter 'channel')");
      if (!notifier.isConfigured(s)) throw new DeliveryError(`The ${notifier.channel} channel is not configured.`);
      await notifier.send(s, subject, body);
    }
  }

  /** SendPersonalTestAsync (:323-369): the member's own channels; throws what went wrong. */
  async sendPersonalTest(userId: string): Promise<void> {
    const s = this.deps.settings.all();
    const prefs = this.deps.prefs.get(userId);
    if (!prefs.enabled) throw new DeliveryError('Personal notifications are turned off.');
    const own = this.translate(userId);
    const subject = own.t('notif_test_subject');
    const body = own.t('notif_test_personal');
    const url = personalNtfyUrl(prefs.enabled, prefs.ntfyTopic, s);
    const to = this.emailOf(prefs);
    if (blank(to) && url === null) throw new DeliveryError('Set an e-mail address or an ntfy topic first.');
    if (!blank(to)) {
      if (!this.shouldEmail(prefs.enabled, to, s)) throw new DeliveryError('The server has no e-mail (SMTP) configured, so e-mail cannot be delivered.');
      await this.smtpSend(this.smtp(s), to!, subjectPrefix() + subject, noticeEmail(subject, body, null, null, own.t, own.lang, this.site));
    }
    if (url !== null) await ntfy(url, subject, body, str(s, 'NtfyToken'));
  }

  // ---- channels

  // DeliverPersonalAsync (:446-498): the member's e-mail and ntfy, when enabled for the kind.
  private async deliverPersonal(userId: string, kind: PersonalKind, subject: string, body: string, email: Email, always = false): Promise<void> {
    const s = this.deps.settings.all();
    const p = this.deps.prefs.get(userId);
    if (!p.enabled || (!always && !isKindEnabled(p, kind))) return;
    const to = this.emailOf(p);
    if (this.shouldEmail(p.enabled, to, s)) {
      try {
        await this.smtpSend(this.smtp(s), to!, subjectPrefix() + subject, email);
      } catch (err) {
        this.deps.log.warn({ err: failureDetail(err) }, 'personal e-mail notification failed');
      }
    }
    const url = personalNtfyUrl(p.enabled, p.ntfyTopic, s);
    if (url !== null) {
      try {
        await ntfy(url, subject, body, str(s, 'NtfyToken'));
      } catch (err) {
        this.deps.log.warn({ err: failureDetail(err) }, 'personal ntfy notification failed');
      }
    }
  }

  /** Where a member's e-mails go: the address they gave, else their provider account's (ViewLok's own rules); none when they turned e-mail off. */
  private emailOf(p: MemberPrefs): string | null {
    if (!p.byEmail) return null;
    return blank(p.email) ? (this.deps.accountEmail?.(p.userId) ?? null) : p.email;
  }

  // PersonalDelivery.ShouldEmail (JC/Services/PersonalDelivery.cs:60-68).
  private shouldEmail(enabled: boolean, email: string | null, s: Settings): boolean {
    return enabled && !blank(email) && !blank(str(s, 'SmtpHost')) && !blank(str(s, 'SmtpFromAddress'));
  }

  private smtp(s: Settings): SmtpSettings {
    return {
      host: str(s, 'SmtpHost'), port: s.SmtpPort as number, useSsl: s.SmtpUseSsl === true, username: str(s, 'SmtpUsername'),
      password: str(s, 'SmtpPassword'), from: str(s, 'SmtpFromAddress'), allowInvalidCertificate: s.SmtpAllowInvalidCertificate === true,
    };
  }

  // SendEmailAsync (:596-615): host, sender and recipient required; best-effort.
  private async adminMailbox(s: Settings, subject: string, email: Email): Promise<void> {
    if (blank(str(s, 'SmtpHost')) || blank(str(s, 'SmtpFromAddress')) || blank(str(s, 'NotificationEmailTo'))) return;
    try {
      await this.smtpSend(this.smtp(s), str(s, 'NotificationEmailTo'), subject, email);
    } catch (err) {
      this.deps.log.warn({ err: failureDetail(err) }, 'e-mail notification failed');
    }
  }

  // SendDiscordAsync (:577-594): only with a webhook; best-effort.
  private async discord(s: Settings, payload: unknown): Promise<void> {
    if (blank(str(s, 'DiscordWebhookUrl'))) return;
    try {
      await this.discordCore(s, payload);
    } catch (err) {
      this.deps.log.warn({ err: failureDetail(err) }, 'Discord notification failed');
    }
  }

  // SendDiscordCoreAsync (:617-625).
  private discordCore(s: Settings, payload: unknown): Promise<void> {
    return send(str(s, 'DiscordWebhookUrl'), { headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload) }, OUTBOUND_TIMEOUT_MS);
  }

  private async textChannels(s: Settings, subject: string, body: string, what: string): Promise<void> {
    for (const notifier of this.notifiers) {
      if (!notifier.isConfigured(s)) continue;
      try {
        await notifier.send(s, subject, body);
      } catch (err) {
        this.deps.log.warn({ err: failureDetail(err), channel: notifier.channel }, `${what} failed`);
      }
    }
  }

  // DiscordEnabledFor (:500-508): Failed follows Denied.
  private discordEnabledFor(s: Settings, event: RequestEvent): boolean {
    const key = { Created: 'DiscordNotifyCreated', Approved: 'DiscordNotifyApproved', Denied: 'DiscordNotifyDenied', Available: 'DiscordNotifyAvailable', Failed: 'DiscordNotifyDenied' }[event];
    return s[key] === true;
  }

  // EmailEnabledFor (:512-520).
  private emailEnabledFor(s: Settings, event: RequestEvent): boolean {
    const key = { Created: 'EmailNotifyCreated', Approved: 'EmailNotifyApproved', Denied: 'EmailNotifyDenied', Available: 'EmailNotifyAvailable', Failed: 'EmailNotifyDenied' }[event];
    return s[key] === true;
  }

  // BuildDiscordOptions (:522-545).
  private discordOptions(s: Settings, event: RequestEvent) {
    const key = { Created: 'DiscordColorCreated', Approved: 'DiscordColorApproved', Denied: 'DiscordColorDenied', Available: 'DiscordColorAvailable', Failed: 'DiscordColorDenied' }[event];
    return {
      color: parseColor(str(s, key), defaultColorFor(event)),
      showPoster: s.DiscordShowPoster === true, showSynopsis: s.DiscordShowSynopsis === true, showRequestedBy: s.DiscordShowRequestedBy === true,
      showStatus: s.DiscordShowStatus === true, showSeason: s.DiscordShowSeason === true, showLink: s.DiscordShowLink === true,
      mention: blank(str(s, 'DiscordMention')) ? null : str(s, 'DiscordMention'),
    };
  }

  // TryGetDetailsAsync (:547-560): best-effort enrichment.
  private async details(request: RequestLike, lang: string) {
    try {
      return parseDetails(await this.deps.tmdb.details(request.mediaType, request.tmdbId, tmdbLanguage(lang)), request.mediaType);
    } catch {
      return null;
    }
  }

  private safe(what: string, work: () => unknown): void {
    try {
      work();
    } catch (err) {
      this.deps.log.debug({ err: (err as Error).message }, `could not store the ${what} entry`);
    }
  }
}

/** PersonalDelivery.IsKindEnabled (:41-52): 'None' never leaves the bell. */
export function isKindEnabled(p: { notifyAvailableUnreleased: boolean; notifyAvailableReleased: boolean; notifyDecisions: boolean; notifyQuotaExpiry: boolean;
  notifyLikedReleases?: boolean; }, kind: PersonalKind): boolean {
  switch (kind) {
    case 'LikedRelease': return p.notifyLikedReleases === true;
    case 'AvailableUnreleased': return p.notifyAvailableUnreleased;
    case 'AvailableReleased': return p.notifyAvailableReleased;
    case 'Decision': return p.notifyDecisions;
    case 'QuotaExpiry': return p.notifyQuotaExpiry;
    default: return false;
  }
}
