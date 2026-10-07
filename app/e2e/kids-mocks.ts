// The child accounts on ViewLok's server (gateway: /kids/…, and JellyCrowd's own routes Children/Mine
// and Requests/ForChild): the fixtures' member, Alice, is the parent of Léa. A switch opens Léa's
// session (her own token); the calls made with it are hers - /kids/me says whom to go back to, and
// Settings/Visibility says she is a child. Going back asks for Alice's code.

import type { Request, Route } from '@playwright/test';
import type { AuthenticationResult } from '../src/lib/jellyfin/types';
import type { ChildOverview } from '../src/lib/jellycrowd/children';
import type { CreateRequestDto } from '../src/lib/jellycrowd/types';
import type { Eligibility, KidsAdminOverview } from '../src/lib/kids';
import { ACCESS_TOKEN, SERVER_ID, user } from './fixtures';
import * as fx from './jellycrowd-fixtures';

export const CHILD_TOKEN = 'jf-token-child';
export const LEA = { Id: 'child-lea', Name: 'Léa' };
const GiB = 1024 ** 3;

export interface KidsMock {
  /** Alice's children (empty: she is no parent). */
  children: { UserId: string; Name: string; MaxAge: number }[];
  /** Alice's code (null: not chosen yet). */
  pin: string | null;
  /** GET Children/Mine. */
  mine: ChildOverview[];
  /** GET /kids/eligibility: which children a title suits. */
  eligibility: Eligibility['Children'];
  /** GET /kids/admin. */
  admin: KidsAdminOverview;
  /** Every call: method, path under /lokview-api, body, and whose token. */
  calls: { method: string; path: string; body: unknown; token: string }[];
}

const wish = (o: { TmdbId: number; MediaType: 'movie' | 'tv'; Title: string }) => ({
  Id: fx.guid(`wish-${o.TmdbId}`), UserId: LEA.Id, PosterPath: `/poster-${o.TmdbId}.jpg`, AddedAt: '2026-09-30T10:00:00.0000000Z', ...o,
});

export function kidsMock(o: Partial<Omit<KidsMock, 'calls'>> = {}): KidsMock {
  return {
    children: [{ UserId: LEA.Id, Name: LEA.Name, MaxAge: 10 }],
    pin: null,
    mine: [{
      UserId: LEA.Id, Name: LEA.Name, MaxAge: 10,
      Wishlist: [
        wish({ TmdbId: 1084736, MediaType: 'movie', Title: 'Le Comte de Monte-Cristo' }),
        wish({ TmdbId: 94605, MediaType: 'tv', Title: 'Arcane' }),
        wish({ TmdbId: 98, MediaType: 'movie', Title: 'Gladiator' }),
      ],
      Requests: [fx.record({ TmdbId: 98, MediaType: 'movie', Title: 'Gladiator', Status: 'Approved', UserId: LEA.Id })],
      Quota: fx.quota({ UsedBytes: 12 * GiB, QuotaBytes: 100 * GiB, ReservedBytes: 4 * GiB }),
    }],
    eligibility: [{ UserId: LEA.Id, Name: LEA.Name, MaxAge: 10, Eligible: true, Reason: 'ok' }],
    admin: {
      LibraryId: 'lib-enfants',
      Libraries: [{ Id: 'lib-films', Name: 'Films', CollectionType: 'movies' }, { Id: 'lib-enfants', Name: 'Enfants', CollectionType: null }],
      DefaultQuotaBytes: 500 * GiB,
      ChildMediaExpiryDays: 0,
      Children: [{ UserId: LEA.Id, Name: LEA.Name, MaxAge: 10, ParentIds: [user.Id], ParentNames: [user.Name ?? 'Alice'], ProviderUsername: null, QuotaBytes: null }],
      Users: [
        { Id: user.Id, Name: user.Name ?? 'Alice', IsAdministrator: true, IsChild: false, IsParent: true, HasPin: true },
        { Id: 'user-bob', Name: 'Bob', IsAdministrator: false, IsChild: false, IsParent: false, HasPin: false },
        { Id: 'user-tom', Name: 'Tom', IsAdministrator: false, IsChild: false, IsParent: false, HasPin: false },
        { Id: LEA.Id, Name: LEA.Name, IsAdministrator: false, IsChild: true, IsParent: false, HasPin: false },
      ],
    },
    ...o,
    calls: [],
  };
}

const CORS = { 'access-control-allow-origin': '*' };
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const refuse = (route: Route, status: number, code: string) => json(route, { Error: code, Message: 'English text from the gateway' }, status);

const tokenOf = (header: string | undefined) => /Token="([^"]*)"/.exec(header ?? '')?.[1] ?? '';

function session(who: { Id: string; Name: string }, token: string): { Session: AuthenticationResult; DeviceId: string } {
  return {
    Session: { User: { Id: who.Id, Name: who.Name, ServerId: SERVER_ID, Policy: { IsAdministrator: false } }, AccessToken: token, ServerId: SERVER_ID, SessionInfo: { Id: `session-${who.Id}`, UserId: who.Id } } as AuthenticationResult,
    DeviceId: 'device-e2e',
  };
}

/** Answers a call of ViewLok's server when it is the child accounts'; false otherwise. */
export async function kidsRoute(req: Request, sub: string, url: URL, route: Route, m: KidsMock, visibility: () => unknown): Promise<boolean> {
  const method = req.method();
  const token = tokenOf((await req.allHeaders()).authorization);
  const child = token === CHILD_TOKEN;
  const isKids = sub.startsWith('/kids/') || sub === '/Children/Mine' || sub === '/Requests/ForChild' || (child && sub === '/Settings/Visibility');
  if (!isKids) return false;
  // Read once the call is known to be theirs: another one's body may be no JSON (an intro's video).
  const body = method === 'GET' || method === 'DELETE' ? undefined : (req.postDataJSON() as unknown);
  m.calls.push({ method, path: `${sub}${url.search}`, body, token });

  // Léa's session: a child of Alice, handed over on this device.
  if (child && sub === '/Settings/Visibility') return json(route, { ...(visibility() as object), IsChild: true, IsAdmin: false }).then(() => true);
  if (sub === '/kids/me' && method === 'GET') {
    const me = child
      ? { UserId: LEA.Id, Name: LEA.Name, IsAdministrator: false, Child: { UserId: LEA.Id, Name: LEA.Name, MaxAge: 10, ParentIds: [user.Id], ParentNames: [user.Name] }, Children: [], HasPin: false, ReturnTo: { UserId: user.Id, Name: user.Name } }
      : { UserId: user.Id, Name: user.Name, IsAdministrator: false, Child: null, Children: m.children, HasPin: m.pin !== null, ReturnTo: null };
    await json(route, me);
    return true;
  }
  if (sub === '/kids/pin' && method === 'PUT') {
    const b = body as { Pin?: string; CurrentPin?: string };
    if (!/^\d{4}$/.test(b.Pin ?? '')) await refuse(route, 400, 'invalid_pin');
    else if (m.pin !== null && b.CurrentPin !== m.pin) await refuse(route, 403, 'wrong_pin');
    else {
      m.pin = b.Pin!;
      await route.fulfill({ status: 204, headers: CORS });
    }
    return true;
  }
  const open = /^\/kids\/([^/]+)\/session$/.exec(sub);
  if (open && method === 'POST') {
    if (m.pin === null) await refuse(route, 409, 'pin_required');
    else if (decodeURIComponent(open[1]!) !== LEA.Id) await refuse(route, 404, 'unknown_child');
    else await json(route, session(LEA, CHILD_TOKEN));
    return true;
  }
  if (sub === '/kids/return' && method === 'POST') {
    if (!child) await refuse(route, 409, 'not_handed_to_child');
    else if ((body as { Pin?: string }).Pin !== m.pin) await refuse(route, 403, 'wrong_pin');
    else await json(route, session({ Id: user.Id, Name: user.Name ?? 'Alice' }, ACCESS_TOKEN));
    return true;
  }
  if (sub === '/kids/eligibility' && method === 'GET') {
    await json(route, { Children: m.eligibility });
    return true;
  }
  if (sub === '/Children/Mine' && method === 'GET') {
    await json(route, child ? [] : m.mine);
    return true;
  }
  if (sub === '/Requests/ForChild' && method === 'POST') {
    const b = body as CreateRequestDto & { ChildId: string };
    const kid = m.mine.find((c) => c.UserId === b.ChildId);
    if (!kid) {
      await json(route, 'Not your child.', 403);
      return true;
    }
    const record = fx.record({ TmdbId: b.TmdbId, MediaType: b.MediaType, Title: b.Title, Status: 'Approved', UserId: kid.UserId, Season: b.Season ?? undefined });
    kid.Requests = [record, ...kid.Requests];
    await json(route, record);
    return true;
  }
  // The administration.
  const a = m.admin;
  if (sub === '/kids/admin' && method === 'GET') {
    await json(route, a);
    return true;
  }
  if (sub === '/kids/admin/settings' && method === 'PUT') {
    a.LibraryId = (body as { LibraryId: string }).LibraryId;
    await json(route, { ...a, FailedChildren: [] });
    return true;
  }
  if (sub === '/kids/admin/children' && method === 'POST') {
    const b = body as { Name?: string; ExistingUserId?: string; ParentIds: string[]; MaxAge: number; ProviderUsername: string | null };
    if (b.Name && a.Users.some((u) => u.Name === b.Name)) {
      await refuse(route, 409, 'name_taken');
      return true;
    }
    const id = b.ExistingUserId ?? `child-${(b.Name ?? '').toLowerCase()}`;
    const name = b.Name ?? a.Users.find((u) => u.Id === id)?.Name ?? null;
    a.Children = [...a.Children, { UserId: id, Name: name, MaxAge: b.MaxAge, ParentIds: b.ParentIds, ParentNames: b.ParentIds.map((p) => a.Users.find((u) => u.Id === p)?.Name ?? null), ProviderUsername: b.ProviderUsername, QuotaBytes: null }];
    a.Users = b.ExistingUserId
      ? a.Users.map((u) => (u.Id === id ? { ...u, IsChild: true } : b.ParentIds.includes(u.Id) ? { ...u, IsParent: true } : u))
      : [...a.Users.map((u) => (b.ParentIds.includes(u.Id) ? { ...u, IsParent: true } : u)), { Id: id, Name: name ?? '', IsAdministrator: false, IsChild: true, IsParent: false, HasPin: false }];
    await json(route, { ...a, UserId: id });
    return true;
  }
  const one = /^\/kids\/admin\/children\/([^/]+)$/.exec(sub);
  if (one && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(one[1]!);
    if (!a.Children.some((c) => c.UserId === id)) {
      await refuse(route, 404, 'unknown_child');
      return true;
    }
    if (method === 'DELETE') a.Children = a.Children.filter((c) => c.UserId !== id);
    else {
      const b = body as { ParentIds?: string[]; MaxAge?: number; ProviderUsername?: string | null };
      a.Children = a.Children.map((c) => (c.UserId !== id ? c : {
        ...c, ...(b.MaxAge !== undefined ? { MaxAge: b.MaxAge } : {}), ...(b.ProviderUsername !== undefined ? { ProviderUsername: b.ProviderUsername } : {}),
        ...(b.ParentIds ? { ParentIds: b.ParentIds, ParentNames: b.ParentIds.map((p) => a.Users.find((u) => u.Id === p)?.Name ?? null) } : {}),
      }));
    }
    await json(route, a);
    return true;
  }
  const pin = /^\/kids\/admin\/pins\/([^/]+)$/.exec(sub);
  if (pin && method === 'DELETE') {
    a.Users = a.Users.map((u) => (u.Id === decodeURIComponent(pin[1]!) ? { ...u, HasPin: false } : u));
    await json(route, a);
    return true;
  }
  await refuse(route, 404, 'not_found');
  return true;
}
