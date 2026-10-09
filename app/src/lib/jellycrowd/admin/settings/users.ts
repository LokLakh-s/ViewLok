// "Utilisateurs" of JellyCrowd's panel, without React: the per-user overrides
// (Web/admin.js:758-975, Models/UserQuotaOverride.cs) and the groups (977-1241,
// Models/UserGroup.cs), as drafts the screens edit and as the operations a save sends
// (./merge.ts): only the fields, members and libraries that changed.

import type { Key } from '@/i18n';
import { sameId } from '../requests';
import type { UserGroup, UserQuotaOverride } from './config';
import { formatNumber, GIB, parseDecimal, parseInteger } from './form';
import { groupValue, overrideValue, type GroupField, type OverrideField, type SettingsOp } from './merge';

export type Access = '' | 'on' | 'off';
export type TriState = '' | 'yes' | 'no';

const accessOf = (v: boolean | null | undefined): Access => (v === true ? 'on' : v === false ? 'off' : '');
const accessValue = (a: Access) => (a === 'on' ? true : a === 'off' ? false : undefined);
const triOf = (v: boolean | null | undefined): TriState => (v === true ? 'yes' : v === false ? 'no' : '');
const triValue = (s: TriState) => (s === 'yes' ? true : s === 'no' ? false : undefined);

type Invalid = { error: Key };
const gibOrEmpty = (text: string): number | undefined | Invalid => {
  if (!text.trim()) return undefined;
  const n = parseDecimal(text);
  return n === null ? { error: 'settings.errors.number' } : Math.round(n * GIB);
};
const intOrEmpty = (text: string): number | undefined | Invalid => {
  if (!text.trim()) return undefined;
  const n = parseInteger(text);
  return n === null ? { error: 'settings.errors.integer' } : n;
};
const invalid = (v: unknown): v is Invalid => typeof v === 'object' && v !== null && 'error' in v;

// ---- per user

/** One member's row: empty quota or cap = the default (group, then global); 0 GiB = unlimited. */
export interface UserRow {
  quota: string;
  canRequest: boolean;
  autoApprove: boolean;
  cap: string;
  access: Access;
}

export function rowOf(entry: Partial<UserQuotaOverride> | undefined): UserRow {
  const quota = overrideValue(entry, 'QuotaBytes');
  const cap = overrideValue(entry, 'MaxRequestsPerPeriod');
  return {
    quota: typeof quota === 'number' ? formatNumber(quota / GIB) : '',
    canRequest: overrideValue(entry, 'CanRequest') === true,
    autoApprove: overrideValue(entry, 'AutoApprove') === true,
    cap: typeof cap === 'number' ? String(cap) : '',
    access: accessOf(entry?.PluginAccess),
  };
}

export const overrideOf = (overrides: readonly UserQuotaOverride[] | undefined, userId: string) =>
  (overrides ?? []).find((o) => sameId(o.UserId, userId));

export type RowErrors = Partial<Record<'quota' | 'cap', Key>>;

/**
 * The operations for one member's row: one per field changed, from what the screen loaded
 * (`base`) to the new value. Errors stop the row.
 */
export function rowOps(userId: string, base: Partial<UserQuotaOverride> | undefined, initial: UserRow, row: UserRow): { ops: SettingsOp[]; errors: RowErrors } {
  const ops: SettingsOp[] = [];
  const errors: RowErrors = {};
  const push = (field: OverrideField, to: number | boolean | undefined) =>
    ops.push({ kind: 'override', userId, field, from: overrideValue(base, field), to });
  if (row.quota.trim() !== initial.quota.trim()) {
    const v = gibOrEmpty(row.quota);
    if (invalid(v)) errors.quota = v.error;
    else push('QuotaBytes', v);
  }
  if (row.canRequest !== initial.canRequest) push('CanRequest', row.canRequest);
  if (row.autoApprove !== initial.autoApprove) push('AutoApprove', row.autoApprove);
  if (row.cap.trim() !== initial.cap.trim()) {
    const v = intOrEmpty(row.cap);
    if (invalid(v)) errors.cap = v.error;
    else push('MaxRequestsPerPeriod', v);
  }
  if (row.access !== initial.access) push('PluginAccess', accessValue(row.access));
  return { ops: errors.quota || errors.cap ? [] : ops, errors };
}

/** The properties the bulk edit sets (Web/admin.js:788-789). */
export const BULK_PROPS = ['quota', 'canRequest', 'autoApprove', 'cap', 'access'] as const;
export type BulkProp = (typeof BULK_PROPS)[number];

/**
 * The bulk edit: one property, one value, on every selected row (Web/admin.js:816-829).
 * Like JellyCrowd's, it only fills the rows: "Enregistrer" saves them.
 */
export function applyBulk(rows: Record<string, UserRow>, selected: readonly string[], prop: BulkProp, value: string): Record<string, UserRow> {
  const next = { ...rows };
  for (const id of selected) {
    const row = next[id];
    if (!row) continue;
    if (prop === 'quota') next[id] = { ...row, quota: value };
    else if (prop === 'cap') next[id] = { ...row, cap: value };
    else if (prop === 'canRequest') next[id] = { ...row, canRequest: value === 'yes' };
    else if (prop === 'autoApprove') next[id] = { ...row, autoApprove: value === 'yes' };
    else next[id] = { ...row, access: value as Access };
  }
  return next;
}

/** Whether a save takes the plugin away from members (asked first): access set to "never". */
export function accessRemoved(initial: Record<string, UserRow>, rows: Record<string, UserRow>): string[] {
  return Object.keys(rows).filter((id) => rows[id]!.access === 'off' && initial[id]?.access !== 'off');
}

// ---- groups

export const CHILD_AGES = ['0', '10', '12', '16'] as const;

export interface GroupDraft {
  id: string;
  /** Created on this screen, not saved yet. */
  isNew: boolean;
  name: string;
  quota: string;
  canRequest: TriState;
  autoApprove: TriState;
  cap: string;
  access: Access;
  childMode: boolean;
  childMaxAge: string;
  members: string[];
  libraryIds: string[];
}

export function groupDraftOf(g: UserGroup): GroupDraft {
  const quota = groupValue(g, 'QuotaBytes');
  const cap = groupValue(g, 'MaxRequestsPerPeriod');
  return {
    id: g.Id,
    isNew: false,
    name: g.Name ?? '',
    quota: typeof quota === 'number' ? formatNumber(quota / GIB) : '',
    canRequest: triOf(g.CanRequest),
    autoApprove: triOf(g.AutoApprove),
    cap: typeof cap === 'number' ? String(cap) : '',
    access: accessOf(g.PluginAccess),
    childMode: g.ChildMode === true,
    childMaxAge: String(groupValue(g, 'ChildMaxAge')),
    members: [...(g.Members ?? [])],
    libraryIds: [...(g.LibraryIds ?? [])],
  };
}

export function newGroupDraft(id: string): GroupDraft {
  return { id, isNew: true, name: '', quota: '', canRequest: '', autoApprove: '', cap: '', access: '', childMode: false, childMaxAge: '0', members: [], libraryIds: [] };
}

/** A random group id (JellyCrowd: crypto.randomUUID, Web/admin.js:1010-1016), as Jellyfin writes Guids. */
export function newGroupId(random: () => number = Math.random): string {
  const c = typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : null;
  if (c) return c.replace(/-/g, '');
  return Array.from({ length: 32 }, (_, i) => (i === 12 ? '4' : i === 16 ? ((random() * 4) | 8).toString(16) : ((random() * 16) | 0).toString(16))).join('');
}

export type GroupErrors = Partial<Record<'quota' | 'cap', Key>>;

/** The values of a group's fields (Web/catalog.lib.js buildGroupRecord's rules), or what is invalid. */
function groupFields(d: GroupDraft): { values: Partial<Record<GroupField, string | number | boolean | undefined>>; errors: GroupErrors } {
  const errors: GroupErrors = {};
  const quota = gibOrEmpty(d.quota);
  const cap = intOrEmpty(d.cap);
  if (invalid(quota)) errors.quota = quota.error;
  if (invalid(cap)) errors.cap = cap.error;
  const age = parseInt(d.childMaxAge, 10);
  return {
    values: {
      Name: d.name.trim(),
      QuotaBytes: invalid(quota) ? undefined : quota,
      CanRequest: triValue(d.canRequest),
      AutoApprove: triValue(d.autoApprove),
      MaxRequestsPerPeriod: invalid(cap) ? undefined : cap,
      PluginAccess: accessValue(d.access),
      // The age only counts in child mode (buildGroupRecord drops it otherwise).
      ChildMode: d.childMode ? true : undefined,
      ChildMaxAge: d.childMode ? (Number.isNaN(age) ? 0 : age) : undefined,
    },
    errors,
  };
}

/** A new group as JellyCrowd stores it (unset fields left out). */
export function groupRecord(d: GroupDraft): UserGroup {
  const { values } = groupFields(d);
  const g: Record<string, unknown> = { Id: d.id, Name: values.Name, Members: [...d.members], LibraryIds: [...d.libraryIds] };
  for (const [k, v] of Object.entries(values)) if (k !== 'Name' && v !== undefined) g[k] = v;
  return g as unknown as UserGroup;
}

const COMPARED: GroupField[] = ['Name', 'QuotaBytes', 'CanRequest', 'AutoApprove', 'MaxRequestsPerPeriod', 'PluginAccess', 'ChildMode', 'ChildMaxAge'];

/** A field's value as merge.ts compares it (ChildMode false and ChildMaxAge 0 when unset). */
const normalized = (field: GroupField, v: string | number | boolean | undefined) =>
  field === 'ChildMode' ? v === true : field === 'ChildMaxAge' ? (typeof v === 'number' ? v : 0) : v;

const idKey = (id: string) => id.replace(/-/g, '').toLowerCase();

/**
 * The operations of a groups save: groups added and removed, fields changed, members and
 * libraries added or taken away. `base` is the configuration's groups as loaded.
 */
export function groupOps(base: readonly UserGroup[], initial: readonly GroupDraft[], drafts: readonly GroupDraft[]): { ops: SettingsOp[]; errors: Record<string, GroupErrors> } {
  const ops: SettingsOp[] = [];
  const errors: Record<string, GroupErrors> = {};
  const kept = new Set(drafts.map((d) => idKey(d.id)));
  for (const g of initial) if (!kept.has(idKey(g.id))) ops.push({ kind: 'groupRemove', groupId: g.id });
  for (const d of drafts) {
    const { values, errors: e } = groupFields(d);
    if (e.quota || e.cap) {
      errors[d.id] = e;
      continue;
    }
    if (d.isNew) {
      ops.push({ kind: 'groupAdd', group: groupRecord(d) });
      continue;
    }
    const before = initial.find((g) => idKey(g.id) === idKey(d.id));
    const loaded = base.find((g) => idKey(g.Id) === idKey(d.id));
    if (!before) continue;
    const was = groupFields(before).values;
    for (const field of COMPARED) {
      const to = normalized(field, values[field]);
      if (to === normalized(field, was[field])) continue;
      ops.push({ kind: 'groupSet', groupId: d.id, field, from: groupValue(loaded, field), to: field === 'ChildMode' ? (to === true ? true : undefined) : to });
    }
    for (const m of d.members) if (!before.members.some((x) => sameId(x, m))) ops.push({ kind: 'groupMember', groupId: d.id, userId: m, member: true });
    for (const m of before.members) if (!d.members.some((x) => sameId(x, m))) ops.push({ kind: 'groupMember', groupId: d.id, userId: m, member: false });
    for (const l of d.libraryIds) if (!before.libraryIds.some((x) => idKey(x) === idKey(l))) ops.push({ kind: 'groupLibrary', groupId: d.id, libraryId: l, granted: true });
    for (const l of before.libraryIds) if (!d.libraryIds.some((x) => idKey(x) === idKey(l))) ops.push({ kind: 'groupLibrary', groupId: d.id, libraryId: l, granted: false });
  }
  return { ops, errors };
}

/** Ticks a member in a group: one group per member, so the others lose them (Web/admin.js:1167-1173). */
export function setMember(drafts: readonly GroupDraft[], groupId: string, userId: string, on: boolean): GroupDraft[] {
  return drafts.map((d) => {
    if (idKey(d.id) === idKey(groupId)) {
      const has = d.members.some((m) => sameId(m, userId));
      if (on && !has) return { ...d, members: [...d.members, userId] };
      if (!on && has) return { ...d, members: d.members.filter((m) => !sameId(m, userId)) };
      return d;
    }
    return on && d.members.some((m) => sameId(m, userId)) ? { ...d, members: d.members.filter((m) => !sameId(m, userId)) } : d;
  });
}

/** Whether a groups save takes the plugin away from a group's members (asked first). */
export function groupsRemovingAccess(initial: readonly GroupDraft[], drafts: readonly GroupDraft[]): GroupDraft[] {
  return drafts.filter((d) => d.access === 'off' && initial.find((g) => idKey(g.id) === idKey(d.id))?.access !== 'off');
}

/** Whether a group has changes not saved yet. */
export function groupDirty(initial: readonly GroupDraft[], d: GroupDraft): boolean {
  const before = initial.find((g) => idKey(g.id) === idKey(d.id));
  return !before || JSON.stringify(before) !== JSON.stringify(d);
}
