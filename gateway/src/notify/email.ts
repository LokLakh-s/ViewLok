// The e-mails: the card (HTML and text alternatives) and SMTP (nodemailer; JellyCrowd's MailKit in
// NotificationService.SendEmailCoreAsync, :627-655).
//
// The card is the brand's (brand/; the administrator's choice, 17/11/2026), no longer JellyCrowd's
// (JC/Services/EmailTemplate.cs): its night, its banner on top (an image the gateway serves, GET /Mail/banner.jpg, so
// that no mail client recolours the brand), Outfit, its colour and the gold; the status in a pill (the brand's colour:
// approved, available; gold: refused, failed), the synopsis on a gold edge, a button that opens the title in the app,
// and why the mail came, with a link to the member's settings. The sender is always named after the app (the
// administrator, 17/11/2026: a notification's sender bears the name of the app that sends it), at the configured
// address.

import nodemailer from 'nodemailer';
import { readFileSync } from 'node:fs';
import { brand } from '../brand/index.js';
import { mailBannerPath, siteName } from '../brand/site.js';
import type { Pill } from '../brand/types.js';
import type { RequestEvent, RequestLike } from './messages.js';
import { statusText } from './messages.js';
import type { Translate } from './strings.js';

/** The site's name opens the administrators' subjects ("[ViewLok] …"). */
export const subjectPrefix = (): string => `[${siteName()}] `;

const POSTER_BASE = 'https://image.tmdb.org/t/p/w300'; // :24
/** Outfit, the family's lettering, where the device has it; never fetched (no Google in the loop, fonts included). */
const FONT = "Outfit,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const { page: PAGE, card: CARD, border: BORDER, ink: INK, text: TEXT, muted: MUTED, panel: PANEL, gold: GOLD, accent: ACCENT, onAccent: ON_ACCENT } = brand.mail;

/** The status pill's tones: the brand's colour, its gold, or the cream of its text. */
type Tone = 'good' | 'warn' | 'plain';
const PILL: Record<Tone, Pill> = {
  good: brand.mail.good,
  warn: brand.mail.warn,
  plain: { bg: PANEL, text: TEXT, border: BORDER },
};

/** The brand's banner, a 1200 px JPEG served by the gateway. */
export const BANNER_PATH = '/Mail/banner.jpg';
export const banner = (): Buffer => readFileSync(new URL('../../assets/mail/banner.jpg', import.meta.url));

export interface Email {
  html: string;
  text: string;
}

interface Card {
  heading: string;
  lead: string;
  status: string | null;
  tone: Tone;
  title: string | null;
  subtitle: string | null;
  posterUrl: string | null;
  overview: string | null;
  pairs: [string, string][];
  /** Null: the app's address is not set. */
  linkUrl: string | null;
  /** The administrators' mailbox (its own reason, no settings link), else a member's. */
  forAdmins: boolean;
}

/**
 * WebUtility.HtmlEncode: < > & " ' as entities, and the characters from U+00A0 to U+00FF and
 * those beyond the BMP as numeric references (what .NET does).
 */
export function htmlEncode(value: string | null | undefined): string {
  let out = '';
  for (const ch of value ?? '') {
    const code = ch.codePointAt(0)!;
    if (ch === '<') out += '&lt;';
    else if (ch === '>') out += '&gt;';
    else if (ch === '&') out += '&amp;';
    else if (ch === '"') out += '&quot;';
    else if (ch === "'") out += '&#39;';
    else if ((code >= 0xa0 && code <= 0xff) || code > 0xffff) out += `&#${code};`;
    else out += ch;
  }
  return out;
}

/** PosterUrl (:166-182): only a path shaped like TMDB's ("/aBc-1.jpg"), else none. */
export function posterUrl(path: string | null | undefined): string | null {
  if (!path || !path.trim() || path.length < 2 || path.length > 128 || path[0] !== '/') return null;
  return /^[A-Za-z0-9._-]+$/.test(path.slice(1)) ? POSTER_BASE + path : null;
}

/** Where a request's title is in ViewLok (`site`: its address): its item once in the library, else its catalogue page. */
export function titleUrl(site: string, request: Pick<RequestLike, 'mediaType' | 'tmdbId' | 'jellyfinItemId'>): string {
  return request.jellyfinItemId
    ? `${site}/item/${encodeURIComponent(request.jellyfinItemId)}`
    : `${site}/discover/${encodeURIComponent(request.mediaType)}/${encodeURIComponent(String(request.tmdbId))}`;
}

const TONES: Record<RequestEvent, Tone> = { Created: 'plain', Approved: 'good', Available: 'good', Denied: 'warn', Failed: 'warn' };

/**
 * BuildRequest (:56-99): the card of a request event. `forAdmins`: the administrators' mailbox, which also names the
 * requester; `site`: ViewLok's address (its button, banner and links; empty: none of them).
 */
export function requestEmail(request: RequestLike, event: RequestEvent, subject: string, body: string, overview: string | null,
  poster: string | null, username: string, forAdmins: boolean, t: Translate, lang: string, site: string): Email {
  const isShow = request.mediaType === 'tv';
  const pairs: [string, string][] = [];
  if (forAdmins && username.trim()) pairs.push([t('notif_field_requested_by'), username]);
  const kind = t(isShow ? 'notif_kind_show_label' : 'notif_kind_movie_label');
  return render({
    heading: subject, lead: body, status: statusText(event, t), tone: TONES[event], title: request.title,
    subtitle: request.season !== null ? `${kind} · ${t('notif_field_season')} ${request.season}` : kind,
    posterUrl: posterUrl(poster), overview, pairs, linkUrl: site ? titleUrl(site, request) : null, forAdmins,
  }, t, lang, site);
}

/** BuildNotice (:111-125): a plain notice, an optional title and poster; its button opens ViewLok. */
export function noticeEmail(subject: string, body: string, title: string | null, poster: string | null, t: Translate, lang: string,
  site: string, forAdmins = false): Email {
  return render({
    heading: subject, lead: body, status: null, tone: 'plain', title, subtitle: null, posterUrl: posterUrl(poster), overview: null,
    pairs: [], linkUrl: site ? `${site}/` : null, forAdmins,
  }, t, lang, site);
}

function render(card: Card, t: Translate, lang: string, site: string): Email {
  return { html: renderHtml(card, t, lang, site), text: renderText(card, t, site) };
}

/** A table that only lays out (mail clients follow tables, not boxes). */
const layout = (inner: string, width = '100%') =>
  `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0">${inner}</table>`;

function renderHtml(c: Card, t: Translate, lang: string, site: string): string {
  const e = htmlEncode;
  const pill = PILL[c.tone];
  let s = `<!DOCTYPE html>\n<html lang="${e(lang)}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n`
    + '<meta name="color-scheme" content="dark">\n<meta name="supported-color-schemes" content="dark">\n'
    + `<title>${e(c.heading)}</title>\n</head>\n`
    + `<body style="margin:0;padding:0;background-color:${PAGE};">\n`;
  // The preview line of the inbox.
  s += `<div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;font-size:1px;line-height:1px;color:${PAGE};">${e(c.lead)}</div>\n`;
  s += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${PAGE};">\n<tr>\n<td align="center" style="padding:24px 12px;">\n`
    + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${CARD};`
    + `border:1px solid ${BORDER};border-radius:18px;border-collapse:separate;overflow:hidden;">\n`;

  // The banner, an image.
  if (site) s += `<tr><td style="padding:0;line-height:0;font-size:0;"><a href="${e(site)}/" style="text-decoration:none;">`
    + `<img src="${e(site)}/lokview-api${e(mailBannerPath() ?? BANNER_PATH)}" width="600" alt="${e(siteName())}" style="display:block;width:100%;height:auto;border:0;border-radius:18px 18px 0 0;"></a></td></tr>\n`;

  if (c.status) {
    s += `<tr><td style="padding:24px 26px 0;"><span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${pill.bg};`
      + `border:1px solid ${pill.border};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${pill.text};">`
      + `${e(c.status)}</span></td></tr>\n`;
  }

  // The title, its poster beside it.
  if (c.title) {
    s += `<tr><td style="padding:${c.status ? 18 : 24}px 26px 0;">\n` + layout('<tr>\n'
      + (c.posterUrl !== null
        ? `<td valign="top" width="92" style="width:92px;padding-right:16px;"><img src="${e(c.posterUrl)}" width="92" height="138" alt="" style="display:block;width:92px;height:138px;border-radius:10px;border:0;"></td>\n`
        : '')
      + `<td valign="top" style="font-family:${FONT};"><div style="font-size:22px;line-height:28px;font-weight:700;color:${INK};">${e(c.title)}</div>`
      + (c.subtitle ? `<div style="padding-top:6px;font-size:13px;line-height:18px;color:${MUTED};">${e(c.subtitle)}</div>` : '')
      + '</td>\n</tr>') + '\n</td></tr>\n';
  }

  s += `<tr><td style="padding:18px 26px 0;font-family:${FONT};font-size:15px;line-height:23px;color:${TEXT};">${e(c.lead)}</td></tr>\n`;

  if (c.overview && c.overview.trim()) {
    s += '<tr><td style="padding:16px 26px 0;">\n' + layout(`<tr><td style="background-color:${PANEL};border-left:3px solid ${GOLD};border-radius:0 10px 10px 0;`
      + `padding:13px 15px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};">${e(c.overview)}</td></tr>`) + '\n</td></tr>\n';
  }

  if (c.pairs.length > 0) {
    s += '<tr><td style="padding:18px 26px 0;">\n' + layout('<tr>\n' + c.pairs.map(([label, value]) =>
      `<td valign="top" style="font-family:${FONT};padding-right:16px;"><div style="font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">${e(label)}</div>`
      + `<div style="padding-top:4px;font-size:14px;line-height:20px;color:${INK};">${e(value)}</div></td>\n`).join('') + '</tr>') + '\n</td></tr>\n';
  }

  if (c.linkUrl !== null) s += '<tr><td style="padding:22px 26px 0;">\n' + layout(`<tr><td align="center" bgcolor="${ACCENT}" style="border-radius:999px;">`
    + `<a href="${e(c.linkUrl)}" style="display:inline-block;padding:12px 26px;font-family:${FONT};font-size:15px;font-weight:700;color:${ON_ACCENT};`
    + `text-decoration:none;border-radius:999px;">${e(t('notif_email_open'))}</a></td></tr>`, 'auto') + '\n</td></tr>\n';

  // Why it came, and where to change it (a member's settings; the administrators set theirs in the administration).
  s += `<tr><td style="padding:26px 26px 0;"><div style="height:1px;line-height:1px;font-size:0;background-color:${BORDER};">&nbsp;</div></td></tr>\n`
    + `<tr><td style="padding:16px 26px 22px;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">`
    + e(t(c.forAdmins ? 'notif_email_why_admins' : 'notif_email_why_member'))
    + (c.forAdmins || !site ? '' : `<br><a href="${e(site)}/settings/notifications" style="color:${MUTED};text-decoration:underline;">${e(t('notif_email_prefs'))}</a>`)
    + '</td></tr>\n';
  s += '</table>\n</td>\n</tr>\n</table>\n</body>\n</html>';
  return s;
}

// RenderText (:347-380), with ViewLok's button and reason.
function renderText(c: Card, t: Translate, site: string): string {
  let s = `${c.heading}\n\n${c.lead}\n`;
  if (c.title) s += `\n${c.title}${c.subtitle ? ` - ${c.subtitle}` : ''}\n`;
  for (const [label, value] of c.pairs) s += `${label}: ${value}\n`;
  if (c.overview && c.overview.trim()) s += `\n${c.overview}\n`;
  if (c.linkUrl !== null) s += `\n${t('notif_email_open')} : ${c.linkUrl}\n`;
  s += `\n- ${t(c.forAdmins ? 'notif_email_why_admins' : 'notif_email_why_member')}\n`;
  if (!c.forAdmins && site) s += `${t('notif_email_prefs')} : ${site}/settings/notifications\n`;
  return s;
}

export interface SmtpSettings {
  host: string;
  port: number;
  useSsl: boolean;
  username: string;
  password: string;
  from: string;
  allowInvalidCertificate: boolean;
}

/**
 * The sender: always named after the app, whatever name the setting gives (the administrator, 17/11/2026: a
 * notification's sender bears the name of the app that sends it; JellyCrowd kept the configured one), at the
 * configured address.
 */
export function sender(configured: string): { name: string; address: string } {
  const m = /<\s*([^<>\s]+)\s*>/.exec(configured);
  return { name: siteName(), address: (m ? m[1]! : configured).trim() };
}

/**
 * SendEmailCoreAsync (:627-655): 15 s; TLS on connect for port 465 or STARTTLS when offered
 * (MailKit's SecureSocketOptions.Auto) when SmtpUseSsl, no TLS at all otherwise; authentication
 * when a user name is set; any certificate accepted when the admin allowed it.
 */
export async function sendEmail(smtp: SmtpSettings, to: string, subject: string, email: Email): Promise<void> {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.useSsl && smtp.port === 465,
    ignoreTLS: !smtp.useSsl,
    auth: smtp.username.trim() ? { user: smtp.username, pass: smtp.password } : undefined,
    tls: smtp.allowInvalidCertificate ? { rejectUnauthorized: false } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: sender(smtp.from), to: to.trim(), subject, text: email.text, html: email.html });
  } finally {
    transport.close();
  }
}
