// Who may do what, from the per-member overrides, the groups and the child accounts kept in the
// database (JellyCrowd kept them in its configuration): JC/Services/RequestPolicy.cs and
// ChildAccountPolicy.cs. A member's group is the first group listing them (RequestPolicy.cs:42-54);
// a per-member override wins over the group, which wins over the global setting (:63-110).

import type { Db } from '../db.js';

export interface MemberOverride {
  userId: string;
  quotaBytes: number | null;
  canRequest: boolean | null;
  autoApprove: boolean | null;
  maxRequestsPerPeriod: number | null;
  pluginAccess: boolean | null;
}

export interface MemberGroup {
  id: string;
  position: number;
  name: string;
  members: string[];
  quotaBytes: number | null;
  canRequest: boolean | null;
  autoApprove: boolean | null;
  maxRequestsPerPeriod: number | null;
  pluginAccess: boolean | null;
  libraryIds: string[];
}

export interface ChildAccount {
  userId: string;
  parentIds: string[];
  maxAge: number;
}

const bool = (v: number | null): boolean | null => (v === null ? null : v !== 0);

interface OverrideRow {
  user_id: string;
  quota_bytes: number | null;
  can_request: number | null;
  auto_approve: number | null;
  max_requests_per_period: number | null;
  plugin_access: number | null;
}

interface GroupRow {
  id: string;
  position: number;
  name: string;
  quota_bytes: number | null;
  can_request: number | null;
  auto_approve: number | null;
  max_requests_per_period: number | null;
  plugin_access: number | null;
  library_ids: string;
}

export class MemberPolicy {
  constructor(private readonly db: Db) {}

  /** The member's override, or null (RequestPolicy.Find, :21-33). */
  overrideOf(userId: string): MemberOverride | null {
    const r = this.db.prepare('SELECT * FROM quota_overrides WHERE user_id = ?').get(userId) as OverrideRow | undefined;
    return r ? this.toOverride(r) : null;
  }

  overrides(): MemberOverride[] {
    return (this.db.prepare('SELECT * FROM quota_overrides ORDER BY rowid').all() as OverrideRow[]).map((r) => this.toOverride(r));
  }

  private toOverride(r: OverrideRow): MemberOverride {
    return {
      userId: r.user_id, quotaBytes: r.quota_bytes, canRequest: bool(r.can_request), autoApprove: bool(r.auto_approve),
      maxRequestsPerPeriod: r.max_requests_per_period, pluginAccess: bool(r.plugin_access),
    };
  }

  /** Every group in order, with its members in order. */
  groups(): MemberGroup[] {
    const members = this.db.prepare('SELECT user_id FROM user_group_members WHERE group_id = ? ORDER BY position, rowid');
    return (this.db.prepare('SELECT * FROM user_groups ORDER BY position, rowid').all() as GroupRow[]).map((g) => ({
      id: g.id, position: g.position, name: g.name,
      members: (members.all(g.id) as { user_id: string }[]).map((m) => m.user_id),
      quotaBytes: g.quota_bytes, canRequest: bool(g.can_request), autoApprove: bool(g.auto_approve),
      maxRequestsPerPeriod: g.max_requests_per_period, pluginAccess: bool(g.plugin_access),
      libraryIds: JSON.parse(g.library_ids) as string[],
    }));
  }

  /** The first group listing the member, or null (RequestPolicy.GroupOf, :42-54). */
  groupOf(userId: string): MemberGroup | null {
    return this.groups().find((g) => g.members.includes(userId)) ?? null;
  }

  /**
   * Whether the member features are open to the member (RequestPolicy.IsVisibleTo, :95-110): an
   * administrator always; else PluginAccess of the override, then of the group, else
   * !HiddenFromUsers.
   */
  isVisibleTo(userId: string, isAdmin: boolean, hiddenFromUsers: boolean): boolean {
    if (isAdmin) return true;
    const access = this.overrideOf(userId)?.pluginAccess ?? this.groupOf(userId)?.pluginAccess ?? null;
    if (access !== null) return access;
    return !hiddenFromUsers;
  }

  /**
   * Whether the member is in the audience of something addressed to groups (an announcement, a
   * poll): never a child account; everyone when no group is targeted; else a member of one of
   * them (RequestPolicy.IsInAudience, :121-137).
   */
  isInAudience(groupIds: readonly string[], userId: string): boolean {
    if (this.childOf(userId)) return false;
    if (groupIds.length === 0) return true;
    const group = this.groupOf(userId);
    return group !== null && groupIds.includes(group.id);
  }

  /**
   * Whether the member sees the announcement (RequestPolicy.ShouldSeeAnnouncement, :148-157):
   * never an empty one; an administrator always; else the audience.
   */
  shouldSeeAnnouncement(text: string, groupIds: readonly string[], userId: string, isAdmin: boolean): boolean {
    if (!text.trim()) return false;
    return isAdmin || this.isInAudience(groupIds, userId);
  }

  /** The member's child account, or null (ChildAccountPolicy.ChildAccountOf, :21-25). */
  childOf(userId: string): ChildAccount | null {
    const r = this.db.prepare('SELECT user_id, max_age FROM child_accounts WHERE user_id = ?').get(userId) as { user_id: string; max_age: number } | undefined;
    if (!r) return null;
    const parents = (this.db.prepare('SELECT parent_id FROM child_parents WHERE child_id = ? ORDER BY position, rowid').all(r.user_id) as { parent_id: string }[]).map((p) => p.parent_id);
    return { userId: r.user_id, parentIds: parents, maxAge: r.max_age };
  }

  /** Whether any child account exists. */
  hasChildAccounts(): boolean {
    return this.db.prepare('SELECT 1 FROM child_accounts LIMIT 1').get() !== undefined;
  }

  /** Every child account, in the order they were added. */
  children(): ChildAccount[] {
    return (this.db.prepare('SELECT user_id FROM child_accounts ORDER BY rowid').all() as { user_id: string }[]).flatMap((r) => this.childOf(r.user_id) ?? []);
  }

  /** The child accounts whose parents include the member, never themselves (ChildAccountPolicy.ChildrenOf, :41-47). */
  childrenOf(parentId: string): ChildAccount[] {
    const rows = this.db.prepare(`
      SELECT c.user_id FROM child_accounts c JOIN child_parents p ON p.child_id = c.user_id
      WHERE p.parent_id = ? AND c.user_id <> ? ORDER BY c.rowid`).all(parentId, parentId) as { user_id: string }[];
    return rows.flatMap((r) => this.childOf(r.user_id) ?? []);
  }
}
