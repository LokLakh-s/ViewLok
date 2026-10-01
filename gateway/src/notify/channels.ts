// The outbound channels, request for request as JellyCrowd sends them:
//   - Discord (NotificationService.SendDiscordCoreAsync, :617-625): JSON, 15 s;
//   - the text channels, in JellyCrowd's order (PluginServiceRegistrator.cs:56-61): Telegram,
//     ntfy, Gotify, Pushover, Slack, webhook (JC/Services/*Notifier.cs);
//   - a member's own ntfy topic (NotificationService.cs:474-490).
// JSON posts of the text channels have no 15 s limit in JellyCrowd (NotifierHttp.PostJsonAsync,
// :24-30): HttpClient's 100 s apply; ntfy and Pushover go through SendAsync, 15 s (:39-44).
// Errors never carry the address: it may hold a token.

import type { Settings } from '../settings.js';

export const OUTBOUND_TIMEOUT_MS = 15_000;
export const HTTPCLIENT_TIMEOUT_MS = 100_000;
const DEFAULT_NTFY = 'https://ntfy.sh';

export class DeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeliveryError';
  }
}

/** One outbound call; a non-2xx answer or no answer in time is a DeliveryError without the URL. */
export async function send(url: string, init: { method?: string; headers?: Record<string, string>; body?: string | URLSearchParams }, timeoutMs: number): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, { method: init.method ?? 'POST', headers: init.headers, body: init.body, signal: AbortSignal.timeout(timeoutMs) });
    await response.arrayBuffer();
  } catch (err) {
    throw new DeliveryError((err as Error).name === 'TimeoutError'
      ? `The upstream did not respond within ${Math.round(timeoutMs / 1000)}s.`
      : 'The upstream could not be reached.');
  }
  if (!response.ok) throw new DeliveryError(`Response status code does not indicate success: ${response.status} (${response.statusText || 'error'}).`);
}

export const postJson = (url: string, payload: unknown, timeoutMs = HTTPCLIENT_TIMEOUT_MS) =>
  send(url, { headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload) }, timeoutMs);

/** An ntfy message: the body as text, the subject in the Title header, the admin's token if set. */
export function ntfy(url: string, title: string, body: string, token: string): Promise<void> {
  const headers: Record<string, string> = { 'content-type': 'text/plain; charset=utf-8', title: headerSafe(title) };
  if (token.trim()) headers.authorization = `Bearer ${token}`;
  return send(url, { headers, body }, OUTBOUND_TIMEOUT_MS);
}

// A header value outside printable ASCII (a French title) is sent as RFC 2047, which ntfy decodes:
// raw, it would be garbled or refused (JellyCrowd, English-only in production, never met it).
function headerSafe(value: string): string {
  const flat = value.replace(/[\r\n]+/g, ' ');
  return /^[\x20-\x7e]*$/.test(flat) ? flat : `=?UTF-8?B?${Buffer.from(flat, 'utf8').toString('base64')}?=`;
}

/** A text channel (ITextNotifier). */
export interface TextNotifier {
  channel: string;
  isConfigured(s: Settings): boolean;
  /** Throws a DeliveryError (or the "not configured" one) on failure. */
  send(s: Settings, title: string, body: string): Promise<void>;
}

const str = (s: Settings, key: string) => (typeof s[key] === 'string' ? (s[key] as string) : '');
const blank = (v: string) => !v.trim();
const trimEnd = (v: string) => v.replace(/\/+$/, '');

/** The fixed addresses of two services (other tests point them elsewhere). */
export interface TextEndpoints {
  telegram: string;
  pushover: string;
}

const ENDPOINTS: TextEndpoints = { telegram: 'https://api.telegram.org', pushover: 'https://api.pushover.net/1/messages.json' };

export const textNotifiers = (endpoints: TextEndpoints = ENDPOINTS): readonly TextNotifier[] => [
  {
    channel: 'telegram', // TelegramNotifier.cs:26-46
    isConfigured: (s) => !blank(str(s, 'TelegramBotToken')) && !blank(str(s, 'TelegramChatId')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('Telegram is not configured (bot token and chat id are required).');
      await postJson(`${endpoints.telegram}/bot${str(s, 'TelegramBotToken')}/sendMessage`, { chat_id: str(s, 'TelegramChatId'), text: `${title}\n${body}` });
    },
  },
  {
    channel: 'ntfy', // NtfyNotifier.cs:29-59
    isConfigured: (s) => !blank(str(s, 'NtfyTopic')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('ntfy is not configured (a topic is required).');
      const server = blank(str(s, 'NtfyServer')) ? DEFAULT_NTFY : trimEnd(str(s, 'NtfyServer'));
      await ntfy(`${server}/${str(s, 'NtfyTopic')}`, title, body, str(s, 'NtfyToken'));
    },
  },
  {
    channel: 'gotify', // GotifyNotifier.cs:26-46
    isConfigured: (s) => !blank(str(s, 'GotifyServer')) && !blank(str(s, 'GotifyToken')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('Gotify is not configured (server URL and token are required).');
      await postJson(`${trimEnd(str(s, 'GotifyServer'))}/message?token=${encodeURIComponent(str(s, 'GotifyToken'))}`, { title, message: body });
    },
  },
  {
    channel: 'pushover', // PushoverNotifier.cs:27-56
    isConfigured: (s) => !blank(str(s, 'PushoverToken')) && !blank(str(s, 'PushoverUser')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('Pushover is not configured (API token and user key are required).');
      const form = new URLSearchParams({ token: str(s, 'PushoverToken'), user: str(s, 'PushoverUser'), title, message: body });
      await send(endpoints.pushover, { body: form }, OUTBOUND_TIMEOUT_MS);
    },
  },
  {
    channel: 'slack', // SlackNotifier.cs:26-45
    isConfigured: (s) => !blank(str(s, 'SlackWebhookUrl')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('The Slack webhook URL is not configured.');
      await postJson(str(s, 'SlackWebhookUrl'), { text: `${title}\n${body}` });
    },
  },
  {
    channel: 'webhook', // WebhookNotifier.cs:26-45
    isConfigured: (s) => !blank(str(s, 'NotifyWebhookUrl')),
    async send(s, title, body) {
      if (!this.isConfigured(s)) throw new DeliveryError('The notification webhook URL is not configured.');
      await postJson(str(s, 'NotifyWebhookUrl'), { title, body });
    },
  },
];

export const TEXT_NOTIFIERS = textNotifiers();

/** PersonalDelivery.NtfyUrl (JC/Services/PersonalDelivery.cs:76-87): the member's topic on the admin's server. */
export function personalNtfyUrl(enabled: boolean, topic: string | null, s: Settings): string | null {
  if (!enabled || !topic || !topic.trim()) return null;
  const server = blank(str(s, 'NtfyServer')) ? DEFAULT_NTFY : trimEnd(str(s, 'NtfyServer'));
  return `${server}/${topic.trim()}`;
}
