// Signing in with a Jellyfin account (src/lib/auth/jellyfin.ts), and what the app's server says of itself before
// (GET /server, src/lib/servers.ts). What the app sent is kept in the mock.

import type { Request, Route } from '@playwright/test';
import { CORS } from './bricks';
import { ACCESS_TOKEN, SERVER_ID, user } from './fixtures';

export interface SignInMock {
  /** GET /lokview-api/server; null: it does not answer. */
  server: { JellyfinUrl: string | null; JellyfinId: string; JellyfinVersion: string } | null;
  /** The accounts the server shows (GET /Users/Public). */
  users: { Id: string; Name: string; HasPassword: boolean }[];
  /** The password that opens Alice's account; « off » is a disabled one. */
  password: string;
  quickConnect: { enabled: boolean; approved: boolean; asked: number };
  forgotten: 'PinCode' | 'InNetworkRequired' | 'ContactAdmin';
  pin: string;
  signIns: { path: string; authorization: string; body: unknown }[];
}

export const JELLYFIN_ID = '5e7e000000000000000000000000aaaa';

export const signInMock = (jellyfin: string, given: Partial<SignInMock> = {}): SignInMock => ({
  server: { JellyfinUrl: jellyfin, JellyfinId: JELLYFIN_ID, JellyfinVersion: '12.1.0' }, users: [], password: 'sesame',
  quickConnect: { enabled: true, approved: false, asked: 0 }, forgotten: 'PinCode', pin: '12-34-56-78', signIns: [], ...given,
});

/** Jellyfin's routes for someone not signed in yet; false: not one of them. */
export async function signInRoute(req: Request, url: URL, route: Route, mock: SignInMock): Promise<boolean> {
  const json = async (body: unknown, status = 200) => {
    await route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    return true;
  };
  const authorization = req.headers().authorization ?? '';
  const session = { User: user, AccessToken: ACCESS_TOKEN, ServerId: SERVER_ID, SessionInfo: { Id: 'session-1', UserId: user.Id } };
  const body = () => req.postDataJSON() as Record<string, string>;
  const p = `${req.method()} ${url.pathname}`;
  if (p === 'GET /System/Info/Public') return json({ Id: JELLYFIN_ID, Version: mock.server?.JellyfinVersion ?? '12.1.0', ServerName: 'Le salon' });
  if (p === 'GET /Users/Public') return json(mock.users);
  if (p === 'GET /QuickConnect/Enabled' && !authorization.includes('Token=')) return json(mock.quickConnect.enabled);
  if (p === 'POST /Users/AuthenticateByName') {
    mock.signIns.push({ path: url.pathname, authorization, body: body() });
    const { Username, Pw } = body();
    if (Pw === 'off') return json('Error processing request.', 403);
    const open = mock.users.some((u) => u.Name === Username && !u.HasPassword);
    return open || Pw === mock.password ? json(session) : json('Error processing request.', 401);
  }
  if (p === 'POST /QuickConnect/Initiate') {
    mock.quickConnect.asked++;
    return json({ Authenticated: false, Secret: `secret-${mock.quickConnect.asked}`, Code: '482913' });
  }
  if (p === 'GET /QuickConnect/Connect') return json({ Authenticated: mock.quickConnect.approved, Secret: url.searchParams.get('secret'), Code: '482913' });
  if (p === 'POST /Users/AuthenticateWithQuickConnect') {
    mock.signIns.push({ path: url.pathname, authorization, body: body() });
    return json(session);
  }
  if (p === 'POST /Users/ForgotPassword') return json({ Action: mock.forgotten, PinFile: null, PinExpirationDate: null });
  if (p === 'POST /Users/ForgotPassword/Pin') return json({ Success: body().Pin === mock.pin, UsersReset: [] });
  return false;
}
