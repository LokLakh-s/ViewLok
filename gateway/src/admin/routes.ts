// Administrators only, without the member filters:
//   - Admin/Settings (ViewLok): read and write ViewLok's settings (admin/settings.ts);
//   - Groups (JC/Api/GroupsController.cs): the groups for a poll's or the announcement's audience,
//     and a group's library access applied to its members' Jellyfin accounts;
//   - Logs (JC/Api/LogsController.cs): the activity log.

import type { FastifyBaseLogger } from 'fastify';
import { body, field, message, notFound, ok, query, queryInt, routeGuid } from '../api/http.js';
import type { Router } from '../api/router.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { MemberPolicy } from '../members/policy.js';
import { SettingsError, type SettingsStore } from '../settings.js';
import type { SettingsAdmin } from './settings.js';

const LOG_MAX = 500; // LogsController.cs:22

/** LibraryAccessResolver.ResolveEnabledFolders (JC/Services/LibraryAccessResolver.cs:22-50): the group's libraries that exist, once each. */
export function resolveEnabledFolders(requested: readonly string[], existing: readonly string[]): string[] {
  const known = new Set(existing.flatMap((id) => normalizeId(id) ?? []));
  const out: string[] = [];
  for (const id of requested) {
    const n = normalizeId(id);
    if (n && known.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

export function adminRoutes(r: Router, d: {
  admin: SettingsAdmin; settings: SettingsStore; policy: MemberPolicy; jellyfin: JellyfinClient; directory: UserDirectory; activity: ActivityLog; log: FastifyBaseLogger;
  /** After a save of the settings (library/collections.ts follows CollectionsEnabled). */
  onSaved?(): void;
  /** Activity categories the page leaves out: a brick shows them elsewhere (hooks.ts). */
  hiddenActivity?: () => readonly string[];
}) {
  const admin = { access: 'admin' as const };

  /** GET Admin/Settings: the settings, secrets redacted, with the overrides, groups and child accounts. */
  r.get('/Admin/Settings', admin, (_req, reply) => ok(reply, d.admin.snapshot()));

  /**
   * POST Admin/Settings { "Ops": [ … ] }: the screen's operations (app/src/lib/jellycrowd/admin/
   * settings/merge.ts). 200 with the new settings; 409 { Conflicts } when one changed elsewhere,
   * nothing written; 400 { Problems } for a value that does not fit (never quoting it).
   */
  r.post('/Admin/Settings', admin, (req, reply, caller) => {
    const ops = field(body(req), 'Ops');
    if (!Array.isArray(ops)) return message(reply, 400, "The body must hold the operations in 'Ops'.");
    try {
      const conflicts = d.admin.apply(ops);
      if (conflicts) return reply.code(409).type('application/json; charset=utf-8').send(JSON.stringify({ Conflicts: conflicts }));
    } catch (err) {
      if (err instanceof SettingsError) return reply.code(400).type('application/json; charset=utf-8').send(JSON.stringify({ Problems: err.problems }));
      throw err;
    }
    // ConfigChangeLogger (JC/Services/ConfigChangeLogger.cs:24-31): one line per save.
    d.activity.log('info', 'admin', 'Plugin configuration saved', caller.name);
    d.onSaved?.();
    return ok(reply, d.admin.snapshot());
  });

  /** GET Groups (:54-76): id, name and member count, and the announcement's groups. */
  r.get('/Groups', admin, (_req, reply) => ok(reply, {
    Groups: d.policy.groups().map((g) => ({ Id: g.id, Name: g.name ?? '', MemberCount: g.members.length })),
    AnnouncementGroupIds: d.settings.get('AnnouncementGroupIds'),
  }));

  /**
   * POST Groups/{id}/ApplyLibraryAccess (:87-140): each member's Jellyfin policy set to exactly
   * the group's libraries that still exist (administrators included); unknown members skipped.
   */
  r.post('/Groups/:id/ApplyLibraryAccess', admin, async (req, reply) => {
    const id = routeGuid((req.params as { id: string }).id);
    if (id === null) return message(reply, 400, "The value is not valid for 'id'.");
    const group = d.policy.groups().find((g) => g.id === id);
    if (!group) return notFound(reply);
    const folders = resolveEnabledFolders(group.libraryIds, await d.jellyfin.libraryIds());
    let applied = 0;
    let skipped = 0;
    for (const memberId of group.members) {
      const user = await d.jellyfin.getUser(memberId);
      if (!user) {
        skipped++;
        continue;
      }
      // A failure stops here, as in JellyCrowd (an exception): the members done stay done (503).
      await d.jellyfin.updatePolicy(user.Id, { ...user.Policy, EnableAllFolders: false, EnabledFolders: folders });
      applied++;
    }
    d.directory.clear();
    d.log.info({ group: id, applied, skipped, libraries: folders.length }, 'library access applied');
    return ok(reply, { Applied: applied, Skipped: skipped, Total: group.members.length, Libraries: folders.length });
  });

  /** GET Logs (:43-56): 200 entries by default, 500 at most, newest first. */
  r.get('/Logs', admin, (req, reply) => {
    const limit = queryInt(req, 'limit') ?? 0;
    const capped = limit <= 0 ? 200 : limit > LOG_MAX ? LOG_MAX : limit;
    // What a brick shows elsewhere is left out (hooks.ts: the administrators' own actions, for one).
    return ok(reply, d.activity.query({ term: query(req, 'term'), category: query(req, 'category'), level: query(req, 'level'), user: query(req, 'user'), hide: d.hiddenActivity?.() ?? [] }, capped));
  });
}
