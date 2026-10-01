// Notifications: the language (the member's, French when unknown, or the imposed one), the texts
// and formats of JellyCrowd (request messages, Discord embeds, the e-mail card), every channel
// against fake servers (Discord, SMTP, Telegram, ntfy, Gotify, Pushover, Slack, webhook), the bell
// and the member's preferences, and the events the service takes (requests: step 3's).
//
// Run with: npm test

import { brand } from '../src/brand/index.js';
import { htmlEncode, noticeEmail, posterUrl, requestEmail, sender } from '../src/notify/email.js';
import { buildAvailableBatch, buildRequestMessage, discordRequestPayload, discordSimplePayload, formatEpisodeRanges, kindFor, parseColor, roundTrip, type RequestLike } from '../src/notify/messages.js';
import { isValidEmail } from '../src/notify/routes.js';
import { ntfy as sendNtfy } from '../src/notify/channels.js';
import { notificationLanguage, stringsFor } from '../src/notify/strings.js';
import { assert, run, test } from './helpers/harness.js';
import { startMembers } from './helpers/members.js';

const fr = stringsFor('fr');
const en = stringsFor('en');
const request = (extra: Partial<RequestLike> = {}): RequestLike => ({
  userId: 'u', title: 'Dune', mediaType: 'movie', tmdbId: 438631, season: null, episode: null, posterPath: '/dune.jpg',
  requestedAt: '2026-10-01T00:00:00.000Z', desiredAt: null, ...extra,
});

test('language: imposed by the setting, else the member\'s, French when unknown or without texts', () => {
  assert.equal(notificationLanguage('auto', 'en'), 'en');
  assert.equal(notificationLanguage('auto', 'en-GB'), 'en');
  assert.equal(notificationLanguage('auto', null), 'fr');
  assert.equal(notificationLanguage('auto', 'de'), 'fr', 'no German texts');
  assert.equal(notificationLanguage('en', 'fr'), 'en', 'imposed');
  assert.equal(notificationLanguage('fr-FR', 'en'), 'fr');
  assert.equal(notificationLanguage('', 'en'), 'en');
  assert.equal(stringsFor('de')('notif_test_subject'), en('notif_test_subject'), 'an imposed language without texts: English, key by key');
  assert.equal(fr('no_such_key'), 'no_such_key');
});

test('request messages: subject and body by event, "(Season n)", the generic one; a batch of episodes', () => {
  assert.deepEqual(buildRequestMessage(request(), 'Approved', en), { subject: 'Request approved: Dune', body: 'The movie request "Dune" was approved.' });
  const s2 = buildRequestMessage(request({ mediaType: 'tv', title: 'Severance', season: 2 }), 'Available', en);
  assert.equal(s2.subject, 'Now available: Severance (Season 2)');
  // One episode says which (26/10/2026: a season followed episode by episode said the same words at each one).
  const e5 = buildRequestMessage(request({ mediaType: 'tv', title: 'Paolo', season: 1, episode: 5 }), 'Available', fr);
  assert.equal(e5.body, '« Paolo (saison 1, épisode 5) » est désormais disponible dans la bibliothèque.');
  assert.equal(buildRequestMessage(request(), 'Created', fr).subject, fr('notif_created_subject').replace('{title}', 'Dune'));
  assert.equal(formatEpisodeRanges([5, 1, 2, 3]), '1–3, 5');
  assert.equal(formatEpisodeRanges([1, 3]), '1, 3');
  const batch = buildAvailableBatch(request({ mediaType: 'tv', title: 'Severance', season: 2, episode: 1 }), [1, 2, 4], en);
  assert.equal(batch.body, '3 episodes of "Severance (Season 2)" are now available in the library (episodes 1–2, 4).');
  assert.equal(kindFor('Available', request({ desiredAt: '2026-10-01T13:00:00.000Z' })), 'AvailableUnreleased');
  assert.equal(kindFor('Available', request({ desiredAt: '2026-10-01T11:00:00.000Z' })), 'AvailableReleased');
  assert.equal(kindFor('Failed', request()), 'Decision');
  assert.equal(kindFor('Created', request()), 'None');
});

test('Discord: the embed of JellyCrowd, key for key; colors parsed; timestamp as .NET\'s "o"', () => {
  const at = new Date('2026-10-02T10:00:00.123Z');
  assert.equal(roundTrip(at), '2026-10-02T10:00:00.1230000Z');
  const options = { color: 0x10b981, showPoster: true, showSynopsis: true, showRequestedBy: false, showStatus: true, showSeason: true, showLink: true, mention: '@here' };
  const payload = discordRequestPayload(request({ mediaType: 'tv', season: 2, title: 'Severance', tmdbId: 95396 }), 'Available', 'Now available: Severance (Season 2)', 'body', 'A synopsis',
    '/sev.jpg', 'alice', at, options, en);
  assert.equal(JSON.stringify(payload), JSON.stringify({
    embeds: [{
      title: 'Now available: Severance (Season 2)', description: 'A synopsis', color: 0x10b981, timestamp: '2026-10-02T10:00:00.1230000Z',
      fields: [{ name: 'Status', value: 'Available', inline: true }, { name: 'Season', value: '2', inline: true }],
      url: 'https://www.themoviedb.org/tv/95396', thumbnail: { url: 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/sev.jpg' },
    }],
    content: '@here',
  }));
  const plain = discordRequestPayload(request(), 'Denied', 's', 'b', '', null, 'bob', at, { ...options, showRequestedBy: true, showLink: false, mention: null }, en) as any;
  assert.equal(plain.embeds[0].description, 'b', 'no synopsis: the body');
  assert.deepEqual(plain.embeds[0].fields[0], { name: 'Requested by', value: 'bob', inline: true });
  assert.ok(!('url' in plain.embeds[0]) && !('thumbnail' in plain.embeds[0]) && !('content' in plain));
  assert.equal(JSON.stringify(discordSimplePayload('t', 'd', 0xf59e0b, at)), '{"embeds":[{"title":"t","description":"d","color":16096779,"timestamp":"2026-10-02T10:00:00.1230000Z"}]}');
  assert.equal(parseColor('#ff0000', 1), 0xff0000);
  assert.equal(parseColor('FFFFFFFF', 1), 0xffffff);
  assert.equal(parseColor('nope', 7), 7);
  assert.equal(parseColor(' ', 7), 7);
});

test('e-mail: .NET\'s HTML encoding, TMDB-shaped posters only, always sent as the app, the brand\'s card in the page\'s language', () => {
  assert.equal(htmlEncode(`<a href="x">L'été & co</a>`), '&lt;a href=&quot;x&quot;&gt;L&#39;&#233;t&#233; &amp; co&lt;/a&gt;');
  assert.equal(posterUrl('/abc-1_2.jpg'), 'https://image.tmdb.org/t/p/w300/abc-1_2.jpg');
  assert.equal(posterUrl('/a b.jpg'), null);
  assert.equal(posterUrl('https://evil/x.jpg'), null);
  // The app's name whatever the setting says (17/11/2026: a notification's sender bears the name of the app sending it).
  assert.deepEqual(sender('noreply@example.org'), { name: brand.name, address: 'noreply@example.org' });
  assert.deepEqual(sender('"ViewLok" <lv@example.org>'), { name: brand.name, address: 'lv@example.org' });
  assert.deepEqual(sender('NoReply Example <noreply@example.org>'), { name: brand.name, address: 'noreply@example.org' });
  const site = 'https://lokview.example.org';
  const mail = noticeEmail('Sujet', 'Corps', 'Dune', '/dune.jpg', fr, 'fr', site);
  assert.match(mail.html, /^<!DOCTYPE html>\n<html lang="fr">/);
  assert.ok(mail.html.includes(`<img src="${site}/lokview-api/Mail/banner.jpg"`), 'the brand\'s banner on top, an image');
  assert.ok(mail.html.includes('Outfit'), 'the family\'s lettering');
  assert.ok(!mail.html.includes('googleapis'), 'nothing fetched from Google');
  assert.ok(!/Jelly(&nbsp;| )Crowd|Jellyfin/.test(mail.html));
  assert.ok(mail.html.includes('https://image.tmdb.org/t/p/w300/dune.jpg'));
  assert.ok(mail.html.includes(`href="${site}/"`), 'a notice\'s button opens ViewLok');
  assert.ok(mail.html.includes(`href="${site}/settings/notifications"`), 'a member\'s settings, one touch away');
  assert.ok(mail.text.startsWith('Sujet\n\nCorps\n\nDune\n'));
  assert.ok(mail.text.includes(`${fr('notif_email_open')} : ${site}/\n`));
  assert.ok(mail.text.endsWith(`\n- ${fr('notif_email_why_member')}\n${fr('notif_email_prefs')} : ${site}/settings/notifications\n`));
  // The administrators' mailbox: its own reason, no member's settings.
  const admins = noticeEmail('Sujet', 'Corps', null, null, fr, 'fr', site, true);
  assert.ok(admins.html.includes(htmlEncode(fr('notif_email_why_admins'))));
  assert.ok(!admins.html.includes('/settings/notifications'));
  // No address set: no link, no banner.
  const bare = noticeEmail('Sujet', 'Corps', 'Dune', null, fr, 'fr', '');
  assert.doesNotMatch(bare.html, /<a |Mail\/banner/);
  assert.ok(bare.text.endsWith(`\n- ${fr('notif_email_why_member')}\n`) && !bare.text.includes(' : /'));
  // A request: its pill's tone, its title in ViewLok (its item once there, else its catalogue page).
  const req = { userId: 'u', title: 'Dune', mediaType: 'movie', tmdbId: 438631, season: null, episode: null, posterPath: '/dune.jpg', requestedAt: '', desiredAt: null };
  const waiting = requestEmail(req, 'Denied', 'S', 'B', null, null, 'alice', false, fr, 'fr', site);
  assert.ok(waiting.html.includes(`href="${site}/discover/movie/438631"`));
  assert.ok(waiting.html.includes(`color:${brand.mail.warn.text};">` + htmlEncode(fr('notif_status_denied'))), 'refused: the gold pill');
  assert.ok(!waiting.html.includes('alice'), 'the requester named in the administrators\' mailbox only');
  const there = requestEmail({ ...req, jellyfinItemId: 'abc123' }, 'Available', 'S', 'B', 'Un résumé', null, 'alice', true, fr, 'fr', site);
  assert.ok(there.html.includes(`href="${site}/item/abc123"`));
  assert.ok(there.html.includes(`color:${brand.mail.good.text};">` + htmlEncode(fr('notif_status_available'))), 'available: the pill in the brand\'s colour');
  assert.ok(there.html.includes('Un r&#233;sum&#233;') && there.html.includes('alice'));
  assert.equal(isValidEmail('a@b.fr'), true);
  for (const bad of ['a@b', '@b.fr', 'a@@b.fr', 'a@.b.fr', 'a@b.fr.', 'a b@c.fr', 'a@']) assert.equal(isValidEmail(bad), false, bad);
});

// ---- through the server

const m = await startMembers();
const admin = m.member('admin', { IsAdministrator: true });
const alice = m.member('alice');
const bob = m.member('bob');
m.set({ TmdbApiKey: 'k' });
m.tmdb.on(/^\/movie\/438631$/, (q) => ({ json: { id: 438631, title: 'Dune', overview: q.query.get('language') === 'fr-FR' ? 'Résumé FR' : 'Summary EN', poster_path: '/tmdb.jpg' } }));

test('preferences: defaults, e-mail checked (blank: the account\'s), other screens\' fields kept, Language declared', async () => {
  let r = await m.get('/Notifications/Mine/Prefs', alice);
  assert.deepEqual(r.json, { UserId: alice.id, Enabled: true, NotifyAvailableUnreleased: false, NotifyAvailableReleased: false, NotifyDecisions: false,
    NotifyQuotaExpiry: false, HistoryHidden: false, AutoRequestNextSeason: false, LanguagePreference: '', SubtitleLanguages: [], ByEmail: true,
    LikedReleases: true, NotifyLikedReleases: false }, 'no account e-mail known: none said');
  assert.equal((await m.post('/Notifications/Mine/Prefs', alice, { Email: 'not an address' })).json, 'Enter a valid e-mail address, or leave it blank to use your account’s.');
  await m.post('/History/Mine/Hidden?hidden=true', alice);
  r = await m.post('/Notifications/Mine/Prefs', alice, { Enabled: true, Email: ' alice@example.org ', NtfyTopic: 'alice-topic', NotifyDecisions: true, NotifyAvailableReleased: true });
  assert.equal(r.json.Email, 'alice@example.org');
  assert.equal(r.json.HistoryHidden, true, 'kept');
  assert.equal(r.json.Language, undefined, 'never declared');
  assert.equal((await m.post('/Notifications/Mine/Language', alice, { Language: 'en-US' })).status, 204);
  assert.equal((await m.get('/Notifications/Mine/Prefs', alice)).json.Language, 'en');
  assert.equal((await m.post('/Notifications/Mine/Language', alice, { Language: 'english' })).status, 400);
  r = await m.post('/Notifications/Mine/Prefs', alice, { Enabled: true, Email: 'alice@example.org', NtfyTopic: 'alice-topic', NotifyDecisions: true, NotifyAvailableReleased: true });
  assert.equal(r.json.Language, 'en', 'the prefs form keeps it');
  assert.ok((await m.get('/Logs?category=user', admin)).json.some((e: any) => e.Message === 'alice updated their notification preferences'));
});

test('the bell: newest first, unread count, read all, clear one (204 even unknown), clear all', async () => {
  m.db.prepare('DELETE FROM notifications').run();
  m.api.notifications.bell(bob.id, 'Poll', () => ({ title: 'A', message: 'a' }));
  m.world.clock.now = new Date('2026-10-02T10:05:00.000Z');
  m.api.notifications.bell(bob.id, 'Poll', () => ({ title: 'B', message: 'b' }));
  let r = await m.get('/Notifications/Mine', bob);
  assert.deepEqual(r.json.Items.map((n: any) => n.Title), ['B', 'A']);
  assert.equal(r.json.Unread, 2);
  assert.equal((await m.post(`/Notifications/Mine/Clear/${r.json.Items[0].Id}`, bob)).status, 204);
  assert.equal((await m.post('/Notifications/Mine/Clear/0123456789abcdef0123456789abcdef', bob)).status, 204);
  // One read by its id (the phone's notification tapped): the other stays unread; an unknown id 204, a bad one 400.
  m.api.notifications.bell(bob.id, 'Poll', () => ({ title: 'C', message: 'c' }));
  r = await m.get('/Notifications/Mine', bob);
  assert.equal((await m.post(`/Notifications/Mine/Read/${r.json.Items[0].Id}`, bob)).status, 204);
  assert.equal((await m.post('/Notifications/Mine/Read/0123456789abcdef0123456789abcdef', bob)).status, 204);
  assert.equal((await m.post('/Notifications/Mine/Read/nope', bob)).status, 400);
  r = await m.get('/Notifications/Mine', bob);
  assert.deepEqual([r.json.Items.length, r.json.Unread], [2, 1]);
  assert.equal((await m.post('/Notifications/Mine/Read', bob)).status, 204);
  r = await m.get('/Notifications/Mine', bob);
  assert.deepEqual([r.json.Items.length, r.json.Unread], [2, 0]);
  await m.post('/Notifications/Mine/Clear', bob);
  assert.equal((await m.get('/Notifications/Mine', bob)).json.Items.length, 0);
});

test('the bell keeps a member\'s 50 latest of the last 30 days, pruned when one is added', async () => {
  m.db.prepare('DELETE FROM notifications').run();
  m.db.prepare("INSERT INTO notifications (id, user_id, event, created_at) VALUES ('old', ?, 'Poll', '2026-08-01T00:00:00.000Z')").run(bob.id);
  for (let i = 0; i < 55; i++) m.api.notifications.bell(bob.id, 'Poll', () => ({ title: `n${i}`, message: '' }));
  const items = (await m.get('/Notifications/Mine', bob)).json.Items;
  assert.equal(items.length, 50);
  assert.ok(!items.some((n: any) => n.Id === 'old'));
});

test('the bell is also pruned every hour: a quiet member\'s old ones go (decided 03/10)', async () => {
  m.db.prepare("INSERT INTO notifications (id, user_id, event, created_at) VALUES ('quiet-old', ?, 'Poll', '2026-08-01T00:00:00.000Z')").run(alice.id);
  m.db.prepare("INSERT INTO notifications (id, user_id, event, created_at) VALUES ('quiet-new', ?, 'Poll', '2026-09-30T00:00:00.000Z')").run(alice.id);
  await m.api.remind();
  const ids = (await m.get('/Notifications/Mine', alice)).json.Items.map((n: any) => n.Id);
  assert.ok(!ids.includes('quiet-old') && ids.includes('quiet-new'), ids.join());
});

test('admin channel tests: each channel\'s exact request, errors without the address', async () => {
  const h = m.outbound.url;
  m.set({
    DiscordWebhookUrl: `${h}/discord/123/secret-token`, TelegramBotToken: 'tg-token', TelegramChatId: '42', NtfyServer: `${h}/ntfy/`, NtfyTopic: 'admins',
    NtfyToken: 'ntfy-token', GotifyServer: `${h}/gotify`, GotifyToken: 'g t', PushoverToken: 'po-token', PushoverUser: 'po-user', SlackWebhookUrl: `${h}/slack`,
    NotifyWebhookUrl: `${h}/hook`,
  });
  for (const channel of ['discord', 'telegram', 'ntfy', 'gotify', 'pushover', 'slack', 'webhook']) {
    assert.equal((await m.post(`/Notifications/Test/${channel}`, admin)).status, 204, channel);
  }
  const subject = fr('notif_test_subject');
  const body = fr('notif_test_body');
  assert.deepEqual([subject, body.slice(0, 44)], [`Notification de test ${brand.name}`, `Ceci est une notification de test de ${brand.name}`.slice(0, 44)], 'signed by the app (decided 02/10)');
  const discord = JSON.parse(m.outbound.calls('/discord/123/secret-token')[0]!.body);
  assert.deepEqual([discord.embeds[0].title, discord.embeds[0].description, discord.embeds[0].color], [subject, body, 0x3b82f6]);
  assert.deepEqual(JSON.parse(m.outbound.calls('/telegram/bottg-token/sendMessage')[0]!.body), { chat_id: '42', text: `${subject}\n${body}` });
  const ntfy = m.outbound.calls('/ntfy/admins')[0]!;
  assert.equal(ntfy.body, body);
  assert.equal(ntfy.headers.authorization, 'Bearer ntfy-token');
  assert.equal(ntfy.headers.title, subject);
  await sendNtfy(`${h}/ntfy/accents`, 'Disponible : « Été »', 'b', '');
  assert.equal(m.outbound.calls('/ntfy/accents')[0]!.headers.title, `=?UTF-8?B?${Buffer.from('Disponible : « Été »').toString('base64')}?=`, 'beyond ASCII: RFC 2047');
  const gotify = m.outbound.calls('/gotify/message')[0]!;
  assert.equal(gotify.query.get('token'), 'g t');
  assert.deepEqual(JSON.parse(gotify.body), { title: subject, message: body });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(m.outbound.calls('/pushover')[0]!.body)), { token: 'po-token', user: 'po-user', title: subject, message: body });
  assert.deepEqual(JSON.parse(m.outbound.calls('/slack')[0]!.body), { text: `${subject}\n${body}` });
  assert.deepEqual(JSON.parse(m.outbound.calls('/hook')[0]!.body), { title: subject, body });

  m.outbound.on('/slack', { status: 404 });
  const failed = await m.post('/Notifications/Test/slack', admin);
  assert.equal(failed.status, 400);
  assert.match(failed.json.detail, /404/);
  m.outbound.on('/discord/123/secret-token', { status: 500 });
  const d = await m.post('/Notifications/Test/discord', admin);
  assert.ok(!d.raw.includes('secret-token'), 'the webhook address never in an error');
  assert.equal((await m.post('/Notifications/Test/carrier-pigeon', admin)).json.detail, "Unknown notification channel. (Parameter 'channel')");
  m.set({ SmtpHost: '' });
  assert.equal((await m.post('/Notifications/Test/email', admin)).json.detail, 'SMTP is not fully configured (host, from address and recipient are required).');
  assert.equal((await m.post('/Notifications/Test/discord', alice)).status, 403);
  m.outbound.reset();
});

test('admin e-mail test through SMTP: subject prefix, sender name, both alternatives, authentication', async () => {
  m.set({ SmtpHost: '127.0.0.1', SmtpPort: m.smtp.port, SmtpUseSsl: false, SmtpUsername: 'mailer', SmtpPassword: 'pw', SmtpFromAddress: 'lv@example.org', NotificationEmailTo: 'ops@example.org' });
  assert.equal((await m.post('/Notifications/Test/email', admin)).status, 204);
  const mail = m.smtp.messages.at(-1)!;
  assert.deepEqual([mail.from, mail.to, mail.auth], ['lv@example.org', ['ops@example.org'], 'mailer:pw']);
  assert.match(mail.data, new RegExp(`^From: ${brand.name} <lv@example\\.org>$`, 'm'));
  // Subject header may be RFC 2047-encoded; the plain text part carries the signature (decided 02/10: the app's name).
  assert.match(mail.data, new RegExp(`^Subject: (\\[${brand.name}\\] |=\\?UTF-8\\?)`, 'm'));
  assert.doesNotMatch(mail.data, /Jelly Crowd/);
  assert.match(mail.data, /multipart\/alternative/);
  assert.match(mail.data, /text\/plain/);
  assert.match(mail.data, /text\/html/);
});

test('personal test: turned off, nothing set, no SMTP; else the member\'s e-mail and ntfy', async () => {
  const carol = m.member('carol');
  await m.post('/Notifications/Mine/Prefs', carol, { Enabled: false });
  assert.equal((await m.post('/Notifications/Mine/Test', carol)).json.detail, 'Personal notifications are turned off.');
  await m.post('/Notifications/Mine/Prefs', carol, { Enabled: true });
  assert.equal((await m.post('/Notifications/Mine/Test', carol)).json.detail, 'Set an e-mail address or an ntfy topic first.');
  m.set({ NtfyServer: `${m.outbound.url}/ntfy` });
  await m.post('/Notifications/Mine/Prefs', carol, { Enabled: true, Email: 'carol@example.org', NtfyTopic: 'carol' });
  assert.equal((await m.post('/Notifications/Mine/Test', carol)).status, 204);
  assert.deepEqual(m.smtp.messages.at(-1)!.to, ['carol@example.org']);
  assert.equal(m.outbound.calls('/ntfy/carol')[0]!.body, fr('notif_test_personal'));
  m.set({ SmtpHost: '' });
  assert.equal((await m.post('/Notifications/Mine/Test', carol)).json.detail, 'The server has no e-mail (SMTP) configured, so e-mail cannot be delivered.');
  m.set({ SmtpHost: '127.0.0.1' });
});

test('request events (step 3\'s): requester\'s bell and opted-in channels in their language; Discord, mailbox, text channels shared', async () => {
  m.outbound.reset();
  m.db.prepare('DELETE FROM notifications').run();
  m.set({
    DiscordWebhookUrl: `${m.outbound.url}/discord`, DiscordNotifyApproved: true, DiscordShowRequestedBy: true, EmailNotifyApproved: true,
    SlackWebhookUrl: `${m.outbound.url}/slack`, TelegramBotToken: '', NtfyTopic: '', GotifyServer: '', PushoverToken: '', NotifyWebhookUrl: '',
  });
  const before = m.smtp.messages.length;
  const req = request({ userId: alice.id }); // alice: English, e-mail and ntfy, decisions on
  await m.api.notifications.requestEvent(req, 'Approved');
  const bell = (await m.get('/Notifications/Mine', alice)).json.Items[0];
  assert.deepEqual([bell.Event, bell.Title, bell.Message, bell.PosterPath], ['Approved', 'Dune', 'The movie request "Dune" was approved.', '/dune.jpg']);
  const mails = m.smtp.messages.slice(before);
  assert.deepEqual(mails.map((x) => x.to[0]), ['alice@example.org', 'ops@example.org'], 'the member, then the administrators\' mailbox');
  assert.match(mails[0]!.data, /Summary EN/, 'the TMDB summary in the member\'s language');
  assert.match(mails[1]!.data, /R=C3=A9sum=C3=A9 FR|Résumé FR/, 'the shared channels in French');
  const discord = JSON.parse(m.outbound.calls('/discord')[0]!.body);
  assert.equal(discord.embeds[0].title, fr('notif_approved_subject').replace('{title}', 'Dune'));
  assert.deepEqual(discord.embeds[0].fields[0], { name: fr('notif_field_requested_by'), value: 'alice', inline: true });
  assert.equal(discord.embeds[0].description, 'Résumé FR');
  assert.equal(discord.embeds[0].thumbnail.url, 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/tmdb.jpg');
  const slack = JSON.parse(m.outbound.calls('/slack')[0]!.body).text;
  assert.ok(slack.endsWith(`\n${fr('notif_field_requested_by')}: alice`), 'the requester named on text channels, as on Discord');
  assert.equal(m.outbound.calls('/ntfy/alice-topic').length, 1);
  assert.ok((await m.get('/Logs?category=request', admin)).json.length >= 1);
  // Text channels follow Discord's setting (decided 03/10; JellyCrowd named the requester there always).
  m.set({ DiscordShowRequestedBy: false });
  await m.api.notifications.requestEvent(req, 'Approved');
  assert.ok(!JSON.parse(m.outbound.calls('/slack').at(-1)!.body).text.includes(fr('notif_field_requested_by')), 'nor on text channels when Discord hides it');
  const fields = JSON.parse(m.outbound.calls('/discord').at(-1)!.body).embeds[0].fields ?? [];
  assert.ok(!fields.some((f: any) => f.name === fr('notif_field_requested_by')), 'as on Discord');
  m.set({ DiscordShowRequestedBy: true });

  // Created: no bell for the requester; Available released vs unreleased categories.
  const nb = (await m.get('/Notifications/Mine', alice)).json.Items.length;
  await m.api.notifications.requestEvent(req, 'Created');
  assert.equal((await m.get('/Notifications/Mine', alice)).json.Items.length, nb);
  const ntfyBefore = m.outbound.calls('/ntfy/alice-topic').length;
  await m.api.notifications.requestEvent({ ...req, desiredAt: '2026-12-01T00:00:00.000Z' }, 'Available');
  assert.equal(m.outbound.calls('/ntfy/alice-topic').length, ntfyBefore, 'unreleased arrivals not opted in');
  await m.api.notifications.requestEvent(req, 'Available');
  assert.equal(m.outbound.calls('/ntfy/alice-topic').length, ntfyBefore + 1);
});

test('the imposed language wins over the member\'s; a batch of episodes is one message', async () => {
  m.set({ Language: 'fr' });
  m.db.prepare('DELETE FROM notifications').run();
  const ep = (n: number) => request({ userId: alice.id, mediaType: 'tv', title: 'Severance', season: 2, episode: n, tmdbId: 95396 });
  m.tmdb.on('/tv/95396', { json: { id: 95396, name: 'Severance' } });
  await m.api.notifications.availableBatch([ep(1), ep(2), ep(3)]);
  const items = (await m.get('/Notifications/Mine', alice)).json.Items;
  assert.equal(items.length, 1);
  assert.equal(items[0].Message, fr('notif_batch_body').replace('{n}', '3').replace('{title}', fr('notif_title_season').replace('{title}', 'Severance').replace('{n}', '2')).replace('{episodes}', '1–3'));
  m.set({ Language: 'auto' });
});

test('personal notices: the bell always, the member\'s channels only for the kind they chose, never for "None"', async () => {
  m.db.prepare('DELETE FROM notifications').run();
  const before = m.smtp.messages.length;
  await m.api.notifications.personal(alice.id, 'None', (t) => ({ title: 'Dune', subject: t('notif_assigned_subject'), body: 'b' }));
  m.world.clock.now = new Date('2026-10-02T10:06:00.000Z');
  await m.api.notifications.personal(alice.id, 'QuotaExpiry', (t) => ({ title: 'Dune', subject: t('notif_expired_subject'), body: 'b' }));
  m.world.clock.now = new Date('2026-10-02T10:07:00.000Z');
  await m.api.notifications.personal(alice.id, 'Decision', (t) => ({ title: 'Dune', subject: t('notif_notfound_subject'), body: 'b' }), '/p.jpg');
  const items = (await m.get('/Notifications/Mine', alice)).json.Items;
  assert.deepEqual(items.map((n: any) => n.Event), ['Decision', 'QuotaExpiry', 'None']);
  assert.equal(m.smtp.messages.length, before + 1, 'only the decision went out');
});

test('bellOnce: one notice per event and reference while the bell holds it; another reference, another notice', async () => {
  m.db.prepare('DELETE FROM notifications').run();
  const build = () => ({ title: 'Wayward Pines', message: 'held back' });
  m.api.notifications.bellOnce(alice.id, 'ImportBlocked', build, 'sonarr:D1');
  m.api.notifications.bellOnce(alice.id, 'ImportBlocked', build, 'sonarr:D1');
  m.api.notifications.bellOnce(alice.id, 'ImportBlocked', build, 'radarr:D2');
  m.api.notifications.bell(alice.id, 'Report', build, 'sonarr:D3');
  m.api.notifications.bellOnce(alice.id, 'ImportBlocked', build, 'sonarr:D3');
  const items = (await m.get('/Notifications/Mine', alice)).json.Items;
  assert.deepEqual(items.map((n: any) => `${n.Event} ${n.RefId}`).sort(), ['ImportBlocked radarr:D2', 'ImportBlocked sonarr:D1', 'ImportBlocked sonarr:D3', 'Report sonarr:D3']);
});

await run(() => m.close());
