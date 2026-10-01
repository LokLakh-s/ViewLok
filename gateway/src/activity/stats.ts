// Statistics (JC/Services/StatsService.cs, StatsAggregator.cs; JC/Api/StatsController.cs, without
// the visibility and rate-limit filters, Stats/Me included, and regardless of StatsEnabled).
// windowDays: 30 by default, a negative value 0, 0 the whole history (:117-121).

import { ok, queryInt, roundEven } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import { normalizeId, type JellyfinClient } from '../jellyfin.js';
import type { QuotaUsage } from '../quota/usage.js';
import type { HistoryStore, PlaybackRecord } from './history.js';

const TOP_N = 8; // :22
const RECENT_N = 20;
const USER_TOP_N = 5;
const USER_RECENT_N = 12;
const CHART_MAX_DAYS = 90;

const sum = (records: PlaybackRecord[]) => records.reduce((s, r) => s + r.minutes, 0);
const firstNonEmpty = (values: string[]) => values.find((v) => v) ?? '';

// Stable descending sorts, as LINQ's OrderByDescending(…).ThenByDescending(…).
function sortBy<T>(items: T[], ...keys: ((x: T) => number)[]): T[] {
  return items.map((x, i) => ({ x, i })).sort((a, b) => {
    for (const k of keys) {
      const d = k(b.x) - k(a.x);
      if (d !== 0) return d;
    }
    return a.i - b.i;
  }).map((e) => e.x);
}

// GroupBy: groups in the order their first member appears.
function groupBy<T>(items: T[], key: (x: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const x of items) {
    const k = key(x);
    const g = groups.get(k);
    if (g) g.push(x);
    else groups.set(k, [x]);
  }
  return [...groups.values()];
}

/** StatsAggregator.Label (:140-154): "Dune", "The Office · S2E5". */
export function label(r: PlaybackRecord): string {
  if (r.itemType.toLowerCase() === 'episode' && r.seriesName) {
    return r.seriesName + (r.season !== null && r.episode !== null ? ` · S${r.season}E${r.episode}` : '');
  }
  return r.itemName;
}

/** StatsAggregator.BuildOverview (:23-95). */
export function buildOverview(records: PlaybackRecord[], topN: number, recentN: number) {
  const top = topN <= 0 ? 5 : topN;
  const recent = recentN <= 0 ? 15 : recentN;
  const movies = groupBy(records.filter((r) => r.itemType.toLowerCase() === 'movie'), (r) => r.itemId).map((g) => ({
    ItemId: g[0]!.itemId, Name: firstNonEmpty(g.map((r) => r.itemName)), Plays: g.length, Minutes: roundEven(sum(g), 1),
  }));
  const shows = groupBy(records.filter((r) => r.itemType.toLowerCase() === 'episode'), (r) => (r.seriesId ? r.seriesId : r.seriesName)).map((g) => ({
    ItemId: firstNonEmpty(g.map((r) => r.seriesId)), Name: firstNonEmpty(g.map((r) => r.seriesName)), Plays: g.length, Minutes: roundEven(sum(g), 1),
  }));
  const users = groupBy(records, (r) => r.userId).map((g) => ({
    UserId: g[0]!.userId, Name: firstNonEmpty(g.map((r) => r.userName)), Plays: g.length, Minutes: roundEven(sum(g), 1),
  }));
  return {
    TotalPlays: records.length,
    TotalMinutes: roundEven(sum(records), 1),
    UniqueUsers: new Set(records.map((r) => r.userId)).size,
    TopMovies: sortBy(movies, (x) => x.Plays, (x) => x.Minutes).slice(0, top),
    TopShows: sortBy(shows, (x) => x.Plays, (x) => x.Minutes).slice(0, top),
    TopUsers: sortBy(users, (x) => x.Minutes, (x) => x.Plays).slice(0, top),
    Recent: sortBy(records, (r) => Date.parse(r.playedAt)).slice(0, recent).map((r) => ({
      UserName: r.userName, Label: label(r), Type: r.itemType, PlayedAtUtc: r.playedAt, Minutes: roundEven(r.minutes, 1),
      // ViewLok's (15/10/2026): the item and its series, for their pictures.
      ItemId: r.itemId, SeriesId: r.seriesId || null,
    })),
  };
}

const dayOf = (iso: string) => iso.slice(0, 10);

/** StatsAggregator.BuildDailySeries (:105-137): one point per UTC day, the last `days` days. */
export function buildDailySeries(records: PlaybackRecord[], now: Date, days: number) {
  let n = days <= 0 ? 30 : days;
  if (n > 366) n = 366;
  const byDay = new Map<string, PlaybackRecord[]>();
  for (const r of records) {
    const d = dayOf(new Date(r.playedAt).toISOString());
    byDay.set(d, [...(byDay.get(d) ?? []), r]);
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today - i * 86_400_000).toISOString().slice(0, 10);
    const list = byDay.get(d) ?? [];
    out.push({ Date: d, Plays: list.length, Minutes: list.length ? roundEven(sum(list), 1) : 0 });
  }
  return out;
}

export class StatsService {
  constructor(private readonly deps: { db: Db; history: HistoryStore; jellyfin: JellyfinClient; quota: QuotaUsage; now: () => Date }) {}

  private records(windowDays: number): PlaybackRecord[] {
    return windowDays > 0 ? this.deps.history.since(new Date(this.deps.now().getTime() - windowDays * 86_400_000).toISOString()) : this.deps.history.all();
  }

  private chartDays = (windowDays: number) => (windowDays > 0 ? Math.min(windowDays, CHART_MAX_DAYS) : CHART_MAX_DAYS);

  /** GetOverviewAsync (:52-68): the library counts as Jellyfin answers them. */
  async overview(windowDays: number) {
    const records = this.records(windowDays);
    const view = buildOverview(records, TOP_N, RECENT_N);
    const [movies, shows, episodes] = await Promise.all(['Movie', 'Series', 'Episode'].map((t) => this.deps.jellyfin.itemCount(t)));
    return {
      WindowDays: windowDays, TotalPlays: view.TotalPlays, TotalMinutes: view.TotalMinutes, UniqueUsers: view.UniqueUsers,
      LibraryMovies: movies, LibraryShows: shows, LibraryEpisodes: episodes,
      TopMovies: view.TopMovies, TopShows: view.TopShows, TopUsers: view.TopUsers, Recent: view.Recent,
      Daily: buildDailySeries(records, this.deps.now(), this.chartDays(windowDays)),
      DataSinceUtc: this.deps.history.earliest(),
    };
  }

  /** GetUserDashboardAsync (:124-179). */
  userDashboard(userId: string, windowDays: number) {
    const windowRecords = this.records(windowDays);
    const records = windowRecords.filter((r) => r.userId === userId);
    const view = buildOverview(records, USER_TOP_N, USER_RECENT_N);
    const byMinutes = sortBy(groupBy(windowRecords, (r) => r.userId).map((g) => ({ userId: g[0]!.userId, minutes: sum(g) })), (u) => u.minutes);
    const byLibrary = sortBy(groupBy(records, (r) => r.libraryName ?? '').map((g) => ({
      ItemId: '', Name: g[0]!.libraryName ?? '', Plays: g.length, Minutes: roundEven(sum(g), 1),
    })), (x) => x.Minutes).slice(0, 8);
    const requests = this.deps.db.prepare('SELECT status FROM requests WHERE user_id = ?').all(userId) as { status: string }[];
    const count = (status: string) => requests.filter((r) => r.status === status).length;
    const quota = this.deps.quota.usage(userId);
    return {
      WindowDays: windowDays, TotalPlays: view.TotalPlays, TotalMinutes: view.TotalMinutes, TopMovies: view.TopMovies, TopShows: view.TopShows, Recent: view.Recent,
      RequestsTotal: requests.length, RequestsPending: count('Pending'), RequestsApproved: count('Approved'), RequestsAvailable: count('Available'),
      RequestsDenied: count('Denied'), QuotaUsedBytes: quota.usedBytes, QuotaTotalBytes: quota.quotaBytes, QuotaUnlimited: quota.unlimited,
      DataSinceUtc: this.deps.history.earliest(),
      RankByMinutes: byMinutes.findIndex((u) => u.userId === userId) + 1,
      RankedUsers: byMinutes.length,
      Daily: buildDailySeries(records, this.deps.now(), this.chartDays(windowDays)),
      ByLibrary: byLibrary,
    };
  }

  /**
   * GetSessions (:71-121): what plays now, from GET /Sessions (JellyCrowd read the session
   * manager); the position as a share of the runtime.
   */
  async sessions() {
    const list: Record<string, unknown>[] = [];
    for (const raw of await this.deps.jellyfin.sessions()) {
      const s = raw as Record<string, unknown>;
      const item = s.NowPlayingItem as Record<string, unknown> | undefined;
      if (!item || typeof item !== 'object') continue;
      const runtime = typeof item.RunTimeTicks === 'number' ? item.RunTimeTicks : 0;
      const state = (s.PlayState ?? {}) as Record<string, unknown>;
      const position = typeof state.PositionTicks === 'number' ? state.PositionTicks : 0;
      const pct = runtime > 0 ? Math.trunc(Math.min(100, Math.max(0, (position * 100.0) / runtime))) : 0;
      const isEpisode = item.Type === 'Episode';
      const seriesName = typeof item.SeriesName === 'string' ? item.SeriesName : '';
      const labelText = isEpisode && seriesName
        ? seriesName + (typeof item.ParentIndexNumber === 'number' && typeof item.IndexNumber === 'number' ? ` · S${item.ParentIndexNumber}E${item.IndexNumber}` : '')
        : (typeof item.Name === 'string' ? item.Name : '');
      list.push({
        UserName: typeof s.UserName === 'string' ? s.UserName : '', Label: labelText, Type: typeof item.Type === 'string' ? item.Type : '',
        Client: typeof s.Client === 'string' ? s.Client : '', PositionPercent: pct, Paused: state.IsPaused === true,
      });
    }
    return list;
  }
}

export function statsRoutes(r: Router, stats: StatsService) {
  const window = (v: number | undefined) => {
    const w = v ?? 30;
    return w < 0 ? 0 : w;
  };

  r.get('/Stats/Me', { access: 'member' }, (req, reply, caller) => ok(reply, stats.userDashboard(caller.id, window(queryInt(req, 'windowDays')))));

  r.get('/Stats/Overview', { access: 'admin' }, async (req, reply) => ok(reply, await stats.overview(window(queryInt(req, 'windowDays')))));

  r.get('/Stats/User/:userId', { access: 'admin' }, (req, reply) => {
    const id = normalizeId((req.params as { userId: string }).userId);
    if (id === null) {
      return reply.code(400).type('application/problem+json; charset=utf-8').send(JSON.stringify({ title: 'One or more validation errors occurred.', status: 400 }));
    }
    return ok(reply, stats.userDashboard(id, window(queryInt(req, 'windowDays'))));
  });

  r.get('/Stats/Sessions', { access: 'admin' }, async (_req, reply) => ok(reply, await stats.sessions()));
}
