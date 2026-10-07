// The server's messages (lib/serverSocket.ts, lib/serverMessages.ts, ui/ServerMessageCard.tsx, 01/11/2026): signed in,
// the app says Jellyfin it shows messages (DisplayMessage, nothing it could be driven with) and keeps its socket; the server's dashboard's
// « Le serveur redémarre… » comes as a DisplayMessage and shows as a card at the top of the page, and of the player, for
// its time or until closed; the socket dropped (the server restarting) comes back by itself. Dark and light, a computer
// and a phone: e2e/screenshots/server-message-*.png.

import { expect, type Page } from '@playwright/test';
import { displayPreferencesMock } from './display-preferences-mocks';
import { shot, test } from './harness';
import { seedSession, type Recorded } from './mocks';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const HEADER = 'Redémarrage du serveur';
const TEXT = 'Le serveur redémarre dans 2 min pour des mises à jour. Coupure de quelques minutes : ta lecture reprendra où tu en étais.';

/** Jellyfin's DisplayMessage on the app's socket, as POST /Sessions/{id}/Message sends it (SessionManager.SendMessageCommand). */
async function announce(rec: Recorded, args: Record<string, string>) {
  await expect.poll(() => rec.jellyfinSocket.socket !== null, { message: 'the app opened its socket' }).toBe(true);
  rec.jellyfinSocket.socket!.send(JSON.stringify({ MessageType: 'GeneralCommand', Data: { Name: 'DisplayMessage', Arguments: args } }));
}

const card = (page: Page) => page.getByRole('alert', { name: 'Message du serveur' });

for (const theme of ['dark', 'light'] as const) {
  test(`${theme}: what the app can do said to Jellyfin; the server's announcement at the top of a page and of the player; closed`, async ({ page, mock }) => {
    await page.setViewportSize(DESKTOP);
    const rec = await mock(theme === 'light' ? { displayPreferences: displayPreferencesMock({ theme: { preset: 'light' } }) } : {});
    await seedSession(page);
    await page.goto('/');

    // Messages, and nothing that would make it a player others drive.
    await expect.poll(() => rec.jellyfinSocket.capabilities).toEqual([
      { PlayableMediaTypes: [], SupportedCommands: ['DisplayMessage'], SupportsMediaControl: false, SupportsPersistentIdentifier: true },
    ]);
    await announce(rec, { Header: HEADER, Text: TEXT, TimeoutMs: '120000' });
    await expect(card(page)).toBeVisible();
    await expect(card(page)).toContainText(HEADER);
    await expect(card(page)).toContainText(TEXT);
    await page.waitForTimeout(300);
    await shot(page, `server-message-${theme}`);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(300);
    await shot(page, `server-message-${theme}-phone`);

    // Closed by hand.
    await card(page).getByRole('button', { name: 'Fermer le message' }).click();
    await expect(card(page)).toHaveCount(0);

    // In the player, over the video: its controls stay free.
    await page.setViewportSize(DESKTOP);
    await page.goto('/player/movie-madmax');
    await expect(page.getByRole('region', { name: 'Lecteur vidéo' })).toBeVisible();
    await announce(rec, { Header: HEADER, Text: 'Le serveur redémarre dans 10 secondes.', TimeoutMs: '60000' });
    await expect(card(page)).toBeVisible();
    await page.mouse.move(700, 500);
    await page.waitForTimeout(400);
    await shot(page, `server-message-player-${theme}`);
    const box = (await card(page).boundingBox())!;
    const bar = (await page.getByRole('button', { name: 'Plein écran' }).boundingBox())!;
    expect(box.y + box.height).toBeLessThan(bar.y);
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(300);
    await shot(page, `server-message-player-${theme}-phone`);
  });
}

test('for its time: gone by itself; none given, it stays; a dropped socket comes back and still brings them', async ({ page, mock }) => {
  const rec = await mock();
  await seedSession(page);
  await page.goto('/');
  await announce(rec, { Header: 'Coupure', Text: 'Tout de suite.', TimeoutMs: '1500' });
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0, { timeout: 4000 });

  // The server restarts: the socket drops, the app opens another by itself.
  const first = rec.jellyfinSocket.socket!;
  await first.close();
  await expect.poll(() => rec.jellyfinSocket.socket !== first, { timeout: 5000 }).toBe(true);
  // An administrator's word with no time: it stays until closed; no header, the text alone.
  await announce(rec, { Header: '', Text: 'Bonne soirée à tous !' });
  await expect(card(page)).toContainText('Bonne soirée à tous !');
  await expect(card(page)).not.toContainText('Coupure');
  await page.waitForTimeout(2000);
  await expect(card(page)).toBeVisible();
});
