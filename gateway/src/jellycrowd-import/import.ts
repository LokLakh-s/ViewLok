// The one-time import of JellyCrowd's data into ViewLok's database (docs/sortie-jellycrowd/,
// step 5.4 of the plan): its data folder's stores and its configuration (settings, overrides,
// groups, child accounts).
//
//   - Nothing already in ViewLok's database is overwritten: a row whose key is there is
//     counted as "already present" and left alone. Running it again therefore adds nothing
//     twice, and never undoes what ViewLok changed since.
//   - A dry run does the same work in a transaction it rolls back: its counts are exact.
//   - The report holds counts only, never a value (names, addresses, secrets).
//   - Users the data points to who no longer exist in Jellyfin are counted per store; their
//     rows are imported all the same (what to do with them is the administrator's call).

import type { Db } from '../db.js';
import { readJellyCrowdConfig, type JellyCrowdConfig } from './config.js';
import { readStore, STORE_FILES, type StoreFile, type StoreRead } from './files.js';
import { adaptiveTier, date, EMPTY_GUID, guid, int, list, num, obj, optBool, optText, realGuid, requestStatus, text } from './values.js';
import { SECRET_KEYS } from '../settings.js';
import { normalizeItemId, normalizeScope } from '../social/reports.js';

export interface StoreReport {
  status: StoreRead['status'] | 'config' | 'skipped';
  schemaVersion: number | null;
  read: number;
  /** Rows imported now (or that a dry run would import). */
  inserted: number;
  alreadyPresent: number;
  /** Items left out, by reason. */
  invalid: Record<string, number>;
  /** Facts worth knowing, by name (e.g. AvailableAt filled in). */
  notes: Record<string, number>;
}

export interface ImportReport {
  dryRun: boolean;
  startedAt: string;
  finishedAt: string;
  stores: Record<string, StoreReport>;
  settings: {
    format: 'xml' | 'json' | null;
    found: number;
    inserted: number;
    alreadyPresent: number;
    secretsSet: number;
    invalid: number;
    notCarried: number;
    unknown: number;
    /** HiddenFromUsers is true in the source: a configuration taken after JellyCrowd's sleep would hide ViewLok. */
    hiddenFromUsers: boolean;
  };
  users: {
    /** False when no list of Jellyfin users was given. */
    checked: boolean;
    referenced: number;
    unknown: number;
    /** Rows that point to an unknown user, by store. */
    rowsOfUnknown: Record<string, number>;
  };
}

export interface ImportOptions {
  db: Db;
  /** JellyCrowd's data folder (plugins/Jellyfin.Plugin.JellyCrowd). */
  dataDir: string | null;
  /** The configuration's text (XML or JSON), if any. */
  config: string | null;
  /** Ids of the users Jellyfin has (normalized); null: not checked. */
  knownUsers: ReadonlySet<string> | null;
  dryRun: boolean;
  /** Data files to leave out. */
  skip?: readonly string[];
  now?: () => Date;
}

class Rollback extends Error {}

type Row = Record<string, unknown>;

const newStore = (read: StoreRead | null): StoreReport => ({
  status: read?.status ?? 'absent',
  schemaVersion: read?.schemaVersion ?? null,
  read: read?.items.length ?? 0,
  inserted: 0,
  alreadyPresent: 0,
  invalid: {},
  notes: {},
});

const bump = (map: Record<string, number>, key: string, by = 1) => {
  map[key] = (map[key] ?? 0) + by;
};

const b = (v: boolean | null) => (v === null ? null : v ? 1 : 0);

/** INSERT OR IGNORE: true when the row went in. */
function insert(db: Db, table: string, row: Row): boolean {
  const cols = Object.keys(row);
  const sql = `INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`;
  return db.prepare(sql).run(row).changes > 0;
}

export function runImport(options: ImportOptions): ImportReport {
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const { db } = options;
  const report: ImportReport = {
    dryRun: options.dryRun,
    startedAt,
    finishedAt: startedAt,
    stores: {},
    settings: { format: null, found: 0, inserted: 0, alreadyPresent: 0, secretsSet: 0, invalid: 0, notCarried: 0, unknown: 0, hiddenFromUsers: false },
    users: { checked: options.knownUsers !== null, referenced: 0, unknown: 0, rowsOfUnknown: {} },
  };
  const referenced = new Set<string>();
  const unknownUsers = new Set<string>();

  /** Notes the users a row points to; counts it once if one of them is unknown. */
  const users = (store: string, ...ids: (string | null | undefined)[]) => {
    let unknown = false;
    for (const id of ids) {
      if (!id || id === EMPTY_GUID) continue;
      referenced.add(id);
      if (options.knownUsers && !options.knownUsers.has(id)) {
        unknownUsers.add(id);
        unknown = true;
      }
    }
    if (unknown) bump(report.users.rowsOfUnknown, store);
  };

  const put = (store: StoreReport, table: string, row: Row) => {
    if (insert(db, table, row)) store.inserted++;
    else store.alreadyPresent++;
  };

  const read = (file: StoreFile): StoreRead | null => (options.dataDir ? readStore(options.dataDir, file) : null);

  const work = () => {
    if (options.dataDir) {
      for (const file of STORE_FILES) {
        if (options.skip?.includes(file)) {
          report.stores[file] = { ...newStore(null), status: 'skipped' };
          continue;
        }
        const r = read(file)!;
        const store = newStore(r);
        report.stores[file] = store;
        importStore(file, r.items, store);
      }
    }
    if (options.config !== null) {
      let config: JellyCrowdConfig;
      try {
        config = readJellyCrowdConfig(options.config);
      } catch {
        // Never the parser's message: it may quote the file, secrets included.
        throw new Error('the configuration is neither readable XML nor readable JSON');
      }
      importConfig(config);
    }
    if (options.dryRun) throw new Rollback();
  };

  // ── Data folder ────────────────────────────────────────────────────────────────────────

  const importStore = (file: StoreFile, items: unknown[], store: StoreReport) => {
    for (const raw of items) {
      const o = obj(raw);
      if (!o) {
        bump(store.invalid, 'not an object');
        continue;
      }
      switch (file) {
        case 'requests.json': requestRow(o, store); break;
        case 'watchlist.json': watchlistRow(o, store); break;
        case 'notifications.json': notificationRow(o, store); break;
        case 'user-prefs.json': prefsRow(o, store); break;
        case 'comments.json': reviewRow(o, store); break;
        case 'reports.json': reportRow(o, store); break;
        case 'polls.json': pollRow(o, store); break;
        case 'activity.json': activityRow(o, store); break;
        case 'user-activity.json': adaptiveRow(o, store); break;
        case 'playback-history.json': historyRow(o, store); break;
        case 'auto-requests.json': autoRequestRow(o, store); break;
        case 'hidden-resume.json': hiddenResumeRow(o, store); break;
        case 'series-mappings.json': seriesMappingRow(o, store); break;
      }
    }
  };

  // JC/Models/RequestRecord.cs:8-149.
  const requestRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    const tmdbId = int(o.TmdbId);
    const mediaType = text(o.MediaType);
    const status = requestStatus(o.Status);
    if (!id) return bump(store.invalid, 'no id');
    if (!userId) return bump(store.invalid, 'no user');
    if (tmdbId === null) return bump(store.invalid, 'no TMDB id');
    if (mediaType !== 'movie' && mediaType !== 'tv') return bump(store.invalid, 'media type neither movie nor tv');
    if (!status) return bump(store.invalid, 'unknown status');
    let availableAt = date(o.AvailableAt);
    if (status === 'Available' && !availableAt) {
      // JellyCrowd stamps it when it loads the store (JC/Services/JsonRequestStore.cs:671-683).
      availableAt = startedAt;
      bump(store.notes, 'AvailableAt filled in');
    }
    // Kept even when empty: JellyCrowd writes Guid.Empty when a title that left the library
    // puts its request back to Approved (JC/Services/RequestReconciler.cs:101).
    const decidedBy = guid(o.DecidedBy);
    users('requests.json', userId, decidedBy);
    put(store, 'requests', {
      id, user_id: userId, tmdb_id: tmdbId, media_type: mediaType, title: text(o.Title), poster_path: optText(o.PosterPath),
      release_date: optText(o.ReleaseDate), season: int(o.Season), episode: int(o.Episode), estimated_episodes: int(o.EstimatedEpisodes),
      present_episodes: int(o.PresentEpisodes) ?? 0, progress_at: date(o.ProgressAt), status, held_for_quota: optBool(o.HeldForQuota) ? 1 : 0,
      requested_at: date(o.RequestedAt) ?? startedAt, desired_at: date(o.DesiredAt), decided_at: date(o.DecidedAt), decided_by: decidedBy,
      jellyfin_item_id: guid(o.JellyfinItemId), available_at: availableAt, deletion_requested_at: date(o.DeletionRequestedAt),
      dispatched_at: date(o.DispatchedAt), dispatch_error: optText(o.DispatchError), dispatch_attempted_at: date(o.DispatchAttemptedAt),
      // JellyCrowd 1.7's (absent before it: no date awaited, no failing streak).
      awaiting_release_date: optBool(o.AwaitingReleaseDate) ? 1 : 0, dispatch_failing_since: date(o.DispatchFailingSince),
      not_found_notified_at: date(o.NotFoundNotifiedAt),
    });
    bump(store.notes, `status ${status}`);
  };

  // JC/Models/WatchlistEntry.cs:8-48.
  const watchlistRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    const tmdbId = int(o.TmdbId);
    if (!id || !userId || tmdbId === null) return bump(store.invalid, 'id, user or TMDB id missing');
    users('watchlist.json', userId);
    put(store, 'watchlist', {
      id, user_id: userId, tmdb_id: tmdbId, media_type: text(o.MediaType), title: text(o.Title), poster_path: optText(o.PosterPath),
      release_date: optText(o.ReleaseDate), added_at: date(o.AddedAt) ?? startedAt,
    });
  };

  // JC/Models/UserNotification.cs:9-39.
  const notificationRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    if (!id || !userId) return bump(store.invalid, 'id or user missing');
    users('notifications.json', userId);
    put(store, 'notifications', {
      id, user_id: userId, event: text(o.Event), title: text(o.Title), message: text(o.Message), poster_path: optText(o.PosterPath),
      ref_id: realGuid(o.RefId), created_at: date(o.CreatedAt) ?? startedAt, read: optBool(o.Read) ? 1 : 0,
    });
  };

  // JC/Models/UserNotificationPrefs.cs:9-76; a 1.5 record lacks the last three fields, which
  // take their defaults (3-jellyfin-donnees-reglages §4.3).
  const prefsRow = (o: Row, store: StoreReport) => {
    const userId = realGuid(o.UserId);
    if (!userId) return bump(store.invalid, 'no user');
    users('user-prefs.json', userId);
    const pref = text(o.LanguagePreference);
    const subtitles = list(o.SubtitleLanguages).filter((s): s is string => typeof s === 'string');
    if (o.LanguagePreference === undefined && o.SubtitleLanguages === undefined && o.AutoRequestNextSeason === undefined) bump(store.notes, 'without the 1.6 fields');
    put(store, 'member_prefs', {
      user_id: userId, enabled: optBool(o.Enabled) === false ? 0 : 1, email: optText(o.Email) || null, ntfy_topic: optText(o.NtfyTopic) || null,
      notify_available_unreleased: optBool(o.NotifyAvailableUnreleased) ? 1 : 0, notify_available_released: optBool(o.NotifyAvailableReleased) ? 1 : 0,
      notify_decisions: optBool(o.NotifyDecisions) ? 1 : 0, notify_quota_expiry: optBool(o.NotifyQuotaExpiry) ? 1 : 0,
      history_hidden: optBool(o.HistoryHidden) ? 1 : 0, auto_request_next_season: optBool(o.AutoRequestNextSeason) ? 1 : 0,
      language_preference: ['original', 'dubbed', 'subtitled'].includes(pref) ? pref : '', subtitle_languages: JSON.stringify(subtitles),
    });
  };

  // JC/Models/MediaComment.cs:8-41.
  const reviewRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    const tmdbId = int(o.TmdbId);
    if (!id || !userId || tmdbId === null) return bump(store.invalid, 'id, user or TMDB id missing');
    users('comments.json', userId);
    put(store, 'reviews', {
      id, media_type: text(o.MediaType), tmdb_id: tmdbId, title: text(o.Title), user_id: userId, user_name: text(o.UserName),
      text: text(o.Text), rating: int(o.Rating) ?? 0, created_at: date(o.CreatedAt) ?? startedAt, hidden: optBool(o.Hidden) ? 1 : 0,
    });
  };

  // JC/Models/MediaReport.cs:11-47.
  const reportRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    if (!id || !userId) return bump(store.invalid, 'id or user missing');
    users('reports.json', userId);
    // Season, Episode and ItemId since JellyCrowd 1.11 (absent before: the whole title, no item).
    const scope = normalizeScope(text(o.MediaType), int(o.Season) ?? undefined, int(o.Episode) ?? undefined);
    put(store, 'reports', {
      id, media_type: text(o.MediaType), tmdb_id: int(o.TmdbId) ?? 0, title: text(o.Title), season: scope.Season, episode: scope.Episode,
      item_id: normalizeItemId(optText(o.ItemId)), user_id: userId, user_name: text(o.UserName),
      message: text(o.Message), type: text(o.Type, 'other') || 'other', created_at: date(o.CreatedAt) ?? startedAt,
      resolved: optBool(o.Resolved) ? 1 : 0, admin_response: text(o.AdminResponse),
    });
  };

  // JC/Models/Poll.cs:12-53, PollOption.cs:9-15, PollVote.cs:11-24.
  const pollRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    if (!id) return bump(store.invalid, 'no id');
    const groupIds = [...new Set(list(o.GroupIds).flatMap((g) => realGuid(g) ?? []))];
    put(store, 'polls', {
      id, question: text(o.Question), multi_choice: optBool(o.MultiChoice) ? 1 : 0, show_results: optBool(o.ShowResults) === false ? 0 : 1,
      created_at: date(o.CreatedAt) ?? startedAt, closes_at: date(o.ClosesAt), closed: optBool(o.Closed) ? 1 : 0, closed_at: date(o.ClosedAt),
      group_ids: JSON.stringify(groupIds),
    });
    list(o.Options).forEach((raw, position) => {
      const opt = obj(raw);
      const optionId = realGuid(opt?.Id);
      if (!opt || !optionId) return bump(store.invalid, 'poll option without id');
      if (insert(db, 'poll_options', { id: optionId, poll_id: id, position, text: text(opt.Text) })) bump(store.notes, 'options');
    });
    for (const raw of list(o.Votes)) {
      const vote = obj(raw);
      const userId = realGuid(vote?.UserId);
      if (!vote || !userId) {
        bump(store.invalid, 'vote without user');
        continue;
      }
      users('polls.json', userId);
      const optionIds = list(vote.OptionIds).flatMap((x) => realGuid(x) ?? []);
      if (insert(db, 'poll_votes', { poll_id: id, user_id: userId, user_name: text(vote.UserName), option_ids: JSON.stringify(optionIds), voted_at: date(vote.VotedAt) ?? startedAt })) {
        bump(store.notes, 'votes');
      }
    }
  };

  // JC/Models/ActivityEntry.cs:8-30.
  const activityRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    if (!id) return bump(store.invalid, 'no id');
    put(store, 'activity_log', {
      id, at: date(o.Timestamp) ?? startedAt, level: text(o.Level, 'info') || 'info', category: text(o.Category, 'system') || 'system',
      user: optText(o.User), message: text(o.Message),
    });
  };

  // JC/Models/UserActivity.cs:11-42 (a bare array, JC/Services/JsonUserActivityStore.cs:113-143).
  const adaptiveRow = (o: Row, store: StoreReport) => {
    const userId = realGuid(o.UserId);
    if (!userId) return bump(store.invalid, 'no user');
    users('user-activity.json', userId);
    put(store, 'adaptive_quota', {
      user_id: userId, last_seen_at: date(o.LastSeenUtc), tier: adaptiveTier(o.Tier) ?? 'Base', probation_start_at: date(o.ProbationStartUtc),
      frozen_quota_bytes: int(o.FrozenQuotaBytes),
    });
    for (const raw of list(o.Days)) {
      const d = obj(raw);
      const day = text(d?.Date);
      const minutes = num(d?.Minutes);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || minutes === null) {
        bump(store.invalid, 'day without date or minutes');
        continue;
      }
      if (insert(db, 'adaptive_daily_watch', { user_id: userId, day, minutes })) bump(store.notes, 'days');
    }
  };

  // JC/Models/PlaybackRecord.cs:10-52. The plays of a user Jellyfin no longer has are left out (decided 03/10).
  const historyRow = (o: Row, store: StoreReport) => {
    const id = realGuid(o.Id);
    const userId = realGuid(o.UserId);
    if (!id || !userId) return bump(store.invalid, 'id or user missing');
    users('playback-history.json', userId);
    if (options.knownUsers && !options.knownUsers.has(userId)) return bump(store.notes, 'plays of a user gone, left out');
    put(store, 'playback_history', {
      id, user_id: userId, user_name: text(o.UserName), item_id: guid(o.ItemId) ?? text(o.ItemId), item_name: text(o.ItemName),
      item_type: text(o.ItemType), series_name: text(o.SeriesName), series_id: guid(o.SeriesId) ?? text(o.SeriesId), season: int(o.Season),
      episode: int(o.Episode), client: text(o.Client), library_name: text(o.LibraryName), played_at: date(o.PlayedAtUtc) ?? startedAt,
      minutes: num(o.Minutes) ?? 0,
    });
  };

  // JC/Models/AutoRequestEntry.cs:9-21.
  const autoRequestRow = (o: Row, store: StoreReport) => {
    const userId = realGuid(o.UserId);
    const tmdbId = int(o.TmdbId);
    const season = int(o.Season);
    if (!userId || tmdbId === null || season === null) return bump(store.invalid, 'user, TMDB id or season missing');
    users('auto-requests.json', userId);
    put(store, 'auto_requests', { user_id: userId, tmdb_id: tmdbId, season, at: date(o.AtUtc) ?? startedAt });
  };

  // JC/Models/HiddenResumeEntry.cs:10-25.
  const hiddenResumeRow = (o: Row, store: StoreReport) => {
    const userId = realGuid(o.UserId);
    const itemId = realGuid(o.ItemId);
    if (!userId || !itemId) return bump(store.invalid, 'user or item missing');
    users('hidden-resume.json', userId);
    put(store, 'hidden_resume', { user_id: userId, item_id: itemId, series_id: realGuid(o.SeriesId), title: text(o.Title), hidden_at: date(o.HiddenAtUtc) ?? startedAt });
  };

  // JC/Models/SeriesMapping.cs (1.8): where Sonarr files a TMDB show TMDB splits otherwise (servarr/series-mapping.ts).
  const seriesMappingRow = (o: Row, store: StoreReport) => {
    const tmdbId = int(o.TmdbId);
    const tvdbId = int(o.TvdbId);
    const seasons = (Array.isArray(o.Seasons) ? o.Seasons : []).flatMap((l) => {
      const link = obj(l);
      const tmdbSeason = link ? int(link.TmdbSeason) : null;
      const sonarrSeason = link ? int(link.SonarrSeason) : null;
      return tmdbSeason === null || sonarrSeason === null ? [] : [{ TmdbSeason: tmdbSeason, SonarrSeason: sonarrSeason }];
    });
    if (tmdbId === null || tvdbId === null || tvdbId <= 0) return bump(store.invalid, 'TMDB or TVDB id missing');
    if (seasons.length === 0) return bump(store.invalid, 'no season');
    put(store, 'series_mappings', { tmdb_id: tmdbId, tvdb_id: tvdbId, tvdb_title: text(o.TvdbTitle), seasons: JSON.stringify(seasons), created_at: date(o.CreatedAt) ?? startedAt });
  };

  // ── Configuration ──────────────────────────────────────────────────────────────────────

  const importConfig = (config: JellyCrowdConfig) => {
    const s = report.settings;
    s.format = config.format;
    s.found = Object.keys(config.settings).length;
    s.invalid = config.invalidSettings.length;
    s.notCarried = config.counts.notCarried;
    s.unknown = config.counts.unknown;
    // JellyCrowd kept films and series the same time (requests/keep.ts): its time is both.
    const all = { ...config.settings };
    if (typeof all.MediaExpiryDays === 'number') all.SeriesExpiryDays ??= all.MediaExpiryDays;
    for (const [key, value] of Object.entries(all)) {
      if (SECRET_KEYS.includes(key) && typeof value === 'string' && value) s.secretsSet++;
      const done = db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run(key, JSON.stringify(value), startedAt).changes > 0;
      if (done) s.inserted++;
      else s.alreadyPresent++;
    }

    const overrides = newStore(null);
    overrides.status = 'config';
    overrides.read = config.quotaOverrides.length + config.counts.overridesInvalid;
    if (config.counts.overridesInvalid) overrides.invalid['no user'] = config.counts.overridesInvalid;
    if (config.counts.pluginAccessSet) overrides.notes['PluginAccess set (members and groups)'] = config.counts.pluginAccessSet;
    s.hiddenFromUsers = config.settings.HiddenFromUsers === true;
    for (const o of config.quotaOverrides) {
      users('QuotaOverrides', o.userId);
      put(overrides, 'quota_overrides', {
        user_id: o.userId, quota_bytes: o.quotaBytes, can_request: b(o.canRequest), auto_approve: b(o.autoApprove), max_requests_per_period: o.maxRequestsPerPeriod,
        plugin_access: b(o.pluginAccess),
      });
    }
    report.stores.QuotaOverrides = overrides;

    const groups = newStore(null);
    groups.status = 'config';
    groups.read = config.groups.length + config.counts.groupsInvalid;
    if (config.counts.groupsInvalid) groups.invalid['no id, or a repeated one'] = config.counts.groupsInvalid;
    const position = (db.prepare('SELECT COALESCE(MAX(position) + 1, 0) AS n FROM user_groups').get() as { n: number }).n;
    config.groups.forEach((g, i) => {
      put(groups, 'user_groups', {
        id: g.id, position: position + i, name: g.name, quota_bytes: g.quotaBytes, can_request: b(g.canRequest), auto_approve: b(g.autoApprove),
        max_requests_per_period: g.maxRequestsPerPeriod, plugin_access: b(g.pluginAccess), library_ids: JSON.stringify(g.libraryIds),
      });
      g.members.forEach((m, j) => {
        users('UserGroups', m);
        if (insert(db, 'user_group_members', { group_id: g.id, user_id: m, position: j })) bump(groups.notes, 'members');
      });
    });
    report.stores.UserGroups = groups;

    const children = newStore(null);
    children.status = 'config';
    children.read = config.children.length + config.counts.childrenInvalid;
    if (config.counts.childrenInvalid) children.invalid['no user'] = config.counts.childrenInvalid;
    if (config.counts.childGroupMembersMigrated) children.notes['from 1.5 child groups'] = config.counts.childGroupMembersMigrated;
    for (const c of config.children) {
      users('ChildAccounts', c.userId, ...c.parentIds);
      put(children, 'child_accounts', { user_id: c.userId, max_age: c.maxAge });
      c.parentIds.forEach((p, j) => {
        if (insert(db, 'child_parents', { child_id: c.userId, parent_id: p, position: j })) bump(children.notes, 'parents');
      });
    }
    report.stores.ChildAccounts = children;
  };

  try {
    db.transaction(work)();
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }

  report.users.referenced = referenced.size;
  report.users.unknown = unknownUsers.size;
  report.finishedAt = now().toISOString();
  if (!options.dryRun) {
    db.prepare('INSERT INTO import_runs (started_at, finished_at, source, report) VALUES (?, ?, ?, ?)').run(
      report.startedAt, report.finishedAt, 'jellycrowd', JSON.stringify(report),
    );
  }
  return report;
}
