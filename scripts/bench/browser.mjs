// The browser half of the bench (bench.py): ViewLok's web app, served by its image, against the bench's real Jellyfin, as
// a member then as an administrator. In French, as the app's own end-to-end tests read it. Each step goes on when one
// fails, with a screenshot; the page's errors, the console's and every answer of 500 or more are noted. Prints one JSON
// line for bench.py to judge: { steps: { "<who>: <step>": true | "<why not>" }, errors: [], console: [] }.
//
// Env: BASE (ViewLok, as the browser reaches it), ITEM (the film in the library, its Jellyfin id), TORRENT (a torrent's
// name the site's client has), USERS (a file: { member: { name, password }, admin: { … } }), OUT (screenshots).

import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const { BASE, ITEM, TORRENT, OUT } = process.env;
const USERS = JSON.parse(readFileSync(process.env.USERS, 'utf8'));
mkdirSync(OUT, { recursive: true });
const result = { steps: {}, errors: [], console: [] };
const browser = await chromium.launch();

async function as(who, run) {
  const context = await browser.newContext({ locale: 'fr-FR', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on('pageerror', (e) => result.errors.push(`${who}: page error: ${String(e.message).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') result.console.push(`${who}: ${m.text().slice(0, 300)}`); });
  page.on('response', (r) => { if (r.status() >= 500) result.errors.push(`${who}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  try {
    await run(page, who);
  } finally {
    await context.close();
  }
}

async function step(who, name, page, fn) {
  try {
    await fn();
    result.steps[`${who}: ${name}`] = true;
  } catch (e) {
    result.steps[`${who}: ${name}`] = String(e?.message ?? e).split('\n')[0].slice(0, 300);
  }
  await page.screenshot({ path: `${OUT}/${who}-${name.replace(/[^a-z0-9]+/gi, '-')}.png` }).catch(() => {});
}

async function signIn(page, user) {
  await page.waitForURL(/\/login/);
  await page.getByRole('textbox', { name: 'Nom d’utilisateur' }).fill(user.name);
  await page.getByLabel('Mot de passe', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Se connecter$/ }).click();
}

/** Waits until a video (`selector`) plays past `seconds`, pressing « Lecture » in `scope` if the browser wants a gesture. */
async function playing(page, seconds, { selector = 'video', scope = page } = {}) {
  const deadline = Date.now() + 45_000;
  for (;;) {
    const at = await page.evaluate((css) => { const v = document.querySelector(css); return v && !v.paused ? v.currentTime : -1; }, selector);
    if (at > seconds) return at;
    if (Date.now() > deadline) throw new Error(`the video did not play past ${seconds} s (at ${at})`);
    const play = scope.getByRole('button', { name: 'Lecture', exact: true });
    if (at < 0 && await play.count()) await play.first().click().catch(() => {});
    await page.waitForTimeout(500);
  }
}

await as('member', async (page, who) => {
  await step(who, 'signed in from a film\'s page, back on it', page, async () => {
    await page.goto(`${BASE}/item/${ITEM}`);
    await signIn(page, USERS.member);
    await page.waitForURL(new RegExp(`/item/${ITEM}$`));
    await page.getByRole('heading', { name: 'Inception' }).first().waitFor();
  });
  await step(who, 'the intro first', page, async () => {
    await page.getByRole('button', { name: 'Lecture', exact: true }).first().click();
    await page.waitForURL(new RegExp(`/player/${ITEM}$`));
    const stage = page.getByRole('region', { name: 'Intro avant la vidéo' });
    await stage.waitFor();
    // Its own video, played: one the browser cannot play is passed at once (IntroStage.tsx).
    await playing(page, 0.2, { selector: '[aria-label="Intro avant la vidéo"] video', scope: stage });
    await stage.waitFor({ state: 'detached' });
  });
  await step(who, 'then the film, from Jellyfin', page, async () => {
    await playing(page, 3);
  });
  await step(who, 'back to its page', page, async () => {
    await page.mouse.move(640, 400);
    await page.getByRole('button', { name: 'Retour' }).first().click();
    await page.waitForURL(new RegExp(`/item/${ITEM}$`));
  });
  await step(who, 'their requests', page, async () => {
    await page.goto(`${BASE}/requests`);
    await page.getByText('Inception').first().waitFor();
    await page.getByText('Severance').first().waitFor();
  });
  await step(who, 'a title of the catalogue', page, async () => {
    await page.goto(`${BASE}/discover/movie/862`);
    await page.getByRole('heading', { name: 'Toy Story' }).first().waitFor();
  });
});

await as('admin', async (page, who) => {
  await step(who, 'signed in to the settings', page, async () => {
    await page.goto(`${BASE}/admin/settings/general`);
    await signIn(page, USERS.admin);
    await page.waitForURL(/\/admin\/settings\/general$/);
    await page.getByRole('region', { name: 'Enregistrement des réglages' }).waitFor();
  });
  await step(who, 'the intros\' videos', page, async () => {
    await page.goto(`${BASE}/admin/settings/appearance`);
    await page.getByRole('group', { name: 'Vidéos (1 sur 10)' }).waitFor();
  });
  await step(who, 'the torrents', page, async () => {
    await page.goto(`${BASE}/admin/requests/torrents`);
    await page.getByText(TORRENT).first().waitFor();
  });
  await step(who, 'the users', page, async () => {
    await page.goto(`${BASE}/admin/users`);
    await page.getByText(USERS.member.name).first().waitFor();
  });
});

await browser.close();
console.log(JSON.stringify(result));
