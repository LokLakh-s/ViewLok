// Child accounts (docs/COMPTES-ENFANTS.md), the gateway's side, on JellyCrowd 1.6's model: a child
// does not request, one or more parents request for them (Requests/ForChild) on the child's quota,
// with the child's age checked, and the child's own retention (ChildMediaExpiryDays). Kept from
// the branch of 01/10 (commit 17d5a0b), the parent → child link now in ViewLok's database:
//   - the administrator creates a child (a Jellyfin account of its own, a long random password in
//     the same call, the Enfants library only, the parental rating of its age, no administration
//     nor deletion) or turns an existing account into one, sets its parents, age, provider account
//     and quota, detaches it, and picks the Enfants library;
//   - a parent opens a child's profile on their device (a "switch", decided 02/10/2026): a Jellyfin
//     session of the child on that device, the parent's session closed, the device handed to the
//     child; going back asks for the parent's 4-digit code (kids/pin.ts), never touching the provider's
//     session. A provider sign-in on that device meanwhile opens the child's profile again (signin.ts);
//   - a child signs in with their own provider account (signin.ts).
// Every refusal is an ApiError with a code of errors.ts, logged here with its reason.

import { randomBytes } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { isRestricted, restrictionFor, type ContentRestrictionService } from '../catalog/restriction.js';
import type { Config } from '../config.js';
import { parseAuthorizationHeader } from '../device.js';
import { ApiError, type ErrorCode } from '../errors.js';
import { JellyfinError, normalizeId, type JellyfinClient, type JellyfinUser } from '../jellyfin.js';
import { acceptsEmptyPassword } from '../password-check.js';
import type { ProviderAccounts } from '../accounts.js';
import type { SettingsStore } from '../settings.js';
import { openSession } from '../quick-connect.js';
import type { PinStore } from './pin.js';
import { applyChildRules, isChildAge, maxParentalRatingFor } from './policy.js';
import type { Child, ChildStore, DeviceLock } from './store.js';

export interface KidsContext {
  config: Config;
  jellyfin: JellyfinClient;
  store: ChildStore;
  pins: PinStore;
  /** The identity provider's side of the accounts (accounts.ts); noProviderAccounts without one. */
  accounts: ProviderAccounts;
  settings: SettingsStore;
  restrictions: ContentRestrictionService;
  now: () => Date;
  /** Cancels a member's requests in flight (withdrawn from Radarr/Sonarr); resolves with how many. */
  withdrawRequests?: (userId: string) => number;
}

// Nobody ever types it: it only keeps Jellyfin from accepting an empty password.
const randomPassword = () => randomBytes(32).toString('base64url');
const id = (value: string) => normalizeId(value) ?? value;

function fail(log: FastifyBaseLogger, code: ErrorCode, message: string, detail: Record<string, unknown> = {}): never {
  log.info(detail, `child accounts: ${message}`);
  throw new ApiError(code);
}

/** A Jellyfin failure as the caller's error: unreachable or refusing the API key. */
function jellyfinFailure(log: FastifyBaseLogger, err: unknown, what: string): never {
  if (!(err instanceof JellyfinError)) throw err;
  if (err.status === 401 || err.status === 403) log.error({ reason: err.message }, `child accounts: Jellyfin refused the gateway's API key (${what}): check JELLYFIN_API_KEY`);
  else log.warn({ reason: err.message, detail: err.detail || undefined }, `child accounts: Jellyfin failed (${what})`);
  throw new ApiError('jellyfin_unavailable');
}

async function jf<T>(log: FastifyBaseLogger, what: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    return jellyfinFailure(log, err, what);
  }
}

// ---- who calls

/** The user of the app's session (its Authorization header, with its token). */
export async function caller(ctx: KidsContext, log: FastifyBaseLogger, header: string | undefined): Promise<JellyfinUser> {
  const params = parseAuthorizationHeader(header);
  if (!header || !params?.get('token')) fail(log, 'unauthorized', 'no session token');
  const user = await jf(log, 'current user', () => ctx.jellyfin.me(header));
  if (!user) fail(log, 'unauthorized', 'session token refused by Jellyfin');
  return user;
}

export function requireAdmin(log: FastifyBaseLogger, user: JellyfinUser): void {
  if (user.Policy.IsAdministrator !== true) fail(log, 'forbidden', 'administrator endpoint refused to a member', { jellyfinUser: user.Name });
}

/** The caller's child, or a refusal (unknown child, or not theirs). */
export function childOf(ctx: KidsContext, log: FastifyBaseLogger, parent: JellyfinUser, childUserId: string): Child {
  const child = ctx.store.child(id(childUserId));
  if (!child) fail(log, 'unknown_child', 'no such child', { childUserId });
  if (!child.parentIds.includes(id(parent.Id)) || child.userId === id(parent.Id)) fail(log, 'forbidden', 'not a parent of this child', { jellyfinUser: parent.Name, childUserId: child.userId });
  return child;
}

// ---- the child's Jellyfin account

function libraryOrFail(ctx: KidsContext, log: FastifyBaseLogger): string {
  const library = normalizeId(String(ctx.settings.get('ChildLibraryId') ?? ''));
  if (!library) fail(log, 'kids_library_unset', 'the Enfants library is not chosen yet');
  return library;
}

/**
 * Puts the child's account under the rules (library, parental rating of its age, no
 * administration nor deletion), writing only when something differs. Resolves with the account,
 * or null when Jellyfin no longer has it.
 */
export async function syncChildAccount(ctx: KidsContext, log: FastifyBaseLogger, child: Child, options: { lenient?: boolean } = {}): Promise<JellyfinUser | null> {
  if (options.lenient && !normalizeId(String(ctx.settings.get('ChildLibraryId') ?? ''))) {
    // At sign-in, a child made before the Enfants library was chosen (imported, or a 1.5 "child
    // mode" group) keeps the account as it is rather than being locked out.
    log.warn({ childUserId: child.userId }, 'child accounts: the Enfants library is not chosen; the child account is left as it is');
    return jf(log, 'get child', () => ctx.jellyfin.getUser(child.userId));
  }
  const libraryId = libraryOrFail(ctx, log);
  const user = await jf(log, 'get child', () => ctx.jellyfin.getUser(child.userId));
  if (!user) return null;
  const ratings = await jf(log, 'parental ratings', () => ctx.jellyfin.parentalRatings());
  const rules = { libraryId, maxParentalRating: maxParentalRatingFor(child.maxAge, ratings) };
  const { policy, changed } = applyChildRules(user.Policy, rules);
  if (!changed) return user;
  await jf(log, 'child policy', () => ctx.jellyfin.updatePolicy(user.Id, policy));
  log.info({ jellyfinUser: user.Name, maxParentalRating: rules.maxParentalRating }, 'child accounts: child account brought under the rules');
  return { ...user, Policy: policy };
}

// ---- the caller's view

const nameIn = (users: JellyfinUser[], userId: string) => users.find((u) => id(u.Id) === userId)?.Name ?? '';

/**
 * Who the caller is for the app: a child (and whose), their own children, whether they chose a
 * parent code, and, on a device handed to a child, the parent to go back to.
 */
export async function profile(ctx: KidsContext, log: FastifyBaseLogger, user: JellyfinUser, header?: string) {
  const own = ctx.store.child(id(user.Id));
  const children = ctx.store.childrenOf(id(user.Id));
  const deviceId = parseAuthorizationHeader(header)?.get('deviceid')?.trim() ?? '';
  const lock = own && deviceId ? ctx.store.lock(deviceId) : null;
  const handedBy = lock && lock.childId === id(user.Id) ? lock.parentId : null;
  const users = own || children.length > 0 ? await jf(log, 'list users', () => ctx.jellyfin.listUsers()) : [];
  const view = (c: Child) => ({ UserId: c.userId, Name: nameIn(users, c.userId), MaxAge: c.maxAge });
  return {
    UserId: id(user.Id),
    Name: user.Name,
    IsAdministrator: user.Policy.IsAdministrator === true,
    // An administrator is never treated as a child (ContentRestrictionService.For, :66-69).
    Child: own && user.Policy.IsAdministrator !== true
      ? { ...view(own), ParentIds: own.parentIds, ParentNames: own.parentIds.map((p) => nameIn(users, p)) }
      : null,
    Children: own ? [] : children.map(view).filter((c) => c.Name),
    HasPin: own ? false : ctx.pins.has(id(user.Id)),
    // This device was handed to the child by that parent: "Revenir au profil de …" (with the code).
    ReturnTo: handedBy ? { UserId: handedBy, Name: nameIn(users, handedBy) } : null,
  };
}

/**
 * For each of the caller's children, whether a title suits them: JellyCrowd's own check on the
 * child's restriction (their Jellyfin parental control and age, ContentRestrictionService), the
 * one Requests/ForChild applies. "unavailable": the rating cannot be read now.
 */
export async function eligibilityFor(ctx: KidsContext, log: FastifyBaseLogger, parent: JellyfinUser, mediaType: string, tmdbId: number) {
  const children = ctx.store.childrenOf(id(parent.Id));
  if (children.length === 0) return { Children: [] };
  const users = await jf(log, 'list users', () => ctx.jellyfin.listUsers());
  const out = [];
  for (const c of children) {
    const user = users.find((u) => id(u.Id) === c.userId);
    if (!user) continue;
    const r = restrictionFor(user.Policy, c.maxAge);
    let reason: 'ok' | 'too_young' | 'unavailable' = 'ok';
    try {
      if (isRestricted(r) && !(await ctx.restrictions.isAllowed(r, mediaType, tmdbId))) reason = 'too_young';
    } catch {
      reason = 'unavailable';
    }
    out.push({ UserId: c.userId, Name: user.Name, MaxAge: c.maxAge, Eligible: reason === 'ok', Reason: reason });
  }
  return { Children: out };
}

/** The four fields of an app's header, or a refusal. */
function deviceFields(log: FastifyBaseLogger, header: string) {
  const params = parseAuthorizationHeader(header);
  const field = (k: string) => params?.get(k)?.trim() ?? '';
  const [client, device, deviceId, version] = [field('client'), field('device'), field('deviceid'), field('version')];
  if (!client || !device || !deviceId || !version) fail(log, 'missing_client_info', 'profile switch without the device fields');
  const enc = encodeURIComponent;
  return { deviceId, header: `MediaBrowser Client="${enc(client)}", Device="${enc(device)}", DeviceId="${enc(deviceId)}", Version="${enc(version)}"` };
}

/** A profile session, followed with the parent's provider account (accounts.ts). */
function recordSession(ctx: KidsContext, log: FastifyBaseLogger, parentId: string, userId: string, deviceId: string): void {
  ctx.accounts.profileOpened(log, parentId, userId, deviceId);
}

/** A session of the child on this device (the child's account brought under its rules first). */
export async function childSession(ctx: KidsContext, log: FastifyBaseLogger, child: Child, deviceHeader: string) {
  const account = await syncChildAccount(ctx, log, child);
  if (!account) fail(log, 'unknown_child', 'the child\'s Jellyfin account no longer exists', { childUserId: child.userId });
  if (account.Policy.IsDisabled === true) fail(log, 'account_disabled', 'the child\'s Jellyfin account is disabled', { jellyfinUser: account.Name });
  return { account, session: await openSession(ctx, log.child({ child: account.Name }), account, deviceHeader) };
}

/**
 * Switches the parent's device to the child's profile (decided 02/10/2026): a session of the child on
 * this device, the parent's closed, the device handed to the child. The parent must have chosen a code
 * first: it is what brings them back. Resolves with Jellyfin's AuthenticationResult.
 */
export async function openChildProfile(ctx: KidsContext, log: FastifyBaseLogger, parent: JellyfinUser, parentHeader: string, child: Child) {
  const { deviceId, header } = deviceFields(log, parentHeader);
  if (!ctx.pins.has(id(parent.Id))) fail(log, 'pin_required', 'profile switch without a parent code', { jellyfinUser: parent.Name });
  const { account, session } = await childSession(ctx, log, child, header);
  const plog = log.child({ jellyfinUser: parent.Name, child: account.Name });
  recordSession(ctx, plog, id(parent.Id), child.userId, session.deviceId ?? deviceId);
  ctx.store.setLock({ deviceId, parentId: id(parent.Id), childId: child.userId, lockedAt: ctx.now().toISOString() });
  try {
    await ctx.jellyfin.logout(parentHeader);
  } catch (err) {
    plog.warn({ reason: (err as Error).message }, 'child accounts: the parent\'s session could not be closed');
  }
  plog.info('child accounts: switched to the child\'s profile');
  return { session: JSON.parse(session.body) as Record<string, unknown>, deviceId: session.deviceId ?? deviceId };
}

/**
 * Back from the child's profile to the parent who handed the device over, with that parent's code:
 * a new session of the parent on this device, the child's closed, the device the parent's again.
 */
export async function returnToParent(ctx: KidsContext, log: FastifyBaseLogger, child: JellyfinUser, childHeader: string, pin: unknown) {
  const { deviceId, header } = deviceFields(log, childHeader);
  const lock = ctx.store.lock(deviceId);
  if (!lock || lock.childId !== id(child.Id)) fail(log, 'not_handed_to_child', 'going back on a device not handed to this child', { jellyfinUser: child.Name });
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) fail(log, 'invalid_pin', 'a malformed parent code');
  const check = ctx.pins.verify(lock.parentId, pin);
  if (check === 'locked') fail(log, 'pin_locked', 'parent code locked after wrong codes', { parentId: lock.parentId });
  if (check !== 'ok') fail(log, 'wrong_pin', check === 'unset' ? 'no parent code to check' : 'a wrong parent code', { parentId: lock.parentId });
  const parent = await jf(log, 'get parent', () => ctx.jellyfin.getUser(lock.parentId));
  if (!parent) fail(log, 'no_account', 'the parent\'s Jellyfin user no longer exists', { parentId: lock.parentId });
  if (parent.Policy.IsDisabled === true) fail(log, 'account_disabled', 'the parent\'s Jellyfin user is disabled', { jellyfinUser: parent.Name });
  const plog = log.child({ jellyfinUser: parent.Name, child: child.Name });
  const session = await openSession(ctx, plog, parent, header);
  recordSession(ctx, plog, lock.parentId, lock.parentId, session.deviceId ?? deviceId);
  ctx.store.removeLock(deviceId);
  try {
    await ctx.jellyfin.logout(childHeader);
  } catch (err) {
    plog.warn({ reason: (err as Error).message }, 'child accounts: the child\'s session could not be closed');
  }
  plog.info('child accounts: back to the parent\'s profile');
  return { session: JSON.parse(session.body) as Record<string, unknown>, deviceId: session.deviceId ?? deviceId };
}

/**
 * A provider sign-in on a device handed to a child (signin.ts): the child's profile again, recorded
 * under the parent who handed the device over. Resolves with Jellyfin's AuthenticationResult, as is.
 */
export async function reopenChildProfile(ctx: KidsContext, log: FastifyBaseLogger, child: Child, lock: DeviceLock, deviceHeader: string): Promise<string> {
  const { session } = await childSession(ctx, log, child, deviceHeader);
  recordSession(ctx, log, lock.parentId, child.userId, session.deviceId ?? lock.deviceId);
  return session.body;
}

/** Sets the caller's parent code; replacing one asks for the current code. */
export function setParentPin(ctx: KidsContext, log: FastifyBaseLogger, user: JellyfinUser, pin: unknown, current: unknown): void {
  if (ctx.store.child(id(user.Id))) fail(log, 'forbidden', 'a child sets no parent code', { jellyfinUser: user.Name });
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) fail(log, 'invalid_pin', 'a malformed parent code');
  if (ctx.pins.has(id(user.Id))) {
    const check = ctx.pins.verify(id(user.Id), typeof current === 'string' ? current : '');
    if (check === 'locked') fail(log, 'pin_locked', 'parent code locked after wrong codes', { jellyfinUser: user.Name });
    if (check !== 'ok') fail(log, 'wrong_pin', 'replacing the parent code without the current one', { jellyfinUser: user.Name });
  }
  ctx.pins.set(id(user.Id), pin);
  log.info({ jellyfinUser: user.Name }, 'child accounts: parent code set');
}

/** An administrator forgets a parent's code (forgotten): the parent chooses a new one. */
export function resetParentPin(ctx: KidsContext, log: FastifyBaseLogger, parentId: string): boolean {
  const done = ctx.pins.clear(id(parentId));
  log.info({ parentId: id(parentId), done }, 'child accounts: parent code reset by an administrator');
  return done;
}

// ---- administration

/** Everything the "Comptes enfants" section shows. */
export async function adminOverview(ctx: KidsContext, log: FastifyBaseLogger) {
  const [users, libraries] = await Promise.all([
    jf(log, 'list users', () => ctx.jellyfin.listUsers()),
    jf(log, 'list libraries', () => ctx.jellyfin.libraries()),
  ]);
  const children = ctx.store.children();
  const childIds = new Set(children.map((c) => c.userId));
  const parentIds = new Set(children.flatMap((c) => c.parentIds));
  const nameOf = (userId: string) => users.find((u) => id(u.Id) === userId)?.Name ?? null;
  return {
    LibraryId: normalizeId(String(ctx.settings.get('ChildLibraryId') ?? '')),
    Libraries: libraries.map((l) => ({ Id: id(l.id), Name: l.name, CollectionType: l.collectionType })),
    DefaultQuotaBytes: ctx.settings.get('DefaultUserQuotaBytes') as number,
    ChildMediaExpiryDays: ctx.settings.get('ChildMediaExpiryDays') as number,
    Children: children.map((c) => ({
      UserId: c.userId, Name: nameOf(c.userId), MaxAge: c.maxAge, ParentIds: c.parentIds, ParentNames: c.parentIds.map(nameOf),
      ProviderUsername: c.providerUsername, QuotaBytes: ctx.store.quotaBytes(c.userId),
    })),
    Users: users.map((u) => ({
      Id: id(u.Id), Name: u.Name, IsAdministrator: u.Policy.IsAdministrator === true, IsChild: childIds.has(id(u.Id)), IsParent: parentIds.has(id(u.Id)),
      HasPin: parentIds.has(id(u.Id)) ? ctx.pins.has(id(u.Id)) : false,
    })),
  };
}

export interface ChildForm {
  name?: string;
  existingUserId?: string;
  parentIds: string[];
  maxAge: number;
  providerUsername: string | null;
  /** Bytes, 0 = unlimited; null: the group's or the default; undefined: unchanged. */
  quotaBytes?: number | null;
}

const isQuota = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);

function parentList(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const ids = v.map((x) => (typeof x === 'string' ? normalizeId(x) : null));
  return ids.every((x): x is string => x !== null) ? [...new Set(ids)] : null;
}

function providerOf(v: unknown): string | null | undefined {
  if (v === undefined || v === null) return null;
  return typeof v === 'string' && v.trim().length <= 150 ? v.trim().toLowerCase() || null : undefined;
}

/** The administrator's form for a new child, checked; null when malformed. */
export function parseChildForm(body: unknown): ChildForm | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const name = typeof b.Name === 'string' ? b.Name.trim() : undefined;
  const existing = typeof b.ExistingUserId === 'string' ? normalizeId(b.ExistingUserId) ?? undefined : undefined;
  if ((name ? 1 : 0) + (existing ? 1 : 0) !== 1) return null;
  if (name !== undefined && (name.length === 0 || name.length > 64)) return null;
  const parents = parentList(b.ParentIds);
  if (!parents || !isChildAge(b.MaxAge)) return null;
  const provider = providerOf(b.ProviderUsername);
  if (provider === undefined) return null;
  if (b.QuotaBytes !== undefined && !isQuota(b.QuotaBytes)) return null;
  return { name, existingUserId: existing, parentIds: parents, maxAge: b.MaxAge, providerUsername: provider, quotaBytes: b.QuotaBytes as number | null | undefined };
}

/** Parents: existing accounts, none a child, never the child itself. */
async function checkParents(ctx: KidsContext, log: FastifyBaseLogger, parentIds: string[], childUserId: string | null): Promise<void> {
  for (const parentId of parentIds) {
    const parent = await jf(log, 'get parent', () => ctx.jellyfin.getUser(parentId));
    if (!parent) fail(log, 'invalid_request', 'no such parent account', { parentId });
    if (ctx.store.child(parentId) || parentId === childUserId) fail(log, 'not_a_child_candidate', 'a child cannot be a parent', { parentId });
  }
}

function checkProvider(ctx: KidsContext, log: FastifyBaseLogger, username: string | null, childUserId: string | null): void {
  if (!username) return;
  const holder = ctx.store.childByProviderUsername(username);
  if (holder && holder.userId !== childUserId) fail(log, 'provider_username_taken', 'the provider account is another child\'s');
}

/** Creates a child account (or turns an existing one into a child) with its parents. */
export async function createChild(ctx: KidsContext, log: FastifyBaseLogger, form: ChildForm): Promise<string> {
  libraryOrFail(ctx, log);
  await checkParents(ctx, log, form.parentIds, form.existingUserId ?? null);
  checkProvider(ctx, log, form.providerUsername, null);

  let userId: string;
  let created = false;
  // A password the child already signs in with, when they do so at Jellyfin: theirs to keep.
  let ownPassword = false;
  if (form.existingUserId) {
    const user = await jf(log, 'get user', () => ctx.jellyfin.getUser(form.existingUserId!));
    if (!user) fail(log, 'invalid_request', 'no such account', { userId: form.existingUserId });
    userId = id(user.Id);
    if (user.Policy.IsAdministrator === true || ctx.store.child(userId) || ctx.store.childrenOf(userId).length > 0) {
      fail(log, 'not_a_child_candidate', 'an administrator, a child or a parent cannot become a child', { jellyfinUser: user.Name });
    }
    // A new random password, 12.1 being unable to say whether the account has one (password-check.ts); not where
    // passwords are signed in with: there, only an account found without one gets it.
    ownPassword = !ctx.accounts.signsIn && !(await jf(log, 'password check', () => acceptsEmptyPassword(ctx.jellyfin, user.Name)));
    if (!ownPassword) await jf(log, 'set password', () => ctx.jellyfin.setPassword(user.Id, randomPassword()));
  } else {
    try {
      // The password goes in the same call: the account never exists without one.
      userId = id(await ctx.jellyfin.createUser(form.name!, randomPassword()));
    } catch (err) {
      if (err instanceof JellyfinError && err.refused) fail(log, 'name_taken', 'Jellyfin refused the name', { name: form.name });
      return jellyfinFailure(log, err, 'create child');
    }
    created = true;
  }

  const child: Child = { userId, parentIds: form.parentIds, maxAge: form.maxAge, providerUsername: form.providerUsername, createdAt: ctx.now().toISOString() };
  try {
    const fresh = await jf(log, 'get child', () => ctx.jellyfin.getUser(userId));
    if (!fresh) throw new ApiError('jellyfin_unavailable');
    if (!ownPassword && await jf(log, 'password check', () => acceptsEmptyPassword(ctx.jellyfin, fresh.Name))) {
      log.warn({ jellyfinUser: fresh.Name }, 'child accounts: Jellyfin lets the child in without a password');
      throw new ApiError('jellyfin_unavailable');
    }
    // A new account does not download (decided 20/10/2026): the administrator allows it, account by account.
    if (created) await jf(log, 'child policy', () => ctx.jellyfin.updatePolicy(fresh.Id, { ...fresh.Policy, EnableContentDownloading: false }));
    await syncChildAccount(ctx, log, child);
    if (!ctx.store.add(child)) fail(log, 'provider_username_taken', 'the child could not be recorded (taken meanwhile)');
    if (form.quotaBytes !== undefined) ctx.store.setQuotaBytes(userId, form.quotaBytes);
  } catch (err) {
    if (created) {
      await ctx.jellyfin.deleteUser(userId).catch((e: unknown) => log.error({ userId, reason: (e as Error).message }, 'child accounts: could not remove the half-created child account; remove it by hand'));
    }
    throw err;
  }
  log.info({ childUserId: userId, parents: form.parentIds.length, created }, 'child accounts: child account added');
  return userId;
}

export interface ChildChanges {
  parentIds?: string[];
  maxAge?: number;
  providerUsername?: string | null;
  quotaBytes?: number | null;
}

/** The administrator's changes to a child, checked; null when malformed. */
export function parseChildChanges(body: unknown): ChildChanges | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const out: ChildChanges = {};
  if (b.ParentIds !== undefined) {
    const parents = parentList(b.ParentIds);
    if (!parents) return null;
    out.parentIds = parents;
  }
  if (b.MaxAge !== undefined) {
    if (!isChildAge(b.MaxAge)) return null;
    out.maxAge = b.MaxAge;
  }
  if (b.ProviderUsername !== undefined) {
    const provider = providerOf(b.ProviderUsername);
    if (provider === undefined) return null;
    out.providerUsername = provider;
  }
  if (b.QuotaBytes !== undefined) {
    if (!isQuota(b.QuotaBytes)) return null;
    out.quotaBytes = b.QuotaBytes;
  }
  return out;
}

export async function updateChild(ctx: KidsContext, log: FastifyBaseLogger, childUserId: string, changes: ChildChanges): Promise<void> {
  const child = ctx.store.child(id(childUserId));
  if (!child) fail(log, 'unknown_child', 'no such child', { childUserId });
  if (changes.parentIds !== undefined) await checkParents(ctx, log, changes.parentIds, child.userId);
  if (changes.providerUsername !== undefined) checkProvider(ctx, log, changes.providerUsername, child.userId);
  if (!ctx.store.update(child.userId, { parentIds: changes.parentIds, maxAge: changes.maxAge, providerUsername: changes.providerUsername })) {
    fail(log, 'provider_username_taken', 'the provider account is another child\'s');
  }
  if (changes.quotaBytes !== undefined) ctx.store.setQuotaBytes(child.userId, changes.quotaBytes);
  if (changes.providerUsername !== undefined && changes.providerUsername !== child.providerUsername) {
    // The account the child signed in with is no longer theirs: its link goes.
    ctx.accounts.unlink(child.userId);
  }
  if (changes.maxAge !== undefined) await syncChildAccount(ctx, log, ctx.store.child(child.userId)!);
  log.info({ childUserId: child.userId, changed: Object.keys(changes) }, 'child accounts: child changed');
}

/**
 * Deletes a child account (decided 02/10/2026: detaching a child deletes it): its Jellyfin account first, so that
 * nothing changes when Jellyfin refuses; then its requests in flight (withdrawn from Radarr/Sonarr), its record and
 * parents, its provider account, the devices handed to it and its sessions. What it owns already stays on the
 * server, as for any account that is gone; its history and its lists go with the Jellyfin account.
 */
export async function deleteChild(ctx: KidsContext, log: FastifyBaseLogger, childUserId: string): Promise<void> {
  const child = ctx.store.child(id(childUserId));
  if (!child) fail(log, 'unknown_child', 'no such child', { childUserId });
  try {
    await ctx.jellyfin.deleteUser(child.userId);
  } catch (err) {
    // Already gone from Jellyfin: the rest is still to clean.
    if (!(err instanceof JellyfinError && err.status === 404)) jellyfinFailure(log, err, 'delete child');
  }
  const withdrawn = ctx.withdrawRequests?.(child.userId) ?? 0;
  ctx.store.remove(child.userId);
  ctx.accounts.unlink(child.userId);
  ctx.store.removeLocksOf(child.userId);
  ctx.accounts.forgetSessions(child.userId, ctx.now().toISOString());
  log.info({ childUserId: child.userId, withdrawn }, 'child accounts: child deleted, with its Jellyfin account');
}

/** Chooses the Enfants library, then puts every child under it; resolves with the children that failed. */
export async function setLibrary(ctx: KidsContext, log: FastifyBaseLogger, libraryId: string): Promise<string[]> {
  const libraries = await jf(log, 'list libraries', () => ctx.jellyfin.libraries());
  const wanted = id(libraryId);
  if (!libraries.some((l) => id(l.id) === wanted)) fail(log, 'invalid_request', 'no such library', { libraryId });
  ctx.settings.update({ ChildLibraryId: wanted });
  const failed: string[] = [];
  for (const child of ctx.store.children()) {
    try {
      await syncChildAccount(ctx, log, child);
    } catch {
      failed.push(child.userId);
    }
  }
  log.info({ libraryId: wanted, failed: failed.length }, 'child accounts: Enfants library chosen');
  return failed;
}
