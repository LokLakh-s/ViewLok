// The child accounts' calls to the ViewLok gateway (gateway/README.md, « Comptes enfants »;
// docs/COMPTES-ENFANTS.md), with this device's header and the open session's token:
//   - who the caller is (a child, and whom to go back to; their children; whether they chose a code);
//   - the parent's 4-digit code, the switch to a child's profile and the way back (decided 02/10/2026);
//   - which of the caller's children a title suits;
//   - the administration of the child accounts.
// A refusal carries the gateway's code ({ Error }), which the screens put into words.

import { sessionStore } from './auth/store';
import { gatewayUrl } from './config';
import { deviceInfo } from './device';
import { buildAuthorizationHeader } from './jellyfin/header';
import type { AuthenticationResult } from './jellyfin/types';

export class KidsError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`kids: ${status} ${code}`);
    this.name = 'KidsError';
  }
}

export interface KidView {
  UserId: string;
  Name: string;
  MaxAge: number;
}

/** GET /kids/me */
export interface KidsProfile {
  UserId: string;
  Name: string;
  IsAdministrator: boolean;
  /** The caller is a child: its parents. */
  Child: (KidView & { ParentIds: string[]; ParentNames: string[] }) | null;
  /** The caller's children. */
  Children: KidView[];
  /** The caller chose a parent code. */
  HasPin: boolean;
  /** This device was handed to the caller (a child) by that parent: "Revenir au profil de …". */
  ReturnTo: { UserId: string; Name: string } | null;
}

/** GET /kids/eligibility */
export interface Eligibility {
  Children: { UserId: string; Name: string; MaxAge: number; Eligible: boolean; Reason: 'ok' | 'too_young' | 'unavailable' }[];
}

/** A switch's answer: the new session (Jellyfin's AuthenticationResult) and its device. */
export interface SwitchAnswer {
  Session: AuthenticationResult;
  DeviceId: string;
}

/** GET /kids/admin */
export interface KidsAdminOverview {
  LibraryId: string | null;
  Libraries: { Id: string; Name: string; CollectionType: string | null }[];
  DefaultQuotaBytes: number;
  ChildMediaExpiryDays: number;
  Children: { UserId: string; Name: string | null; MaxAge: number; ParentIds: string[]; ParentNames: (string | null)[]; ProviderUsername: string | null; QuotaBytes: number | null }[];
  Users: { Id: string; Name: string; IsAdministrator: boolean; IsChild: boolean; IsParent: boolean; HasPin: boolean }[];
}

export interface NewChild {
  /** A new account's name, or an existing account. */
  Name?: string;
  ExistingUserId?: string;
  ParentIds: string[];
  MaxAge: number;
  ProviderUsername: string | null;
  QuotaBytes?: number | null;
}

export type ChildChanges = Partial<Pick<NewChild, 'ParentIds' | 'MaxAge' | 'ProviderUsername' | 'QuotaBytes'>>;

/** The ages JellyCrowd's administration offers (gateway kids/policy.ts CHILD_AGES). */
export const CHILD_AGES = [0, 10, 12, 16] as const;

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export function createKidsClient(o: { authorization(): string; fetchFn?: FetchFn; base?: string }) {
  const fetchFn = o.fetchFn ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const base = o.base ?? gatewayUrl();

  async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetchFn(`${base}${path}`, {
        method,
        headers: { authorization: o.authorization(), accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new KidsError(0, 'network');
    }
    const text = await res.text().catch(() => '');
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const code = json && typeof json === 'object' && typeof (json as { Error?: unknown }).Error === 'string' ? (json as { Error: string }).Error : 'jellyfin_unavailable';
      throw new KidsError(res.status, code);
    }
    return json as T;
  }

  const q = encodeURIComponent;
  return {
    me: () => call<KidsProfile>('GET', '/kids/me'),
    setPin: (pin: string, currentPin?: string) => call<void>('PUT', '/kids/pin', { Pin: pin, ...(currentPin ? { CurrentPin: currentPin } : {}) }),
    switchTo: (childId: string) => call<SwitchAnswer>('POST', `/kids/${q(childId)}/session`),
    returnToParent: (pin: string) => call<SwitchAnswer>('POST', '/kids/return', { Pin: pin }),
    eligibility: (mediaType: 'movie' | 'tv', tmdbId: number) => call<Eligibility>('GET', `/kids/eligibility?mediaType=${mediaType}&tmdbId=${tmdbId}`),
    admin: {
      overview: () => call<KidsAdminOverview>('GET', '/kids/admin'),
      setLibrary: (libraryId: string) => call<KidsAdminOverview & { FailedChildren: string[] }>('PUT', '/kids/admin/settings', { LibraryId: libraryId }),
      create: (child: NewChild) => call<KidsAdminOverview & { UserId: string }>('POST', '/kids/admin/children', child),
      update: (childId: string, changes: ChildChanges) => call<KidsAdminOverview>('PATCH', `/kids/admin/children/${q(childId)}`, changes),
      /** Deletes the child account, its Jellyfin account with it (decided 02/10/2026). */
      remove: (childId: string) => call<KidsAdminOverview>('DELETE', `/kids/admin/children/${q(childId)}`),
      resetPin: (parentId: string) => call<KidsAdminOverview>('DELETE', `/kids/admin/pins/${q(parentId)}`),
    },
  };
}

export type KidsClient = ReturnType<typeof createKidsClient>;

/** The app's client: this device's header with the open session's token. */
export const kids = createKidsClient({ authorization: () => buildAuthorizationHeader(deviceInfo(), sessionStore.token()) });

/** A parent code: four digits. */
export const isPin = (v: string) => /^\d{4}$/.test(v);
