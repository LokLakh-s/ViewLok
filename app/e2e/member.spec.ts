// JellyCrowd's member features beyond the catalogue (ViewLok 0.4.0), against the mocked
// plugin (e2e/jellycrowd-mocks.ts; bodies shaped as its C# models in
// e2e/jellycrowd-member-fixtures.ts, each named after its Models/*.cs), under the site's
// CSP: the announcement and polls, the bell and its settings, "À voir", reviews, reports,
// the calendar, "Mes médias", "Mon activité", request actions, the request dialog's
// extras, "Ajouter à mes médias"; and each visibility rule.

import { expect, type Page } from '@playwright/test';
import { brand } from '../src/brand';
import { catalogueCalls, shot, test } from './harness';
import * as fx from './jellycrowd-fixtures';
import * as mx from './jellycrowd-member-fixtures';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession, type Recorded } from './mocks';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const jcCalls = (rec: Recorded, path: string | RegExp) =>
  rec.crowd.filter((c) => (typeof path === 'string' ? c.url.pathname === `/JellyCrowd${path}` : path.test(c.url.pathname)));

async function phoneShot(page: Page, name: string) {
  await page.setViewportSize(PHONE);
  await page.waitForTimeout(150);
  await shot(page, name);
  await page.setViewportSize(DESKTOP);
}

async function openAccountMenu(page: Page) {
  await page.getByRole('button', { name: 'Ton compte (Alice)' }).click();
  return page.getByRole('menu', { name: 'Menu du compte' });
}

/** The sidebar's entries (a computer's window). */
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' });

// ---- announcement and polls (Web/header.js: insertAnnouncement, the poll takeover)

test('announcement and poll: the poll in front once a session, "Plus tard", the panel, a vote and its result', async ({ page, mock }) => {
  const poll = mx.openPoll();
  const jc = jellycrowdMock({
    visibility: fx.visibilitySettings({ AnnouncementText: '**Soirée ciné** samedi à 21 h :\n- vote ci-dessous\n- [le programme](https://cine.example/programme)', AnnouncementLevel: 'yellow' }),
    member: { polls: [poll] },
  });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');

  // The poll owed an answer comes in front, once per session.
  const takeover = page.getByRole('dialog', { name: 'Sondage' });
  await expect(takeover.getByText('Quel film pour la soirée de samedi ?')).toBeVisible();
  await expect(takeover.getByText('Ta réponse est visible par l’administrateur.')).toBeVisible();
  await shot(page, 'member-poll-prompt');
  await phoneShot(page, 'member-poll-prompt-phone');
  await takeover.getByRole('button', { name: 'Plus tard' }).last().click();
  await expect(takeover).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog', { name: 'Sondage' })).toHaveCount(0);

  // The bar says: a new announcement, a poll to answer.
  const button = page.getByRole('button', { name: /^Annonce et sondages/ });
  await expect(button).toHaveAccessibleName('Annonce et sondages, nouvelle annonce, 1 sondage attend ta réponse');
  await button.click();
  const panel = page.getByRole('dialog', { name: 'Annonce' });
  await expect(panel.getByText('Annonce · Attention')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Modifier l’annonce' }), 'a member does not edit it').toHaveCount(0);
  await expect(panel.getByText('Soirée ciné', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'le programme' })).toHaveAttribute('href', 'https://cine.example/programme');
  await shot(page, 'member-announcement');
  await phoneShot(page, 'member-announcement-phone');

  // A vote: one answer (a radio), then the tally, shared with voters.
  await panel.getByRole('button', { name: 'Voter' }).click();
  await expect(panel.getByText('Choisis d’abord une réponse.')).toBeVisible();
  await panel.getByRole('radio', { name: 'Le Comte de Monte-Cristo' }).click();
  await panel.getByRole('button', { name: 'Voter' }).click();
  await expect(panel.getByText('Merci, ta réponse est enregistrée.')).toBeVisible();
  await expect(panel.getByRole('listitem', { name: /^Le Comte de Monte-Cristo : 40 % \(2\), ton choix$/ })).toBeVisible();
  const vote = jc.member.posts.find((x) => x.path.endsWith('/Vote'))!;
  expect(vote.path).toBe(`/Polls/${poll.Id}/Vote`);
  expect(vote.body).toEqual({ OptionIds: [fx.guid('opt-monte')] });
  await expect(panel.getByRole('button', { name: 'Changer ma réponse' })).toBeVisible();

  // Opened: no longer new.
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('Annonce et sondages');
});

test('no announcement and no poll: no icon; a closed poll keeps its result, nothing to vote', async ({ page, mock }) => {
  const closed = mx.votedPoll(mx.openPoll({ Open: false, CanVote: false }), [fx.guid('opt-dune')]);
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/');
  await expect.poll(() => jcCalls(rec, '/Polls/Mine').length).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: /^Annonce et sondages/ })).toHaveCount(0);

  await mock({ jellycrowd: jellycrowdMock({ member: { polls: [closed] } }) });
  await page.reload();
  await page.getByRole('button', { name: /^Annonce et sondages/ }).click();
  const panel = page.getByRole('dialog', { name: 'Annonce' });
  await expect(panel.getByText('Sondage clos')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Voter' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Changer ma réponse' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Sondage' })).toHaveCount(0);
});

// ---- the bell and its settings (Web/header.js: insertBell; Web/preferences.js)

test('bell: a notification opens what it is about - the title in the library, the request in « Mes médias »', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  // The arrival's request (its poster is the notification's): in the library as Mad Max's item.
  const arrived = fx.record({ TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo', Status: 'Available', JellyfinItemId: 'movie-madmax',
    AvailableAt: fx.instant(Date.now() - 2 * 3_600_000) });
  const denied = mine.find((r) => r.Title === 'La Guerre des étoiles')!;
  await mock({ jellycrowd: jellycrowdMock({ mine: [arrived, ...mine], statuses, member: { notifications: mx.notifications(), polls: [mx.openPoll()] } }) });
  await seedSession(page);
  await page.addInitScript((id) => sessionStorage.setItem(`lokview.pollLater.${id}`, '1'), mx.openPoll().Id);
  await page.goto('/');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  const panel = page.getByRole('dialog', { name: 'Notifications' });

  await bell.click();
  await panel.getByRole('link', { name: 'Ouvrir « Le Comte de Monte-Cristo »' }).click();
  await expect(page).toHaveURL(/\/item\/movie-madmax$/);
  await expect(panel).toHaveCount(0);

  // A refusal: « Mes médias » (« Mes demandes » joined it on 22/10/2026), the denied ones unfolded, that request outlined
  // and on screen.
  await bell.click();
  await panel.getByRole('link', { name: 'Voir dans Mes médias : La Guerre des étoiles' }).click();
  await expect(page).toHaveURL(new RegExp(`/my-media\\?focus=${denied.Id}$`));
  const row = page.getByRole('list', { name: 'Tes demandes refusées' }).getByRole('listitem', { name: /^La Guerre des étoiles/ });
  await expect(row).toBeInViewport();
  await expect(row).toHaveCSS('border-top-width', '2px');
  await expect(page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: /^Joker/ })).toHaveCSS('border-top-width', '1px');
  await page.waitForTimeout(400);
  await shot(page, 'member-bell-focus');
  // On a phone too: the page opened at that size scrolls to the row (the old address leads there).
  await page.setViewportSize(PHONE);
  await page.goto(`/requests?focus=${denied.Id}`);
  await expect(row).toBeInViewport();
  await shot(page, 'member-bell-focus-phone');
  await page.setViewportSize(DESKTOP);
});

test('bell: the unread count, the list read when opened, a poll opened from it, one cleared, all cleared', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { notifications: mx.notifications(), polls: [mx.openPoll()] } });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  // The takeover was pushed back this session: the bell is the way to the poll.
  await page.addInitScript((id) => sessionStorage.setItem(`lokview.pollLater.${id}`, '1'), mx.openPoll().Id);
  await page.goto('/');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName('Notifications, 2 non lues');
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByText('« Le Comte de Monte-Cristo » est désormais disponible dans la bibliothèque.')).toBeVisible();
  await expect.poll(() => jc.member.posts.map((x) => x.path)).toContain('/Notifications/Mine/Read');
  await expect(bell).toHaveAccessibleName('Notifications');
  await shot(page, 'member-bell');
  await phoneShot(page, 'member-bell-phone');

  // A poll's notification opens the poll.
  await expect(panel.getByRole('link', { name: 'Voir dans Mes médias : La Guerre des étoiles' })).toBeVisible();
  await panel.getByRole('button', { name: 'Ouvrir le sondage : Sondage' }).click();
  await expect(page.getByRole('dialog', { name: 'Sondage' }).getByText('Quel film pour la soirée de samedi ?')).toBeVisible();
  await page.getByRole('dialog', { name: 'Sondage' }).getByRole('button', { name: 'Fermer' }).first().click();

  await bell.click();
  await panel.getByRole('button', { name: 'Effacer cette notification : La Guerre des étoiles' }).click();
  await expect(panel.getByText('La Guerre des étoiles')).toHaveCount(0);
  expect(jc.member.posts.at(-1)!.path).toBe(`/Notifications/Mine/Clear/${fx.guid('notif-Denied-La Guerre des étoiles')}`);
  await panel.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(panel.getByText('Aucune notification.')).toBeVisible();
  expect(jc.member.posts.at(-1)!.path).toBe('/Notifications/Mine/Clear');

  // The gear: the settings page.
  await panel.getByRole('button', { name: 'Réglages des notifications' }).click();
  await expect(page).toHaveURL(/\/settings\/notifications$/);
});

test('notification settings: locked without an e-mail, an address checked, what to be told, saved', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('group', { name: 'Compte' }).getByRole('link', { name: 'Notifications' }).click();
  await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();

  // No e-mail: the main switch is off and locked, the rest with it.
  const main = page.getByRole('switch', { name: 'M’envoyer des notifications' });
  await expect(main).toHaveAttribute('aria-checked', 'false');
  await expect(main).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Renseigne d’abord une adresse e-mail pour activer les notifications.')).toBeVisible();

  const email = page.getByRole('textbox', { name: 'Adresse e-mail' });
  await email.fill('alice@exemple');
  await expect(page.getByText('Cela ne ressemble pas à une adresse e-mail.')).toBeVisible();
  await email.fill('alice@exemple.fr');
  await expect(main).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('switch', { name: 'mes demandes sont approuvées, refusées ou échouent' }).click();
  await page.getByRole('switch', { name: 'un titre demandé avant sa sortie devient disponible' }).click();
  await page.getByRole('textbox', { name: 'Sujet ntfy' }).fill('alice-films');
  await shot(page, 'member-notification-settings');
  await phoneShot(page, 'member-notification-settings-phone');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({
    path: '/Notifications/Mine/Prefs',
    body: { Enabled: true, Email: 'alice@exemple.fr', NtfyTopic: 'alice-films', NotifyAvailableUnreleased: true, NotifyAvailableReleased: false, NotifyDecisions: true, NotifyQuotaExpiry: false },
  });
});

// ---- "À voir" (Api/WatchlistController.cs)

test('"À voir": added from a title\'s page, its Découvrir row and its page, taken out again', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { watchlist: [mx.watchEntry(fx.arcane, 3)] } });
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  const toggle = page.getByRole('button', { name: 'Ajouter à ta liste « À voir »' });
  await toggle.click();
  await expect(page.getByRole('button', { name: 'Retirer de ta liste « À voir »' })).toHaveAttribute('aria-pressed', 'true');
  expect(jc.member.posts.at(-1)).toEqual({ path: '/Watchlist', query: expect.anything(),
    body: { TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo', PosterPath: '/poster-1084736.jpg', ReleaseDate: '2024-06-28' } });

  // Découvrir: the member's list first; a title not requested makes no claim ("À demander").
  await page.goto('/discover');
  const row = page.getByRole('region', { name: 'À voir' });
  await expect(row.getByRole('link', { name: 'Le Comte de Monte-Cristo, 2024 · Film' })).toBeVisible();
  await expect(row.getByRole('link', { name: 'Arcane, 2021 · Série' })).toBeVisible();

  await page.getByRole('link', { name: 'À voir' }).first().click();
  await expect(page).toHaveURL(/\/watchlist$/);
  const list = page.getByRole('list', { name: 'Ta liste « À voir »' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await shot(page, 'member-watchlist');
  await phoneShot(page, 'member-watchlist-phone');

  await list.getByRole('link', { name: /^Le Comte de Monte-Cristo/ }).click();
  await page.getByRole('button', { name: 'Retirer de ta liste « À voir »' }).click();
  await expect(page.getByRole('button', { name: 'Ajouter à ta liste « À voir »' })).toBeVisible();
  expect(jc.member.posts.at(-1)!.path).toBe('/Watchlist/Remove');
  expect(jcCalls(rec, '/Watchlist').length).toBeGreaterThan(1);
});

// ---- reviews (Api/CommentsController.cs)

test('reviews on a title\'s page: the average, my review posted then deleted, anonymous unless the admin shows names', async ({ page, mock }) => {
  const jc = jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: true }), member: { reviews: { 'movie:1084736': mx.reviews() } } });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  const reviews = page.getByRole('region', { name: 'Avis' });
  await expect(reviews.getByText('7,5 sur 10 · 2 notes')).toBeVisible();
  const list = reviews.getByRole('list', { name: 'Avis des membres' });
  await expect(list.getByRole('listitem', { name: 'Anonyme, Note : 9 sur 10' })).toBeVisible();
  await expect(list.getByRole('listitem', { name: 'Bob, Note : 6 sur 10' })).toBeVisible();

  // « Donner mon avis » opens the form in a dialog.
  await reviews.getByRole('button', { name: 'Donner mon avis' }).click();
  const write = page.getByRole('dialog', { name: 'Ton avis sur « Le Comte de Monte-Cristo »' });
  await write.getByRole('button', { name: 'Publier l’avis' }).click();
  await expect(write.getByText('Choisis d’abord une note.')).toBeVisible();
  await write.getByRole('radio', { name: 'Noter 8 sur 10' }).click();
  await write.getByRole('textbox', { name: 'Ton commentaire' }).fill('  Superbe vengeance.  ');
  await write.getByRole('button', { name: 'Publier l’avis' }).click();
  await expect(write).toHaveCount(0);
  await expect(reviews.getByText('Ton avis est publié.')).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Comments', body: { MediaType: 'movie', TmdbId: 1084736, Title: 'Le Comte de Monte-Cristo', Text: 'Superbe vengeance.', Rating: 8 } });
  await expect(list.getByRole('listitem', { name: 'Toi, Note : 8 sur 10' })).toBeVisible();
  // Posting again updates it: the dialog starts from the member's review.
  await reviews.getByRole('button', { name: 'Modifier mon avis' }).click();
  await expect(write.getByRole('button', { name: 'Mettre à jour' })).toBeVisible();
  await expect(write.getByRole('textbox', { name: 'Ton commentaire' })).toHaveValue('Superbe vengeance.');
  await write.getByRole('button', { name: 'Annuler' }).click();
  await expect(write).toHaveCount(0);
  await reviews.scrollIntoViewIfNeeded();
  await shot(page, 'member-reviews');
  await phoneShot(page, 'member-reviews-phone');

  await list.getByRole('button', { name: 'Supprimer mon avis' }).click();
  await expect(reviews.getByText('Ton avis est supprimé.')).toBeVisible();
  expect(jc.member.posts.at(-1)!.path).toBe(`/Comments/${fx.guid('review-alice-movie:1084736')}/DeleteMine`);
  await expect(list.getByRole('listitem', { name: /^Toi/ })).toHaveCount(0);
});

test('reviews on a library title\'s page (its TMDB id), and none when off or for a child account', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: true }), member: { reviews: { 'movie:693134': mx.reviews({ mine: true }) } } }) });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  const reviews = page.getByRole('region', { name: 'Avis' });
  await expect(reviews.getByText('7,3 sur 10 · 3 notes')).toBeVisible();
  // The member's own review fills the form (its dialog).
  await reviews.getByRole('button', { name: 'Modifier mon avis' }).click();
  const write = page.getByRole('dialog', { name: 'Ton avis sur « Dune : Deuxième partie »' });
  await expect(write.getByRole('textbox', { name: 'Ton commentaire' })).toHaveValue('Un peu long, mais beau.');
  await expect(write.getByRole('radio', { name: 'Noter 6 sur 10' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(write).toHaveCount(0);
  // One answer for the header's average and the section.
  expect(jcCalls(rec, '/Comments/movie/693134').length).toBe(1);

  // Reviews off (the admin's choice): no section, nothing asked.
  const off = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: false }) }) });
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Avis' })).toHaveCount(0);
  expect(jcCalls(off, /^\/JellyCrowd\/Comments/)).toEqual([]);

  // A child account: no reviews either.
  const child = await mock({ jellycrowd: jellycrowdMock({ language: fx.languageSettings({ CommentsEnabled: true }), visibility: fx.visibilitySettings({ IsChild: true }) }) });
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
  await page.goto('/discover/movie/1084736');
  await expect(page.getByRole('heading', { name: 'Le Comte de Monte-Cristo' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('region', { name: 'Avis' })).toHaveCount(0);
  expect(jcCalls(child, /^\/JellyCrowd\/Comments/)).toEqual([]);
});

// ---- reports (Api/ReportsController.cs)

test('reports: about a title from its page, or general from the account menu', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/693134');
  // In the title's "…".
  await page.getByRole('button', { name: 'Plus d’actions pour « Dune : Deuxième partie »' }).click();
  await page.getByRole('menu', { name: 'Dune : Deuxième partie' }).getByRole('menuitem', { name: 'Signaler un problème' }).click();
  const dialog = page.getByRole('dialog', { name: 'Signaler un problème : Dune : Deuxième partie' });
  await expect(dialog.getByRole('radio', { name: 'Compte / accès' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(dialog.getByText('Décris le problème avant d’envoyer.')).toBeVisible();
  await dialog.getByRole('radio', { name: 'Sous-titres' }).click();
  await dialog.getByRole('textbox', { name: 'Ton message' }).fill('Les sous-titres français sont décalés.');
  await shot(page, 'member-report');
  await phoneShot(page, 'member-report-phone');
  await dialog.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(dialog.getByText('Merci, ton signalement est envoyé.')).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Reports', body: { MediaType: 'movie', TmdbId: 693134, Title: 'Dune : Deuxième partie', Message: 'Les sous-titres français sont décalés.', Type: 'subtitles' } });
  await dialog.getByRole('button', { name: 'Fermer' }).last().click();

  const menu = await openAccountMenu(page);
  await menu.getByRole('menuitem', { name: 'Signaler un problème' }).click();
  const general = page.getByRole('dialog', { name: 'Signaler un problème' });
  await general.getByRole('radio', { name: 'Compte / accès' }).click();
  await general.getByRole('textbox', { name: 'Ton message' }).fill('Je ne vois pas la bibliothèque Documentaires.');
  await general.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(general.getByText('Merci, ton signalement est envoyé.')).toBeVisible();
  expect(jc.member.posts.at(-1)!.body).toEqual({ Message: 'Je ne vois pas la bibliothèque Documentaires.', Type: 'account' });
});

// ---- calendar (Api/CatalogController.cs, Calendar)

test('calendar: the month, someone\'s request marked, a week, the filters', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  await seedSession(page);
  await page.goto('/discover');
  await page.getByRole('link', { name: 'Calendrier' }).first().click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(page.getByRole('heading', { name: 'Calendrier des sorties' })).toBeVisible();
  const month = jcCalls(rec, '/Catalog/Calendar')[0]!.url.searchParams;
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  expect(month.get('from')).toBe(`${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`);
  expect(month.get('language')).toBe('fr-FR');
  await expect(page.getByRole('link', { name: 'Gladiator II, Quelqu’un l’a demandé' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Arcane S3E1, Bienvenue à Piltover/ })).toHaveAttribute('href', '/discover/tv/94605');
  await shot(page, 'member-calendar');
  await phoneShot(page, 'member-calendar-phone');

  await page.getByRole('radio', { name: 'Semaine' }).click();
  await expect.poll(() => jcCalls(rec, '/Catalog/Calendar').length).toBe(2);
  const week = jcCalls(rec, '/Catalog/Calendar')[1]!.url.searchParams;
  expect((Date.parse(week.get('to')!) - Date.parse(week.get('from')!)) / 86_400_000).toBe(6);
  await expect(page.getByRole('link', { name: 'Gladiator II, Quelqu’un l’a demandé' })).toBeVisible();
  await phoneShot(page, 'member-calendar-week-phone');
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await expect.poll(() => jcCalls(rec, '/Catalog/Calendar').length).toBe(3);
  await page.getByLabel('Langue d’origine').selectOption('ja');
  await expect.poll(() => jcCalls(rec, '/Catalog/Calendar').at(-1)!.url.searchParams.get('originalLanguage')).toBe('ja');
});

// ---- "Mes médias" (Api/QuotaController.cs MyMedia; Api/RequestsController.cs)

test('"Mes médias": sizes and owners, an expiry renewed, a deletion asked then undone, a series by season', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  await sidebar(page).getByRole('link', { name: 'Mes médias', exact: true }).click();
  await expect(page).toHaveURL(/\/my-media$/);
  const list = page.getByRole('list', { name: 'Tes médias' });
  const dune = list.getByRole('listitem', { name: 'Dune : Deuxième partie' });
  await expect(dune.getByRole('img', { name: '14,2 Gio, 2,8 % de ton quota' })).toBeVisible();
  await expect(dune.getByText('Film · partagé avec 2 autres membres', { exact: true })).toBeVisible();
  await expect(dune.getByText(/^Expire dans 12 j [45] h$/)).toBeVisible();
  const amelie = list.getByRole('listitem', { name: 'Le Fabuleux Destin d’Amélie Poulain' });
  await expect(amelie.getByText(/^Suppression dans 2[23] h \d+ min$/)).toBeVisible();
  await page.getByRole('button', { name: 'Afficher les saisons · The Bear' }).click();
  await page.getByRole('button', { name: 'Afficher les épisodes · Saison 2' }).click();
  await expect(list.getByText('Épisode 2')).toBeVisible();
  await shot(page, 'member-my-media');
  await phoneShot(page, 'member-my-media-phone');

  // Renew: the claim again (Requests/Claim), from the row's button.
  await dune.getByRole('button', { name: 'Conserver (renouveler) · Dune : Deuxième partie' }).click();
  await expect.poll(() => jc.member.posts.at(-1)?.path).toBe('/Requests/Claim');
  expect(jc.member.posts.at(-1)!.body).toMatchObject({ TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', Season: null });
  await expect(page.getByText('« Dune : Deuxième partie » est renouvelé.')).toBeVisible();

  // A deletion is asked after a confirmation; "Conserver" undoes it.
  await dune.getByRole('button', { name: 'Demander la suppression · Dune : Deuxième partie' }).click();
  const confirm = page.getByRole('dialog', { name: 'Demander la suppression' });
  await expect(confirm.getByText(/« Dune : Deuxième partie » sera supprimé/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Demander la suppression' }).click();
  await expect(dune.getByText(/^Suppression dans 2[34] h/)).toBeVisible();
  expect(jc.member.posts.at(-1)!.path).toBe(`/Requests/${fx.guid('own-dune')}/RequestDeletion`);
  await amelie.getByRole('button', { name: 'Conserver · Le Fabuleux Destin d’Amélie Poulain' }).click();
  await expect(amelie.getByText(/^Suppression dans/)).toHaveCount(0);
  expect(jc.member.posts.at(-1)!.path).toBe(`/Requests/${fx.guid('own-amelie')}/CancelDeletion`);
  await expect(amelie.getByRole('button', { name: 'Demander la suppression · Le Fabuleux Destin d’Amélie Poulain' })).toBeVisible();

  // A whole season at once (its episodes too).
  await page.getByRole('button', { name: 'Supprimer la saison · The Bear · Saison 2' }).click();
  await page.getByRole('dialog', { name: 'Demander la suppression' }).getByRole('button', { name: 'Demander la suppression' }).click();
  await expect.poll(() => jc.member.posts.slice(-2).map((x) => x.path).sort()).toEqual(
    [`/Requests/${fx.guid('own-bear-s2e1')}/RequestDeletion`, `/Requests/${fx.guid('own-bear-s2e2')}/RequestDeletion`].sort());
});

test('"Mes médias": too late to undo a deletion (409) is said', async ({ page, mock }) => {
  const jc = jellycrowdMock({ member: { answer: (path) => (path.endsWith('/CancelDeletion') ? { status: 409, body: 'Too late to cancel - the deletion is imminent.' } : undefined) } });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/my-media');
  await page.getByRole('button', { name: 'Conserver · Le Fabuleux Destin d’Amélie Poulain' }).click();
  await expect(page.getByText('Trop tard pour annuler : la suppression est imminente.')).toBeVisible();
});

// ---- "Mon activité" (Api/StatsController.cs Me, Api/HistoryController.cs)

test('"Mon activité": the overview and its period, the history searched, an entry removed, hidden, cleared', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/');
  await sidebar(page).getByRole('link', { name: 'Mon activité' }).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByText('46 h', { exact: true })).toBeVisible();
  await expect(page.getByText('Classement (temps de visionnage) : 3ᵉ sur 12')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Mes films les plus vus' }).getByRole('link', { name: 'Dune : Deuxième partie' })).toHaveAttribute('href', '/item/movie-dune');
  await expect(page.getByRole('img', { name: /^Activité dans le temps : \d+ h$/ })).toBeVisible();
  expect(jcCalls(rec, '/Stats/Me')[0]!.url.searchParams.get('windowDays')).toBe('30');
  await shot(page, 'member-activity');
  await phoneShot(page, 'member-activity-phone');
  await page.getByRole('radio', { name: '7 j' }).click();
  await expect.poll(() => jcCalls(rec, '/Stats/Me').at(-1)!.url.searchParams.get('windowDays')).toBe('7');

  await page.getByRole('radio', { name: 'Historique' }).click();
  const list = page.getByRole('list', { name: 'Ton historique' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list.getByRole('listitem', { name: 'Severance · S1E3 · En perspective' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Rechercher dans l’historique' }).fill('mad');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Rechercher dans l’historique' }).fill('');
  await shot(page, 'member-history');
  await phoneShot(page, 'member-history-phone');
  await list.getByRole('button', { name: 'Retirer de l’historique : Dune : Deuxième partie' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  expect(jc.member.posts.at(-1)!.path).toMatch(/^\/History\/Mine\/[0-9a-f]{32}\/Delete$/);

  await page.getByRole('button', { name: 'Tout effacer' }).click();
  const confirm = page.getByRole('dialog', { name: 'Effacer l’historique' });
  await confirm.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('button', { name: 'Tout effacer' }).click();
  await page.getByRole('dialog', { name: 'Effacer l’historique' }).getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.getByText('2 entrées effacées.')).toBeVisible();
  await expect(page.getByText('Rien de visionné pour l’instant.')).toBeVisible();

  await page.getByRole('button', { name: 'Masquer' }).click();
  await expect(page.getByText('Ton historique est masqué.', { exact: false })).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/History/Mine/Hidden' });
  expect(jc.member.posts.at(-1)!.query.get('hidden')).toBe('true');
});

// ---- requests: cancel, retry (Api/RequestsController.cs; Web/requests.js)

/** A request card's buttons in its corner (a « … » until 01/11/2026): their names, without the card's; `press` one. */
async function cardActions(page: Page, card: string) {
  const item = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' }).getByRole('listitem', { name: card, exact: true });
  await expect(item).toBeVisible();
  const names = await item.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  return {
    names: names.map((n) => (n ?? '').replace(` · ${card}`, '')),
    press: (name: string) => item.getByRole('button', { name: `${name} · ${card}`, exact: true }).click(),
  };
}

test('« En cours »: cancel after a confirmation (a season\'s card cancels all of it); no retry unless allowed', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  const jc = jellycrowdMock({ mine, statuses });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/my-media');
  const list = page.getByRole('list', { name: 'Tes demandes pas encore arrivées' });
  const batman = list.getByRole('listitem', { name: 'The Batman (2022)' });
  // Not allowed by the admin (AllowUserRetrySearch off): no retry anywhere.
  let open = await cardActions(page, 'Matrix (1999)');
  expect(open.names).toEqual(['Annuler la demande']);
  // Denied: nothing to cancel (no button).
  await page.getByRole('button', { name: '1 demande refusée' }).click();
  await expect(page.getByRole('list', { name: 'Tes demandes refusées' }).getByRole('button')).toHaveCount(0);
  open = await cardActions(page, 'The Batman (2022)');
  await open.press('Annuler la demande');
  const confirm = page.getByRole('dialog', { name: 'Annuler la demande' });
  await expect(confirm.getByText('Annuler « The Batman (2022) » ?', { exact: false })).toBeVisible();
  await shot(page, 'member-request-cancel');
  await phoneShot(page, 'member-request-cancel-phone');
  await confirm.getByRole('button', { name: 'Garder' }).click();
  await expect(batman).toBeVisible();
  open = await cardActions(page, 'The Batman (2022)');
  await open.press('Annuler la demande');
  await page.getByRole('dialog', { name: 'Annuler la demande' }).getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page.getByText('Demande annulée.')).toBeVisible();
  await expect(batman).toHaveCount(0);

  // A season asked episode by episode: its still active episodes go together.
  const arcane = (await list.getByRole('listitem', { name: /^Arcane \(\d{4}\) · Saison 2$/ }).getAttribute('aria-label'))!;
  open = await cardActions(page, arcane);
  await open.press('Annuler les demandes de cette saison');
  await page.getByRole('dialog', { name: 'Annuler la demande' }).getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page.getByText('Demande annulée.')).toBeVisible();
  const cancelled = jc.member.posts.filter((x) => x.path.endsWith('/Cancel')).map((x) => x.path);
  expect(cancelled).toHaveLength(3);
});

test('« En cours »: "Relancer la recherche" when the admin allows it', async ({ page, mock }) => {
  const { mine, statuses } = fx.everyStatus();
  const jc = jellycrowdMock({ mine, statuses, language: fx.languageSettings({ AllowUserRetrySearch: true }) });
  const rec = await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/my-media');
  const open = await cardActions(page, 'Matrix (1999)');
  expect(open.names).toEqual(['Relancer la recherche', 'Annuler la demande']);
  await open.press('Relancer la recherche');
  await expect(page.getByText('La recherche est relancée.')).toBeVisible();
  expect(rec.jellycrowd.filter((c) => c.path.endsWith('/Retry')).map((c) => c.path)).toEqual([`/JellyCrowd/Requests/${mine.find((r) => r.TmdbId === 15)!.Id}/Retry`]);
  // Pending ones cannot be retried.
  expect((await cardActions(page, 'The Batman (2022)')).names).toEqual(['Annuler la demande']);
});

// ---- the request dialog's extras (Web/catalog.js: the desired date, the saga, "Demander au nom de")

test('request dialog: a desired date, the whole saga after its list', async ({ page, mock }) => {
  const jc = jellycrowdMock({ mine: [] });
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/558449');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = page.getByRole('dialog', { name: 'Demander « Gladiator II »' });
  // A later day: sent as that day ("yyyy-MM-dd"); today means now (null), as before.
  const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await d.getByLabel('Date souhaitée').fill(later);
  await d.getByRole('button', { name: 'Demander ce film' }).click();
  await expect.poll(() => jc.created.length).toBe(1);
  expect(jc.created[0]).toMatchObject({ TmdbId: 558449, DesiredAt: later });

  // The saga: its films first, then a confirmation; each sent now (no desired date: catalog.js).
  await d.getByRole('button', { name: 'Demander toute la saga' }).click();
  const saga = d.getByRole('group', { name: 'Films de cette saga' });
  await expect(saga.getByText('Gladiator (2000)')).toBeVisible();
  await shot(page, 'member-request-saga');
  await phoneShot(page, 'member-request-saga-phone');
  await saga.getByRole('button', { name: 'Demander ces 2 films' }).click();
  await expect(saga.getByText('2 films demandés.')).toBeVisible();
  expect(jc.created.slice(1).map((b) => [b.TmdbId, b.DesiredAt])).toEqual([[98, null], [558449, null]]);
});

test('request dialog for an administrator: "Demander au nom de" a member (Requests/ForUser)', async ({ page, mock }) => {
  const jc = jellycrowdMock({ mine: [], visibility: fx.visibilitySettings({ IsAdmin: true }) });
  await mock({ jellycrowd: jc, admin: true });
  await seedSession(page, { isAdmin: true });
  await page.goto('/discover/movie/1084736');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = page.getByRole('dialog', { name: 'Demander « Le Comte de Monte-Cristo »' });
  const actAs = d.getByLabel('Demander au nom de');
  await expect(actAs.locator('option')).toHaveText(['Moi-même', 'Bob', 'Chloé', 'Djamel', 'Emma']);
  await actAs.selectOption({ label: 'Chloé' });
  // On behalf of a member: no desired date (the server schedules it).
  await expect(d.getByLabel('Date souhaitée')).toHaveCount(0);
  await shot(page, 'member-request-for-user');
  await phoneShot(page, 'member-request-for-user-phone');
  await d.getByRole('button', { name: 'Demander ce film' }).click();
  await expect(d.getByText('C’est demandé et approuvé', { exact: false })).toBeVisible();
  expect(jc.created).toEqual([]);
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Requests/ForUser', body: { UserId: 'c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4c4', TmdbId: 1084736, MediaType: 'movie', Season: null } });
  expect(jc.member.posts.at(-1)!.body).not.toHaveProperty('DesiredAt');

  // The bar of an administrator on a phone: every section, the announcement and the bell still fit.
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Annonce et sondages/ })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 760 });
  await expect(page.getByRole('button', { name: 'Ton compte (Alice)' })).toBeInViewport({ ratio: 1 });
  await shot(page, 'member-topbar-admin-phone');
  await page.setViewportSize(DESKTOP);
});

test('a member gets no "Demander au nom de"', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({ mine: [] }) });
  await seedSession(page);
  await page.goto('/discover/movie/1084736');
  await page.getByRole('button', { name: /Demander$/ }).click();
  const d = page.getByRole('dialog', { name: 'Demander « Le Comte de Monte-Cristo »' });
  await expect(d.getByLabel('Date souhaitée')).toBeVisible();
  await expect(d.getByLabel('Demander au nom de')).toHaveCount(0);
  expect(rec.jellyfin.filter((c) => c.url.pathname === '/Users')).toEqual([]);
});

// ---- "Ajouter à mes médias" (Web/catalog.js; Web/header.js buildDetailClaim)

test('"Ajouter à mes médias": a film from its catalogue page, a series and a season from the library pages', async ({ page, mock }) => {
  const jc = jellycrowdMock();
  await mock({ jellycrowd: jc });
  await seedSession(page);
  await page.goto('/discover/movie/693134');
  // It asks first, saying what it means.
  await page.getByRole('button', { name: 'Ajouter à mes médias' }).click();
  const confirm = page.getByRole('dialog', { name: 'Ajouter à tes médias ?' });
  await expect(confirm.getByText('Ce titre déjà disponible sera ajouté à tes médias', { exact: false })).toBeVisible();
  await expect(confirm.getByText('« Dune : Deuxième partie »')).toBeVisible();
  await confirm.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText('Ajouté à tes médias', { exact: true })).toBeVisible();
  await expect(confirm).toHaveCount(0);
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Requests/Claim', body: { TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', Season: null } });
  await expect(page.getByRole('button', { name: 'Dans tes médias' })).toBeVisible();
  await shot(page, 'member-claim-title');
  await phoneShot(page, 'member-claim-title-phone');

  // A series: the whole of it, or one season (its tab's "…"). Owning a season covers the series' claim, as on JellyCrowd.
  await page.goto('/item/series-severance');
  await expect(page.getByRole('button', { name: 'Ajouter à mes médias' })).toBeVisible();
  await page.getByRole('tab', { name: 'Saison 2' }).click();
  await page.getByRole('button', { name: 'Options de « Saison 2 »' }).click();
  await page.getByRole('menuitem', { name: 'Ajouter la saison 2 à mes médias' }).click();
  await page.getByRole('dialog', { name: 'Ajouter la saison 2 à tes médias ?' }).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText('Ajouté à tes médias', { exact: true })).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Requests/Claim', body: { TmdbId: 95396, MediaType: 'tv', Title: 'Severance', Season: 2 } });
  await expect(page.getByRole('button', { name: 'Ajouter à mes médias' })).toHaveCount(0);
  await shot(page, 'member-claim-item');
  await phoneShot(page, 'member-claim-item-phone');
  // Another season is still offered.
  await page.getByRole('tab', { name: 'Saison 1' }).click();
  await page.getByRole('button', { name: 'Options de « Saison 1 »' }).click();
  await page.getByRole('menuitem', { name: 'Ajouter la saison 1 à mes médias' }).click();
  await page.getByRole('dialog', { name: 'Ajouter la saison 1 à tes médias ?' }).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect.poll(() => jc.member.posts.at(-1)?.body).toMatchObject({ TmdbId: 95396, MediaType: 'tv', Season: 1 });

  // The whole series, on a page where nothing of it is owned yet: then its seasons are covered.
  await page.goto('/item/series-bear');
  await page.getByRole('button', { name: 'Ajouter à mes médias' }).click();
  await page.getByRole('dialog', { name: 'Ajouter à tes médias ?' }).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(page.getByText('Ajouté à tes médias', { exact: true })).toBeVisible();
  expect(jc.member.posts.at(-1)).toMatchObject({ path: '/Requests/Claim', body: { TmdbId: 136315, MediaType: 'tv', Title: 'The Bear', Season: null } });
});

test('"Ajouter à mes médias": not offered when owned, refused when the quota is full', async ({ page, mock }) => {
  const owned = fx.record({ TmdbId: 693134, MediaType: 'movie', Title: 'Dune : Deuxième partie', Status: 'Available' });
  await mock({ jellycrowd: jellycrowdMock({ mine: [owned], quota: fx.quota({ UsedBytes: 500 * 1024 ** 3 }) }) });
  await seedSession(page);
  await page.goto('/item/movie-dune');
  await expect(page.getByRole('heading', { name: 'Dune : Deuxième partie' })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByRole('button', { name: 'Ajouter à mes médias' })).toHaveCount(0);
  await page.goto('/item/series-severance');
  await expect(page.getByRole('button', { name: 'Ajouter à mes médias' })).toBeDisabled();
  await expect(page.getByText('Quota plein : libère de l’espace dans tes médias avant d’ajouter ce titre.').first()).toBeVisible();
});

// ---- the guide: ViewLok's own since 21/10/2026, e2e/guide.spec.ts.

// ---- visibility: the catalogue hidden from the member, JellyCrowd absent

test('catalogue hidden: no bell, no announcement, no member pages, nothing asked of the member\'s controllers', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock({
    language: fx.languageSettings({ Hidden: true, GuideEnabled: true }),
    visibility: fx.visibilitySettings({ Visible: false, AnnouncementText: 'Pour toi' }),
    member: { polls: [mx.openPoll()], notifications: mx.notifications() },
  }) });
  await seedSession(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reprendre' })).toBeVisible();
  await expect.poll(() => jcCalls(rec, '/Settings/Visibility').length).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await expect(page.getByRole('button', { name: /^Notifications/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Annonce/ })).toHaveCount(0);
  for (const name of ['Mes médias', 'À voir', 'Calendrier', 'Mon activité']) {
    await expect(sidebar(page).getByRole('link', { name })).toHaveCount(0);
  }
  const menu = await openAccountMenu(page);
  await expect(menu.getByRole('menuitem', { name: `Se déconnecter de ${brand.name}`, exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Signaler un problème' })).toHaveCount(0);
  // The guide is ViewLok's own (21/10/2026): offered with the catalogue hidden too, its tabs without the catalogue's.
  await expect(menu.getByRole('menuitem', { name: 'Guide' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Nor the notification settings among "Réglages".
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notifications' })).toHaveCount(0);
  await page.goto('/calendar');
  await expect(page.getByText('Le catalogue des demandes n’est pas ouvert à ton compte.')).toBeVisible();
  expect(catalogueCalls(rec, /^\/JellyCrowd\/(Notifications|Polls|Watchlist|Catalog|Quota|History|Stats)/)).toEqual([]);
});

test('JellyCrowd absent: the member pages say so, the bar stays as it was', async ({ page, mock }) => {
  await mock({ jellycrowd: jellycrowdMock({ down: 'absent' }) });
  await seedSession(page);
  await page.goto('/my-media');
  await expect(page.getByText('Le catalogue des demandes ne répond pas pour le moment.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Notifications/ })).toHaveCount(0);
});
