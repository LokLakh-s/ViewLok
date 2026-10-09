// Read-modify-write of JellyCrowd's configuration, field by field.
//
// Jellyfin replaces the whole configuration on every POST (config.ts), so a screen never
// posts what it loaded. A save is a list of operations - "this field went from A to B",
// "this member's quota", "this member joins that group" - applied to the configuration as
// it is on the server right before the POST (JellyCrowd's own panel re-reads it too,
// Web/admin.js:339-354). Everything else is sent back exactly as the server has it,
// secrets included: ViewLok never holds them on screen (redact), it only sends back what
// the server just gave.
//
// An operation on a field that changed elsewhere since the screen loaded it is a
// conflict: nothing is saved, the screen says which settings, and reloads them.

import { sameId } from '../requests';
import { isSecretKey, type ConfigKey, type ConfigSnapshot, type PluginConfiguration, type RedactedSecret, type UserGroup, type UserQuotaOverride } from './config';

type Json = Record<string, unknown>;

/** A short, non-reversible fingerprint (FNV-1a, 32 bits, plus the length): enough to notice a change. */
export function fingerprint(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${value.length}:${h.toString(16).padStart(8, '0')}`;
}

export function redactSecret(value: unknown): RedactedSecret {
  const text = typeof value === 'string' ? value : '';
  return { redacted: true, set: text.length > 0, fingerprint: text ? fingerprint(text) : '' };
}

export const isRedacted = (value: unknown): value is RedactedSecret =>
  typeof value === 'object' && value !== null && (value as { redacted?: unknown }).redacted === true;

/** The configuration as screens may hold it: every secret replaced by whether it is set. */
export function redact(config: PluginConfiguration | Json): ConfigSnapshot {
  const out: Json = {};
  for (const [key, value] of Object.entries(config)) out[key] = isSecretKey(key) ? redactSecret(value) : clone(value);
  return out as ConfigSnapshot;
}

/** A value as the snapshot holds it (a secret: redacted), to compare with an operation's "from". */
export const snapshotValue = (key: string, value: unknown): unknown => (isSecretKey(key) ? redactSecret(value) : value);

const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

/** JSON equality; an absent value equals null. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === undefined || a === null) return b === undefined || b === null;
  if (b === undefined || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => sameValue(x, bb[i]));
  }
  const ka = Object.keys(a as Json).filter((k) => (a as Json)[k] !== undefined && (a as Json)[k] !== null);
  const kb = Object.keys(b as Json).filter((k) => (b as Json)[k] !== undefined && (b as Json)[k] !== null);
  return ka.length === kb.length && ka.every((k) => sameValue((a as Json)[k], (b as Json)[k]));
}

// ---- per-user overrides (Models/UserQuotaOverride.cs)

export const OVERRIDE_FIELDS = ['QuotaBytes', 'CanRequest', 'AutoApprove', 'MaxRequestsPerPeriod', 'PluginAccess'] as const;
export type OverrideField = (typeof OVERRIDE_FIELDS)[number];

/**
 * A field of an override as it behaves (Web/admin.js:863-871): CanRequest is true unless
 * false, AutoApprove false unless true, the others absent unless set.
 */
export function overrideValue(entry: Partial<UserQuotaOverride> | undefined, field: OverrideField): number | boolean | undefined {
  const v = entry?.[field];
  if (field === 'CanRequest') return v !== false;
  if (field === 'AutoApprove') return v === true;
  return v === null || v === undefined ? undefined : (v as number | boolean);
}

/** Whether a field at this value is its default (JellyCrowd stores no entry for an all-default member, Web/admin.js:950-975). */
const overrideIsDefault = (field: OverrideField, v: unknown) =>
  field === 'CanRequest' ? v !== false : field === 'AutoApprove' ? v !== true : v === undefined || v === null;

// ---- groups (Models/UserGroup.cs)

export const GROUP_FIELDS = ['Name', 'QuotaBytes', 'CanRequest', 'AutoApprove', 'MaxRequestsPerPeriod', 'PluginAccess', 'ChildMode', 'ChildMaxAge'] as const;
export type GroupField = (typeof GROUP_FIELDS)[number];

/** A field of a group as it behaves: the nullable ones absent unless set, ChildMode false and ChildMaxAge 0 by default. */
export function groupValue(group: Partial<UserGroup> | undefined, field: GroupField): string | number | boolean | undefined {
  const v = group?.[field];
  if (field === 'Name') return typeof v === 'string' ? v : '';
  if (field === 'ChildMode') return v === true;
  if (field === 'ChildMaxAge') return typeof v === 'number' ? v : 0;
  return v === null || v === undefined ? undefined : (v as number | boolean);
}

const idKey = (id: string) => id.replace(/-/g, '').toLowerCase();

// ---- operations

export type SettingsOp =
  /** A whole setting: `from` is the snapshot's value (a RedactedSecret for a secret). */
  | { kind: 'set'; key: ConfigKey; from: unknown; to: unknown }
  /** One field of one member's override (`to` undefined: back to the default). */
  | { kind: 'override'; userId: string; field: OverrideField; from: unknown; to: number | boolean | undefined }
  /** A new group. */
  | { kind: 'groupAdd'; group: UserGroup }
  /** A group deleted. */
  | { kind: 'groupRemove'; groupId: string }
  /** One field of a group. */
  | { kind: 'groupSet'; groupId: string; field: GroupField; from: unknown; to: string | number | boolean | undefined }
  /** A member joins (and so leaves any other group) or leaves a group. */
  | { kind: 'groupMember'; groupId: string; userId: string; member: boolean }
  /** A library granted to a group, or taken away. */
  | { kind: 'groupLibrary'; groupId: string; libraryId: string; granted: boolean };

/** A setting that changed elsewhere since the screen loaded it. */
export interface SettingsConflict {
  key: ConfigKey;
  userId?: string;
  groupId?: string;
  field?: string;
}

export type MergeResult = { ok: true; config: Json } | { ok: false; conflicts: SettingsConflict[] };

function applyOverride(next: Json, op: Extract<SettingsOp, { kind: 'override' }>, conflicts: SettingsConflict[]): void {
  const list = Array.isArray(next.QuotaOverrides) ? (next.QuotaOverrides as UserQuotaOverride[]) : [];
  next.QuotaOverrides = list;
  let entry = list.find((o) => sameId(o.UserId, op.userId));
  if (!sameValue(overrideValue(entry, op.field), op.from)) {
    conflicts.push({ key: 'QuotaOverrides', userId: op.userId, field: op.field });
    return;
  }
  if (!entry) {
    if (overrideIsDefault(op.field, op.to)) return;
    entry = { UserId: op.userId };
    list.push(entry);
  }
  const record = entry as unknown as Json;
  if (overrideIsDefault(op.field, op.to)) delete record[op.field];
  else record[op.field] = op.to;
  // An entry back to every default is dropped (fields ViewLok does not know keep it).
  if (Object.keys(record).every((k) => k === 'UserId' || ((OVERRIDE_FIELDS as readonly string[]).includes(k) && overrideIsDefault(k as OverrideField, record[k])))) {
    next.QuotaOverrides = list.filter((o) => o !== entry);
  }
}

function groupsOf(next: Json): UserGroup[] {
  if (!Array.isArray(next.UserGroups)) next.UserGroups = [];
  return next.UserGroups as UserGroup[];
}

/** One group per member (Web/admin.js:1167-1173): joining a group leaves every other. */
function leaveOtherGroups(groups: UserGroup[], groupId: string, userId: string): void {
  for (const g of groups) {
    if (idKey(g.Id) !== idKey(groupId) && Array.isArray(g.Members)) g.Members = g.Members.filter((m) => !sameId(m, userId));
  }
}

function applyGroupOp(next: Json, op: Exclude<SettingsOp, { kind: 'set' | 'override' }>, conflicts: SettingsConflict[]): void {
  const groups = groupsOf(next);
  if (op.kind === 'groupAdd') {
    groups.push(clone(op.group));
    for (const m of op.group.Members) leaveOtherGroups(groups, op.group.Id, m);
    return;
  }
  if (op.kind === 'groupRemove') {
    next.UserGroups = groups.filter((g) => idKey(g.Id) !== idKey(op.groupId));
    return;
  }
  const group = groups.find((g) => idKey(g.Id) === idKey(op.groupId));
  if (!group) {
    // Deleted elsewhere: nothing to apply this to.
    conflicts.push({ key: 'UserGroups', groupId: op.groupId });
    return;
  }
  const record = group as unknown as Json;
  if (op.kind === 'groupSet') {
    if (!sameValue(groupValue(group, op.field), op.from)) {
      conflicts.push({ key: 'UserGroups', groupId: op.groupId, field: op.field });
      return;
    }
    if (op.to === undefined) delete record[op.field];
    else record[op.field] = op.to;
  } else if (op.kind === 'groupMember') {
    const members = Array.isArray(group.Members) ? group.Members : [];
    if (op.member) {
      leaveOtherGroups(groups, op.groupId, op.userId);
      group.Members = members.some((m) => sameId(m, op.userId)) ? members : [...members, op.userId];
    } else {
      group.Members = members.filter((m) => !sameId(m, op.userId));
    }
  } else {
    const libs = Array.isArray(group.LibraryIds) ? group.LibraryIds : [];
    group.LibraryIds = op.granted
      ? (libs.some((l) => idKey(l) === idKey(op.libraryId)) ? libs : [...libs, op.libraryId])
      : libs.filter((l) => idKey(l) !== idKey(op.libraryId));
  }
}

/**
 * The configuration to post: `live` (just read from the server) with the operations
 * applied, or the conflicts. `live` itself is left untouched.
 */
export function applyOps(live: PluginConfiguration | Json, ops: readonly SettingsOp[]): MergeResult {
  const next = clone(live) as Json;
  const conflicts: SettingsConflict[] = [];
  for (const op of ops) {
    if (op.kind === 'set') {
      if (!sameValue(snapshotValue(op.key, next[op.key]), op.from)) conflicts.push({ key: op.key });
      else next[op.key] = clone(op.to);
    } else if (op.kind === 'override') {
      applyOverride(next, op, conflicts);
    } else {
      applyGroupOp(next, op, conflicts);
    }
  }
  return conflicts.length ? { ok: false, conflicts } : { ok: true, config: next };
}

/** The settings an operation list touches (for the screen's "N changes" and the tests). */
export function touchedKeys(ops: readonly SettingsOp[]): ConfigKey[] {
  const keys = new Set<ConfigKey>();
  for (const op of ops) keys.add(op.kind === 'set' ? op.key : op.kind === 'override' ? 'QuotaOverrides' : 'UserGroups');
  return [...keys];
}
