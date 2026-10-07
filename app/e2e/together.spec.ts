// « Regarder ensemble » (lib/playback/together.ts, ui/player/useTogether.ts) in the web player, against a SyncPlay
// server played here as Jellyfin 12.1 behaves (spikes/regarder-ensemble): its requests (GetUtcTime, SyncPlay/…) and its
// socket (Playwright's routeWebSocket). A group made from the title's page: the video waits, then plays at the server's
// time; a pause is asked of the group, done when it orders it; a friend invited, another joining; leaving: alone again.
// A friend's invitation from the bell joins their group.

import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import { shot, test } from './harness';
import { jellycrowdMock } from './jellycrowd-mocks';
import { seedSession } from './mocks';

const GROUP = 'c1490284900049ce89c1b3b2a9470cf8';
const TICKS = 10_000_000;

const video = <T,>(page: Page, fn: (v: HTMLVideoElement) => T) => page.locator('video').last().evaluate(fn);

/** Jellyfin's SyncPlay as the spike saw it: GroupJoined after New, PlayQueue after SetNewQueue, Unpause once Ready. */
async function syncPlayServer(page: Page, o: { unpauseInMs?: number } = {}) {
  const sp = { calls: [] as { path: string; body: unknown }[], ws: null as WebSocketRoute | null, started: false };
  const at = (ms = 0) => new Date(Date.now() + ms).toISOString();
  const send = (MessageType: string, Data: unknown) => sp.ws?.send(JSON.stringify({ MessageType, Data }));
  const group = (Type: string, Data: unknown) => send('SyncPlayGroupUpdate', { GroupId: GROUP, Type, Data });
  const command = (Command: string, positionSeconds: number, inMs = 0) =>
    send('SyncPlayCommand', { GroupId: GROUP, PlaylistItemId: 'p1', When: at(inMs), PositionTicks: Math.round(positionSeconds * TICKS), Command, EmittedAt: at() });
  await page.routeWebSocket(/\/socket\?/, (ws) => {
    sp.ws = ws;
    ws.onMessage(() => {});
    ws.send(JSON.stringify({ MessageType: 'ForceKeepAlive', Data: 60 }));
  });
  await page.route(/\/GetUtcTime$/, (route) => route.fulfill({ json: { RequestReceptionTime: at(), ResponseTransmissionTime: at() } }));
  await page.route(/\/SyncPlay\//, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/SyncPlay\//, '');
    const body = req.postData() ? req.postDataJSON() : null;
    sp.calls.push({ path, body });
    const info = (participants: string[]) => ({ GroupId: GROUP, GroupName: 'Mad Max: Fury Road', State: 'Idle', Participants: participants, LastUpdatedAt: at(-1000) });
    if (path === 'New') {
      await route.fulfill({ json: info(['alice']) });
      group('GroupJoined', info(['alice']));
      return;
    }
    if (path === 'Join') {
      await route.fulfill({ status: 204 });
      group('GroupJoined', info(['bob', 'alice']));
      group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: at(), Playlist: [{ ItemId: 'movie-madmax', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
        StartPositionTicks: 4 * TICKS, IsPlaying: true });
      return;
    }
    await route.fulfill({ status: 204 });
    if (path === 'SetNewQueue') {
      group('PlayQueue', { Reason: 'NewPlaylist', LastUpdate: at(), Playlist: [{ ItemId: 'movie-madmax', PlaylistItemId: 'p1' }], PlayingItemIndex: 0,
        StartPositionTicks: (body as { StartPositionTicks: number }).StartPositionTicks, IsPlaying: false });
    } else if (path === 'Ready' && !sp.started) {
      sp.started = true;
      command('Unpause', (body as { PositionTicks: number }).PositionTicks / TICKS, o.unpauseInMs ?? 1500);
      group('StateUpdate', { State: 'Playing', Reason: 'Ready' });
    } else if (path === 'Pause') {
      command('Pause', 3);
      group('StateUpdate', { State: 'Paused', Reason: 'Pause' });
    }
  });
  return { sp, group, command, posted: (p: string) => sp.calls.filter((c) => c.path === p) };
}

test('a group made from the title\'s page: waits, plays at the server\'s time; a pause asked of the group; a friend invited, another joins; leaving', async ({ page, mock }) => {
  const rec = await mock({ jellycrowd: jellycrowdMock() });
  const server = await syncPlayServer(page, { unpauseInMs: 2500 });
  await seedSession(page);
  await page.goto('/item/movie-madmax');
  await page.getByRole('button', { name: 'Regarder « Mad Max: Fury Road » ensemble' }).click();
  await expect(page).toHaveURL(/\/player\/movie-madmax\?together=new$/);

  // The group: made with the title's name, the video as its queue; ready, it waits for the server's Unpause.
  await expect.poll(() => server.posted('New').map((c) => c.body)).toEqual([{ GroupName: 'Mad Max: Fury Road' }]);
  await expect.poll(() => server.posted('SetNewQueue').length).toBe(1);
  expect(server.posted('SetNewQueue')[0]!.body).toMatchObject({ PlayingQueue: ['movie-madmax'], PlayingItemPosition: 0 });
  await expect.poll(() => server.posted('Ready').length).toBeGreaterThan(0);
  expect(server.posted('Ready')[0]!.body).toMatchObject({ IsPlaying: false, PlaylistItemId: 'p1' });
  expect(await video(page, (v) => v.paused)).toBe(true);
  await expect.poll(() => video(page, (v) => !v.paused), { timeout: 8000 }).toBe(true);

  // The panel opens for the one who made the group: a friend to invite.
  const panel = page.getByRole('dialog', { name: 'Regarder ensemble' });
  await expect(panel).toContainText('Invite un ami');
  await panel.getByRole('button', { name: 'Inviter Chloé' }).click();
  await expect(panel.getByText('Invité', { exact: true })).toBeVisible();
  expect(rec.friends.invited).toEqual([{ to: 'u-chloe', body: { GroupId: GROUP, ItemId: 'movie-madmax', Title: 'Mad Max: Fury Road' } }]);
  server.group('UserJoined', 'chloe');
  await expect(page.getByRole('status').filter({ hasText: 'chloe a rejoint le groupe' })).toBeVisible();
  await expect(panel).toContainText('Vous regardez ensemble, à 2.');
  await shot(page, 'together-panel');

  // A pause: asked of the group, done when the server orders it (at 3 s).
  await page.mouse.move(400, 300);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => server.posted('Pause').length).toBe(1);
  await expect.poll(() => video(page, (v) => v.paused && Math.abs(v.currentTime - 3) < 0.5)).toBe(true);

  // Leaving: Leave asked; then the buttons act on this video alone.
  await panel.getByRole('button', { name: 'Quitter le groupe' }).click();
  await expect.poll(() => server.posted('Leave').length).toBe(1);
  await expect(panel).toContainText('Tu as quitté le groupe');
  await page.mouse.move(420, 320);
  await page.getByRole('button', { name: 'Lecture', exact: true }).last().click();
  await expect.poll(() => video(page, (v) => !v.paused)).toBe(true);
  expect(server.posted('Unpause')).toHaveLength(0);
});

test('a friend\'s invitation in the bell joins their group, the video where the group is', async ({ page, mock }) => {
  const notifications = {
    Unread: 1,
    Items: [{ Id: 'n1', UserId: 'me', Event: 'WatchTogether', Title: 'Mad Max: Fury Road', Message: 'Bob t’invite à regarder « Mad Max: Fury Road » ensemble : rejoins-le maintenant.',
      RefId: `${GROUP}:${'a'.repeat(32)}`, CreatedAt: new Date(Date.now() - 30_000).toISOString(), Read: false }],
  };
  await mock({ jellycrowd: jellycrowdMock({ member: { notifications } }) });
  await seedSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: /^Notifications/ }).first().click();
  await page.getByRole('link', { name: 'Rejoindre le groupe : Mad Max: Fury Road' }).click();
  await expect(page).toHaveURL(new RegExp(`/player/${'a'.repeat(32)}\\?together=${GROUP}$`));

  // Joining itself, on the film the mocks play.
  const server = await syncPlayServer(page);
  await page.goto(`/player/movie-madmax?together=${GROUP}`);
  await expect.poll(() => server.posted('Join').map((c) => c.body)).toEqual([{ GroupId: GROUP }]);
  // The group's place (4 s), paused, then « Ready » there.
  await expect.poll(() => server.posted('Ready').length).toBeGreaterThan(0);
  expect((server.posted('Ready')[0]!.body as { PositionTicks: number }).PositionTicks / TICKS).toBeCloseTo(4, 0);
  await page.getByRole('button', { name: /^Regarder ensemble/ }).click();
  await expect(page.getByRole('dialog', { name: 'Regarder ensemble' })).toContainText('bob');
});
