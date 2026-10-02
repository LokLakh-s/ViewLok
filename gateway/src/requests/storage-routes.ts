// The administrators' storage screen (ViewLok's own, 09/12/2026: Administration › Utilisateurs › Stockage): the storage
// guard's state (quota/space.ts) and where each member stands. The guard, the default quota and the keeping times are
// settings, changed through the settings API like the others.
//   GET Quota/Storage   everything the screen shows; a brick may add to it (hooks.ts, storageViews).
// Admin only.

import { ok } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { MemberPolicy } from '../members/policy.js';
import type { UserDirectory } from '../members/directory.js';
import type { QuotaService } from '../quota/service.js';
import type { SpaceGuard, SpaceState } from '../quota/space.js';

/** Where a member's quota comes from: the general one, or what comes before it. */
export type QuotaSource = 'Default' | 'Override' | 'Group' | 'Child';

/** Where a member stands. */
export interface StorageMember {
  UserId: string;
  Name: string;
  Source: QuotaSource;
  UsedBytes: number;
  ReservedBytes: number;
  QuotaBytes: number;
  Unlimited: boolean;
}

export interface StorageView {
  Space: SpaceState;
  Members: StorageMember[];
}

/** What a brick makes of the screen: the members it is about, and what it adds to each answer. */
export interface StorageExtension {
  /** The members shown, in place of every Jellyfin account. */
  memberIds?(): string[];
  extend(view: StorageView): object;
}

export interface StorageRoutesDeps {
  space: SpaceGuard;
  quota: QuotaService;
  members: MemberPolicy;
  directory: UserDirectory;
  extensions: readonly StorageExtension[];
}

/** Where the member's quota comes from. */
export function quotaSource(members: MemberPolicy, userId: string): QuotaSource {
  if (members.childOf(userId)) return 'Child';
  if (members.overrideOf(userId)?.quotaBytes != null) return 'Override';
  if (members.groupOf(userId)?.quotaBytes != null) return 'Group';
  return 'Default';
}

export function storageRoutes(r: Router, d: StorageRoutesDeps) {
  r.get('/Quota/Storage', { access: 'admin', filters: true }, async (_req, reply) => {
    const chosen = d.extensions.find((e) => e.memberIds);
    const ids = [...new Set(chosen ? chosen.memberIds!() : (await d.directory.users()).map((u) => u.id))];
    const usages = d.quota.usages(ids);
    const members = await Promise.all(ids.map(async (userId): Promise<StorageMember> => {
      const u = usages.get(userId)!;
      return {
        UserId: userId, Name: await d.directory.name(userId), Source: quotaSource(d.members, userId),
        UsedBytes: u.UsedBytes, ReservedBytes: u.ReservedBytes, QuotaBytes: u.QuotaBytes, Unlimited: u.Unlimited,
      };
    }));
    members.sort((a, b) => a.Name.localeCompare(b.Name, 'fr', { sensitivity: 'base' }));
    const view: StorageView = { Space: d.space.state(), Members: members };
    return ok(reply, d.extensions.reduce<object>((v, e) => e.extend(v as StorageView), view));
  });
}
