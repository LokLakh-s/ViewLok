// The server's accounts, managed as jellyfin-web's dashboard does it (Dashboard → Utilisateurs: the list, "Ajouter
// un utilisateur", and a user's Profil, Accès, Contrôle parental and Mot de passe tabs), for ViewLok's admin
// "Utilisateurs" (asked 10/10/2026). Jellyfin 12.1's API, checked on its OpenAPI document:
//   GET /Users · GET /Users/{id} · POST /Users/New {Name, Password} · POST /Users?userId= (the user: its name)
//   POST /Users/{id}/Policy (the WHOLE policy: always read again and changed, never rebuilt) ·
//   POST /Users/Password?userId= {NewPw} · DELETE /Users/{id} ·
//   GET /Localization/ParentalRatings · GET /Devices?userId= · GET /Channels · GET /Auth/Providers ·
//   GET /Auth/PasswordResetProviders.
// With an identity provider's sign-in (bricks/types.ts, SignInSource), two settings do not stay as set here for an account linked to it: the
// administrator flag follows the administrators' group at each sign-in, and a deleted account comes back, empty,
// at its next sign-in while its provider's account may still sign in. An account created here is linked to the
// provider's account of the same name at its first sign-in to ViewLok.

import { randomToken } from '../random';
import { jellyfinUrl } from '../config';
import type { JellyfinClient } from './client';

export type DayOfWeek = 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Everyday' | 'Weekday' | 'Weekend';
export const DAYS: DayOfWeek[] = ['Everyday', 'Weekday', 'Weekend', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export interface AccessSchedule {
  Id?: number;
  UserId?: string;
  DayOfWeek: DayOfWeek;
  /** Hours, 0 to 24, by halves. */
  StartHour: number;
  EndHour: number;
}

export type SyncPlayAccess = 'CreateAndJoinGroups' | 'JoinGroups' | 'None';
export const SYNC_PLAY: SyncPlayAccess[] = ['CreateAndJoinGroups', 'JoinGroups', 'None'];

/** What may stay unrated and still show (UnratedItem), as jellyfin-web offers them. */
export const UNRATED: string[] = ['Movie', 'Series', 'Music', 'Book', 'Trailer', 'LiveTvChannel', 'ChannelContent'];

/** Models/Users/UserPolicy.cs (12.1): the fields ViewLok edits; the others ride along untouched. */
export interface AccountPolicy {
  IsAdministrator?: boolean;
  IsHidden?: boolean;
  IsDisabled?: boolean;
  EnableRemoteAccess?: boolean;
  EnableCollectionManagement?: boolean;
  EnableSubtitleManagement?: boolean;
  EnableLyricManagement?: boolean;
  EnableLiveTvAccess?: boolean;
  EnableLiveTvManagement?: boolean;
  EnableMediaPlayback?: boolean;
  EnableAudioPlaybackTranscoding?: boolean;
  EnableVideoPlaybackTranscoding?: boolean;
  EnablePlaybackRemuxing?: boolean;
  ForceRemoteSourceTranscoding?: boolean;
  EnableContentDeletion?: boolean;
  EnableContentDeletionFromFolders?: string[];
  EnableContentDownloading?: boolean;
  EnableRemoteControlOfOtherUsers?: boolean;
  EnableSharedDeviceControl?: boolean;
  EnableAllFolders?: boolean;
  EnabledFolders?: string[];
  EnableAllChannels?: boolean;
  EnabledChannels?: string[];
  EnableAllDevices?: boolean;
  EnabledDevices?: string[];
  /** Bits per second; 0: none. */
  RemoteClientBitrateLimit?: number;
  /** 0: the server's default; -1: never locked. */
  LoginAttemptsBeforeLockout?: number;
  /** 0: no limit. */
  MaxActiveSessions?: number;
  SyncPlayAccess?: SyncPlayAccess;
  AuthenticationProviderId?: string;
  PasswordResetProviderId?: string;
  MaxParentalRating?: number | null;
  MaxParentalSubRating?: number | null;
  BlockUnratedItems?: string[];
  AllowedTags?: string[];
  BlockedTags?: string[];
  AccessSchedules?: AccessSchedule[];
  [key: string]: unknown;
}

/** Models/Dto/UserDto.cs: what the list and a user's page read. */
export interface Account {
  Id: string;
  Name?: string;
  /** Jellyfin 12.1 says true even without one: HasConfiguredPassword tells. */
  HasPassword?: boolean;
  HasConfiguredPassword?: boolean;
  LastLoginDate?: string | null;
  LastActivityDate?: string | null;
  PrimaryImageTag?: string | null;
  Policy?: AccountPolicy;
  [key: string]: unknown;
}

export interface ParentalRating {
  Name: string;
  Value?: number | null;
}

export interface DeviceInfo {
  Id: string;
  Name?: string;
  AppName?: string;
  LastUserName?: string;
  DateLastActivity?: string;
}

export interface NameId {
  Name?: string;
  Id: string;
}

type Signal = AbortSignal | undefined;
const enc = encodeURIComponent;

export const accountsApi = {
  list: (c: JellyfinClient, signal?: Signal) => c.request<Account[]>('GET', '/Users', { signal }),
  get: (c: JellyfinClient, id: string, signal?: Signal) => c.request<Account>('GET', `/Users/${enc(id)}`, { signal }),
  create: (c: JellyfinClient, name: string, password: string) =>
    c.request<Account>('POST', '/Users/New', { body: { Name: name, Password: password || null } }),
  /** The user itself (its name): sent back whole, as read. */
  update: (c: JellyfinClient, user: Account) => c.request<void>('POST', '/Users', { query: { userId: user.Id }, body: user }),
  setPolicy: (c: JellyfinClient, id: string, policy: AccountPolicy) => c.request<void>('POST', `/Users/${enc(id)}/Policy`, { body: policy }),
  setPassword: (c: JellyfinClient, id: string, password: string) =>
    c.request<void>('POST', '/Users/Password', { query: { userId: id }, body: { CurrentPw: '', NewPw: password, ResetPassword: false } }),
  remove: (c: JellyfinClient, id: string) => c.request<void>('DELETE', `/Users/${enc(id)}`),
  parentalRatings: (c: JellyfinClient, signal?: Signal) => c.request<ParentalRating[]>('GET', '/Localization/ParentalRatings', { signal }),
  devices: (c: JellyfinClient, userId: string, signal?: Signal) =>
    c.request<{ Items?: DeviceInfo[] }>('GET', '/Devices', { query: { userId }, signal }).then((r) => r?.Items ?? []),
  channels: (c: JellyfinClient, signal?: Signal) =>
    c.request<{ Items?: NameId[] }>('GET', '/Channels', { signal }).then((r) => r?.Items ?? [], () => [] as NameId[]),
  authProviders: (c: JellyfinClient, signal?: Signal) => c.request<NameId[]>('GET', '/Auth/Providers', { signal }),
  resetProviders: (c: JellyfinClient, signal?: Signal) => c.request<NameId[]>('GET', '/Auth/PasswordResetProviders', { signal }),
};

/**
 * A password nobody knows, for an account meant for an identity provider's sign-in only: Jellyfin opens an account without a
 * password to its name alone (jellyfin-web, the TV apps), so ViewLok never leaves one empty (the gateway does the
 * same for the accounts it creates).
 */
export const randomPassword = () => randomToken(24);

/** The account's picture, or null without one (its initial is shown instead). */
export function avatarUrl(a: Pick<Account, 'Id' | 'PrimaryImageTag'>, size: number): string | null {
  if (!a.PrimaryImageTag) return null;
  return `${jellyfinUrl()}/UserImage?userId=${enc(a.Id)}&tag=${enc(a.PrimaryImageTag)}&fillWidth=${size}&fillHeight=${size}&quality=90`;
}

/** Guids as Jellyfin writes them in places (with or without dashes, any case), for comparing. */
export const guid = (id: string) => id.replace(/-/g, '').toLowerCase();
export const hasId = (list: readonly string[] | undefined, id: string) => (list ?? []).some((x) => guid(x) === guid(id));

/** A list with or without an id. */
export function toggled(list: readonly string[] | undefined, id: string, on: boolean): string[] {
  const rest = (list ?? []).filter((x) => guid(x) !== guid(id));
  return on ? [...rest, id] : rest;
}

// ---- the list

export type UsersView = 'details' | 'mosaic';
export const USERS_VIEW_KEY = 'lokview.admin.usersView';

/**
 * What an account's row says of it at a glance: administrator, disabled. Not "hidden": Jellyfin hides new accounts
 * from its sign-in screens by default, so nearly all are (jellyfin-web's list does not say it either).
 */
export function accountState(a: Account): ('admin' | 'disabled')[] {
  const p = a.Policy ?? {};
  return [...(p.IsAdministrator ? ['admin' as const] : []), ...(p.IsDisabled ? ['disabled' as const] : [])];
}

/** The accounts a search keeps (name, any case or accent), by name. */
export function filterAccounts(accounts: readonly Account[], query: string): Account[] {
  const fold = (s: string) => (typeof s.normalize === 'function' ? s.normalize('NFD') : s).replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  const q = fold(query.trim());
  return accounts
    .filter((a) => !q || fold(a.Name ?? '').includes(q))
    .sort((a, b) => (a.Name ?? '').localeCompare(b.Name ?? '', undefined, { sensitivity: 'base' }));
}

// ---- a new account

export interface NewAccount {
  name: string;
  password: string;
  confirm: string;
  allLibraries: boolean;
  libraries: string[];
}

export type NewAccountError = 'name' | 'password' | 'confirm' | 'libraries';

/** `needsPassword`: the members sign in with it, an account without one would be open to its name alone. */
export function newAccountErrors(n: NewAccount, needsPassword: boolean): NewAccountError[] {
  const errors: NewAccountError[] = [];
  if (!n.name.trim()) errors.push('name');
  if (needsPassword && !n.password) errors.push('password');
  if (n.password !== n.confirm) errors.push('confirm');
  if (!n.allLibraries && n.libraries.length === 0) errors.push('libraries');
  return errors;
}

/** The policy a new account gets: Jellyfin's own (as read back after the creation), with its libraries. */
export function newAccountPolicy(created: AccountPolicy, n: NewAccount): AccountPolicy {
  return { ...created, EnableAllFolders: n.allLibraries, EnabledFolders: n.allLibraries ? [] : [...n.libraries] };
}

// ---- a user's page: one draft for Profil, Accès and Contrôle parental

export interface AccountDraft {
  name: string;
  policy: AccountPolicy;
  /** The numbers as typed: the bitrate in Mbit/s, the lockout attempts, the sessions. */
  bitrate: string;
  lockout: string;
  sessions: string;
}

export interface AccountErrors {
  name?: true;
  bitrate?: true;
  lockout?: true;
  sessions?: true;
}

const mbps = (bps: number | undefined) => (bps && bps > 0 ? String(Math.round((bps / 1e6) * 100) / 100) : '');

export function draftOf(a: Account): AccountDraft {
  const p = a.Policy ?? {};
  return {
    name: a.Name ?? '',
    // A copy (Hermes has no structuredClone): the draft is edited, the account read stays as it was.
    policy: JSON.parse(JSON.stringify(p)) as AccountPolicy,
    bitrate: mbps(p.RemoteClientBitrateLimit),
    lockout: p.LoginAttemptsBeforeLockout ? String(p.LoginAttemptsBeforeLockout) : '',
    sessions: p.MaxActiveSessions ? String(p.MaxActiveSessions) : '',
  };
}

/** A whole number from a field: blank is `blank`; null when it is not one (or below `min`). */
function whole(text: string, blank: number, min: number): number | null {
  const s = text.trim();
  if (!s) return blank;
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= min ? n : null;
}

/** The policy the draft stands for, and what is wrong in it. */
export function draftPolicy(d: AccountDraft): { policy: AccountPolicy; errors: AccountErrors } {
  const errors: AccountErrors = {};
  if (!d.name.trim()) errors.name = true;
  const rate = d.bitrate.trim().replace(',', '.');
  let bitrate = 0;
  if (rate) {
    const n = Number(rate);
    if (!Number.isFinite(n) || n < 0) errors.bitrate = true;
    else bitrate = Math.round(n * 1e6);
  }
  const lockout = whole(d.lockout, 0, -1);
  if (lockout === null) errors.lockout = true;
  const sessions = whole(d.sessions, 0, 0);
  if (sessions === null) errors.sessions = true;
  return {
    policy: { ...d.policy, RemoteClientBitrateLimit: bitrate, LoginAttemptsBeforeLockout: lockout ?? 0, MaxActiveSessions: sessions ?? 0 },
    errors,
  };
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What saving the draft changes: the new name (null: the same), the policy's changed fields only (so that a
 * save puts them onto the policy as read again just before, keeping what someone else changed meanwhile), and
 * what is wrong.
 */
export function planAccount(a: Account, d: AccountDraft): { name: string | null; policy: Partial<AccountPolicy>; errors: AccountErrors; changes: number } {
  const { policy, errors } = draftPolicy(d);
  const before = a.Policy ?? {};
  const changed: Partial<AccountPolicy> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(policy)])) {
    if (!sameValue(before[key], policy[key])) changed[key] = policy[key];
  }
  const name = d.name.trim() !== (a.Name ?? '') ? d.name.trim() : null;
  return { name, policy: changed, errors, changes: Object.keys(changed).length + (name ? 1 : 0) };
}

// ---- parental control

/** The ratings to choose a ceiling from: one entry per value, its names together, lowest first. */
export function ratingChoices(ratings: readonly ParentalRating[]): { value: number; label: string }[] {
  const byValue = new Map<number, string[]>();
  for (const r of ratings) {
    if (typeof r.Value !== 'number') continue;
    const names = byValue.get(r.Value) ?? [];
    if (!names.includes(r.Name)) names.push(r.Name);
    byValue.set(r.Value, names);
  }
  return [...byValue.entries()].sort((a, b) => a[0] - b[0]).map(([value, names]) => ({ value, label: names.join(', ') }));
}

/** Half hours of the day, as an access schedule's bounds ("0:00" to "24:00"). */
export const HOURS = Array.from({ length: 49 }, (_, i) => i / 2);
export const hourLabel = (h: number) => `${Math.floor(h)}:${h % 1 ? '30' : '00'}`;

/** A tag list from a field ("a, b"): trimmed, without blanks or repeats. */
export function tagsOf(text: string): string[] {
  const out: string[] = [];
  for (const t of text.split(',').map((s) => s.trim()).filter(Boolean)) if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  return out;
}
