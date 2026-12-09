// ViewLok's settings for the administration screens, in the shape the app's settings screens
// already hold (app/src/lib/jellycrowd/admin/settings/: config.ts, merge.ts):
//   - read: every setting, each secret replaced by { redacted, set, fingerprint } (never its value),
//     with the per-member overrides, the groups and the child accounts;
//   - write: the screen's list of operations ("this field went from A to B", "this member's
//     quota", "this member joins that group"…), applied to the settings as they are now, all or
//     nothing; an operation on a value that changed elsewhere since the screen loaded it is a
//     conflict, and nothing is written.
// The operations are merge.ts's, applied here on the server: the app no longer reads the whole
// configuration, secrets included, to post it back as it did with JellyCrowd's.
//
// The fingerprint is an HMAC of the value under a key the server keeps (server_keys): it tells a
// change, and nothing about the value.
//
// Groups: the 1.5 "child mode" of a group, which the 0.6.0 app can still set, makes its members
// child accounts with the group's age and no parent, as JellyCrowd 1.6 does when it loads
// (JC/Plugin.cs:27-39, ChildAccountPolicy.MigrateChildGroups :66-82), at once here.

import { createHmac, randomBytes } from 'node:crypto';
import { brand } from '../brand/index.js';
import type { Db } from '../db.js';
import { normalizeId } from '../jellyfin.js';
import type { MemberPolicy } from '../members/policy.js';
import { coerce, DEFINITIONS, isSetting, SECRET_KEYS, SettingsError, type SettingsStore } from '../settings.js';

type Json = Record<string, unknown>;

export function fingerprintKey(db: Db): Buffer {
  const row = db.prepare("SELECT value FROM server_keys WHERE name = 'settings-fingerprint'").get() as { value: string } | undefined;
  if (row) return Buffer.from(row.value, 'hex');
  const key = randomBytes(32);
  db.prepare("INSERT OR IGNORE INTO server_keys (name, value) VALUES ('settings-fingerprint', ?)").run(key.toString('hex'));
  return Buffer.from((db.prepare("SELECT value FROM server_keys WHERE name = 'settings-fingerprint'").get() as { value: string }).value, 'hex');
}

/** JSON equality; an absent value equals null (merge.ts sameValue). */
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

// ---- the data lists, as JellyCrowd's configuration held them

interface OverrideEntry {
  UserId: string;
  QuotaBytes?: number | null;
  CanRequest?: boolean | null;
  AutoApprove?: boolean | null;
  MaxRequestsPerPeriod?: number | null;
  PluginAccess?: boolean | null;
}

interface GroupEntry {
  Id: string;
  Name: string;
  Members: string[];
  QuotaBytes?: number | null;
  CanRequest?: boolean | null;
  AutoApprove?: boolean | null;
  MaxRequestsPerPeriod?: number | null;
  PluginAccess?: boolean | null;
  LibraryIds: string[];
  ChildMode?: boolean;
  ChildMaxAge?: number;
}

export const OVERRIDE_FIELDS = ['QuotaBytes', 'CanRequest', 'AutoApprove', 'MaxRequestsPerPeriod', 'PluginAccess'] as const;
type OverrideField = (typeof OVERRIDE_FIELDS)[number];
export const GROUP_FIELDS = ['Name', 'QuotaBytes', 'CanRequest', 'AutoApprove', 'MaxRequestsPerPeriod', 'PluginAccess', 'ChildMode', 'ChildMaxAge'] as const;
type GroupField = (typeof GROUP_FIELDS)[number];

// merge.ts overrideValue / overrideIsDefault (JellyCrowd's panel, Web/admin.js:863-871, 950-975).
function overrideValue(entry: OverrideEntry | undefined, f: OverrideField): unknown {
  const v = entry?.[f];
  if (f === 'CanRequest') return v !== false;
  if (f === 'AutoApprove') return v === true;
  return v === null || v === undefined ? undefined : v;
}
const overrideIsDefault = (f: OverrideField, v: unknown) => (f === 'CanRequest' ? v !== false : f === 'AutoApprove' ? v !== true : v === undefined || v === null);

// merge.ts groupValue.
function groupValue(g: GroupEntry | undefined, f: GroupField): unknown {
  const v = g?.[f];
  if (f === 'Name') return typeof v === 'string' ? v : '';
  if (f === 'ChildMode') return v === true;
  if (f === 'ChildMaxAge') return typeof v === 'number' ? v : 0;
  return v === null || v === undefined ? undefined : v;
}

export type Conflict = { key: string; userId?: string; groupId?: string; field?: string };

export class SettingsAdmin {
  private readonly key: Buffer;

  constructor(private readonly db: Db, private readonly settings: SettingsStore, private readonly policy: MemberPolicy) {
    this.key = fingerprintKey(db);
  }

  fingerprint = (value: string) => createHmac('sha256', this.key).update(value).digest('hex').slice(0, 16);

  /** What the screens hold. */
  snapshot(): Json {
    const view = this.settings.adminView(this.fingerprint) as Json;
    delete view.LastReportReminderUtc;
    const reminder = this.settings.get('LastReportReminderUtc');
    return {
      ...view,
      ...(reminder ? { LastReportReminderUtc: reminder } : {}),
      QuotaOverrides: this.overrides(),
      UserGroups: this.groups(),
      ChildAccounts: this.db.prepare('SELECT user_id FROM child_accounts ORDER BY rowid').all().map((r) => {
        const c = this.policy.childOf((r as { user_id: string }).user_id)!;
        return { UserId: c.userId, ParentIds: c.parentIds, MaxAge: c.maxAge };
      }),
    };
  }

  private overrides(): OverrideEntry[] {
    return this.policy.overrides().map((o) => clean({
      UserId: o.userId, QuotaBytes: o.quotaBytes, CanRequest: o.canRequest, AutoApprove: o.autoApprove, MaxRequestsPerPeriod: o.maxRequestsPerPeriod, PluginAccess: o.pluginAccess,
    }) as unknown as OverrideEntry);
  }

  private groups(): GroupEntry[] {
    return this.policy.groups().map((g) => clean({
      Id: g.id, Name: g.name, Members: g.members, QuotaBytes: g.quotaBytes, CanRequest: g.canRequest, AutoApprove: g.autoApprove,
      MaxRequestsPerPeriod: g.maxRequestsPerPeriod, PluginAccess: g.pluginAccess, LibraryIds: g.libraryIds, ChildMode: false, ChildMaxAge: 0,
    }) as unknown as GroupEntry);
  }

  /**
   * Applies a screen's operations; all or nothing. Resolves with the conflicts (nothing written)
   * or null; throws a SettingsError for a value that does not fit (never quoting it).
   */
  apply(ops: unknown[]): Conflict[] | null {
    return this.db.transaction(() => {
      const conflicts: Conflict[] = [];
      const problems: string[] = [];
      const patch: Json = {};
      const view = this.settings.adminView(this.fingerprint) as Json;
      const overrides = this.overrides();
      let groups = this.groups();
      let listsTouched = false;

      const leaveOtherGroups = (groupId: string, userId: string) => {
        for (const g of groups) if (g.Id !== groupId) g.Members = g.Members.filter((m) => m !== userId);
      };

      for (const raw of ops) {
        const op = (typeof raw === 'object' && raw !== null ? raw : {}) as Json;
        switch (op.kind) {
          case 'set': {
            const key = String(op.key);
            if (!isSetting(key) || key === 'LastReportReminderUtc') {
              problems.push(`${key}: not a setting of ${brand.name}`);
              break;
            }
            if (!sameValue(view[key], op.from)) conflicts.push({ key });
            else patch[key] = op.to;
            break;
          }
          case 'override': {
            listsTouched = true;
            const userId = normalizeId(String(op.userId ?? ''));
            const f = op.field as OverrideField;
            if (!userId || !OVERRIDE_FIELDS.includes(f)) {
              problems.push('QuotaOverrides: invalid operation');
              break;
            }
            let entry = overrides.find((o) => o.UserId === userId);
            if (!sameValue(overrideValue(entry, f), op.from)) {
              conflicts.push({ key: 'QuotaOverrides', userId, field: f });
              break;
            }
            const problem = checkField(f, op.to);
            if (problem) {
              problems.push(`QuotaOverrides.${f}: ${problem}`);
              break;
            }
            if (!entry) {
              if (overrideIsDefault(f, op.to)) break;
              entry = { UserId: userId };
              overrides.push(entry);
            }
            if (overrideIsDefault(f, op.to)) delete entry[f];
            else (entry as unknown as Json)[f] = op.to;
            if (OVERRIDE_FIELDS.every((k) => overrideIsDefault(k, entry![k]))) overrides.splice(overrides.indexOf(entry), 1);
            break;
          }
          case 'groupAdd': {
            listsTouched = true;
            const g = op.group as Json | undefined;
            const id = normalizeId(String(g?.Id ?? ''));
            if (!g || !id || groups.some((x) => x.Id === id)) {
              problems.push('UserGroups: invalid group');
              break;
            }
            const members = Array.isArray(g.Members) ? [...new Set(g.Members.flatMap((m) => normalizeId(String(m)) ?? []))] : [];
            const entry: GroupEntry = { Id: id, Name: typeof g.Name === 'string' ? g.Name : '', Members: members, LibraryIds: Array.isArray(g.LibraryIds) ? g.LibraryIds.filter((l): l is string => typeof l === 'string') : [] };
            for (const f of GROUP_FIELDS) {
              if (f === 'Name' || g[f] === undefined || g[f] === null) continue;
              const problem = checkField(f, g[f]);
              if (problem) problems.push(`UserGroups.${f}: ${problem}`);
              else (entry as unknown as Json)[f] = g[f];
            }
            groups.push(entry);
            for (const m of members) leaveOtherGroups(id, m);
            break;
          }
          case 'groupRemove': {
            listsTouched = true;
            const id = normalizeId(String(op.groupId ?? ''));
            groups = groups.filter((g) => g.Id !== id);
            break;
          }
          default: {
            if (op.kind !== 'groupSet' && op.kind !== 'groupMember' && op.kind !== 'groupLibrary') {
              problems.push('unknown operation');
              break;
            }
            listsTouched = true;
            const id = normalizeId(String(op.groupId ?? ''));
            const group = groups.find((g) => g.Id === id);
            if (!group) {
              // Deleted elsewhere: nothing to apply this to.
              conflicts.push({ key: 'UserGroups', groupId: String(op.groupId ?? '') });
              break;
            }
            if (op.kind === 'groupSet') {
              const f = op.field as GroupField;
              if (!GROUP_FIELDS.includes(f)) {
                problems.push('UserGroups: invalid field');
                break;
              }
              if (!sameValue(groupValue(group, f), op.from)) {
                conflicts.push({ key: 'UserGroups', groupId: group.Id, field: f });
                break;
              }
              const problem = op.to === undefined ? null : checkField(f, op.to);
              if (problem) {
                problems.push(`UserGroups.${f}: ${problem}`);
                break;
              }
              if (op.to === undefined || op.to === null) delete (group as unknown as Json)[f];
              else (group as unknown as Json)[f] = op.to;
            } else if (op.kind === 'groupMember') {
              const userId = normalizeId(String(op.userId ?? ''));
              if (!userId) {
                problems.push('UserGroups: invalid member');
                break;
              }
              if (op.member === true) {
                leaveOtherGroups(group.Id, userId);
                if (!group.Members.includes(userId)) group.Members.push(userId);
              } else {
                group.Members = group.Members.filter((m) => m !== userId);
              }
            } else {
              const libraryId = typeof op.libraryId === 'string' ? op.libraryId : '';
              const same = (a: string) => a.replace(/-/g, '').toLowerCase() === libraryId.replace(/-/g, '').toLowerCase();
              group.LibraryIds = op.granted === true
                ? (group.LibraryIds.some(same) ? group.LibraryIds : [...group.LibraryIds, libraryId])
                : group.LibraryIds.filter((l) => !same(l));
            }
          }
        }
      }

      for (const [key, value] of Object.entries(patch)) {
        const checked = coerce(key, value);
        if ('problem' in checked) problems.push(checked.problem);
      }
      if (problems.length > 0) throw new SettingsError(problems);
      if (conflicts.length > 0) return conflicts;
      if (Object.keys(patch).length > 0) this.settings.update(patch);
      if (listsTouched) this.writeLists(overrides, groups);
      return null;
    })();
  }

  private writeLists(overrides: OverrideEntry[], groups: GroupEntry[]): void {
    const b = (v: boolean | null | undefined) => (v === undefined || v === null ? null : v ? 1 : 0);
    const n = (v: number | null | undefined) => (v === undefined ? null : v);
    this.db.prepare('DELETE FROM quota_overrides').run();
    const insertOverride = this.db.prepare('INSERT INTO quota_overrides (user_id, quota_bytes, can_request, auto_approve, max_requests_per_period, plugin_access) VALUES (?, ?, ?, ?, ?, ?)');
    for (const o of overrides) insertOverride.run(o.UserId, n(o.QuotaBytes), b(o.CanRequest), b(o.AutoApprove), n(o.MaxRequestsPerPeriod), b(o.PluginAccess));

    // A 1.5 child-mode group: its members become child accounts, the mode is dropped.
    const isChild = this.db.prepare('SELECT 1 FROM child_accounts WHERE user_id = ?');
    for (const g of groups.filter((x) => x.ChildMode === true)) {
      for (const m of g.Members) {
        if (!isChild.get(m)) this.db.prepare('INSERT INTO child_accounts (user_id, max_age) VALUES (?, ?)').run(m, Math.max(0, g.ChildMaxAge ?? 0));
      }
    }

    this.db.prepare('DELETE FROM user_group_members').run();
    this.db.prepare('DELETE FROM user_groups').run();
    const insertGroup = this.db.prepare('INSERT INTO user_groups (id, position, name, quota_bytes, can_request, auto_approve, max_requests_per_period, plugin_access, library_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const insertMember = this.db.prepare('INSERT INTO user_group_members (group_id, user_id, position) VALUES (?, ?, ?)');
    groups.forEach((g, i) => {
      insertGroup.run(g.Id, i, g.Name, n(g.QuotaBytes), b(g.CanRequest), b(g.AutoApprove), n(g.MaxRequestsPerPeriod), b(g.PluginAccess), JSON.stringify(g.LibraryIds));
      [...new Set(g.Members)].forEach((m, j) => insertMember.run(g.Id, m, j));
    });
  }
}

// A field's value: whole bytes and counts from 0, booleans, a name, an age.
function checkField(f: string, v: unknown): string | null {
  if (v === undefined || v === null) return null;
  switch (f) {
    case 'QuotaBytes': return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? null : 'must be a whole number of bytes, 0 or more';
    case 'MaxRequestsPerPeriod': return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 31 ? null : 'must be a whole number, 0 or more';
    case 'ChildMaxAge': return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 31 ? null : 'must be an age';
    case 'Name': return typeof v === 'string' ? null : 'must be text';
    default: return typeof v === 'boolean' ? null : 'must be true or false';
  }
}

// The entry without its null fields (the screens read an absent field as unset).
function clean(o: Json): Json {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
}

/** The settings that are secrets, for the screens' own use. */
export const SECRET_SETTINGS = SECRET_KEYS;
/** Every setting's key, the bricks' included. */
export const settingKeys = () => DEFINITIONS.map((d) => d.key);
