// The first launch of an app that fixes no server (brand.js): the address asked, a wrong one said, the right one kept
// for the next launch; the server away; another server asked from the site. From the source, in this machine's own
// Electron, against a server of the test's own; Playwright is the app's (app/node_modules). Screenshots in $OUT.
//   node test/setup.mjs

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const { _electron: electron } = createRequire(path.join(here, '../app/package.json'))('@playwright/test');
const executablePath = createRequire(path.join(here, 'package.json'))('electron');
const OUT = process.env.OUT || path.join(here, 'test-out');
mkdirSync(OUT, { recursive: true });
const data = mkdtempSync(path.join(os.tmpdir(), 'desktop-setup-'));

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'OK' : 'KO'}  ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures.push(name);
};

/** A server saying what it is (or not), its site one line. */
const serve = (name, port = 0, known = true) => new Promise((resolve) => {
  const s = http.createServer((req, res) => {
    const api = req.url === '/lokview-api/server';
    res.writeHead(api && !known ? 404 : 200, { 'content-type': api ? 'application/json' : 'text/html; charset=utf-8' });
    res.end(api ? JSON.stringify({ JellyfinId: 'x', Version: '1.0.0' }) : `<!doctype html><title>${name}</title><h1>${name}</h1>`);
  });
  s.listen(port, '127.0.0.1', () => resolve({ port: s.address().port, close: () => new Promise((done) => { s.closeAllConnections(); s.close(done); }) }));
});

const launch = async () => {
  const app = await electron.launch({ executablePath, args: ['--no-sandbox', '--lang=fr', `--user-data-dir=${data}`, here], env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' } });
  // Never the real app's folder, on a machine that has it. Real paths: on a Mac the temporary folder's /var is
  // /private/var, which Electron gives.
  const folder = await app.evaluate(({ app: a }) => a.getPath('userData'));
  if (realpathSync(folder) !== realpathSync(data)) {
    await app.close();
    throw new Error(`its data would go to ${folder}`);
  }
  return { app, win: await app.firstWindow() };
};
const reaches = (win, url) => win.waitForURL(url, { timeout: 15_000 }).then(() => true, () => false);
const shown = (win, name) => win.getByRole('heading', { name }).waitFor({ timeout: 15_000 }).then(() => true, () => false);

const one = await serve('Premier');
const other = await serve('Autre site', 0, false);
const two = await serve('Second');
let running;
try {
  console.log('== the first launch');
  running = await launch();
  let { win } = running;
  check('the address asked', await reaches(win, /setup\.html/), win.url().split('?')[0]);
  const address = win.getByRole('textbox');
  const go = win.locator('#go');
  check('no server to go back to', !(await win.locator('#keep').isVisible()));
  await win.screenshot({ path: path.join(OUT, 'setup.png') });
  await address.fill(`127.0.0.1:${other.port}`);
  await go.click();
  await win.locator('#error:not(:empty)').waitFor({ timeout: 25_000 }).catch(() => {});
  check('another site: said, the screen stays', /setup\.html/.test(win.url()) && (await win.locator('#error').textContent()) !== '');
  await win.screenshot({ path: path.join(OUT, 'setup-error.png') });
  await address.fill(`127.0.0.1:${one.port}/login`);
  await address.press('Enter');
  check('the right one: its site opens', (await reaches(win, `http://127.0.0.1:${one.port}/`)) && (await shown(win, 'Premier')), win.url());
  await running.app.close();

  console.log('== the next launch');
  running = await launch();
  win = running.win;
  check('its site at once', await reaches(win, `http://127.0.0.1:${one.port}/`), win.url());

  console.log('== another server');
  await win.evaluate(() => window.lokviewDesktop.changeServer());
  check('asked from the site: the screen, with the server there was', (await reaches(win, /setup\.html/)) && (await win.getByRole('textbox').inputValue()).includes(String(one.port)));
  await win.locator('#keep').click();
  check('kept after all: its site again', await reaches(win, `http://127.0.0.1:${one.port}/`), win.url());
  check('the site cannot give a server itself', (await win.evaluate((url) => window.lokviewDesktop.giveServer(url), `http://127.0.0.1:${two.port}`)) === null);

  console.log('== the server away');
  await one.close();
  await win.evaluate(() => { location.href = '/search'; });
  // The address read in the page itself: on a Mac, Playwright kept the site's for the window after the failed load,
  // though the app's page showed, its button there (screenshot of 29/12/2026).
  const here = () => win.evaluate(() => location.href).catch(() => '');
  const since = Date.now();
  let away = false;
  while (!away && Date.now() - since < 30_000) {
    away = /offline\.html/.test(await here()) && (await win.locator('#change').isVisible().catch(() => false));
    if (!away) await new Promise((done) => setTimeout(done, 250));
  }
  const took = Math.round((Date.now() - since) / 1000);
  check('said, with another server to choose', away && took <= 15, `${(await here()).split('?')[0]}, ${away ? `after ${took} s` : 'not in 30 s'}`);
  await win.screenshot({ path: path.join(OUT, 'setup-away.png') });
  await win.locator('#change').click();
  await reaches(win, /setup\.html/);
  await win.getByRole('textbox').fill(`http://127.0.0.1:${two.port}`);
  await win.locator('#go').click();
  check('another one given: its site opens', (await reaches(win, `http://127.0.0.1:${two.port}/`)) && (await shown(win, 'Second')), win.url());
} finally {
  await running?.app.close().catch(() => {});
  await Promise.all([other.close(), two.close()]);
  rmSync(data, { recursive: true, force: true });
}
console.log(`== ${failures.length} failure(s)${failures.length ? `: ${failures.join('; ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
