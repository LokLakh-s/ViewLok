// JellyCrowd's member answers beyond the catalogue (ViewLok 0.4.0), shaped as the plugin's
// C# models serialize through Jellyfin's JSON settings (LokLakh-s/JellyCrowd,
// Jellyfin.Plugin.JellyCrowd/Models/*.cs; the file is named on each one): PascalCase,
// Guids as 32 hex characters, UTC dates with a Z, nulls left out, empty lists as [].

import type { MyHistoryDto, PlaybackHistoryEntryDto, UserDashboardDto } from '../src/lib/jellycrowd/activity';
import type { MediaReviewsDto } from '../src/lib/jellycrowd/comments';
import type { MediaUsageDto } from '../src/lib/jellycrowd/myMedia';
import type { UserNotification, UserNotificationPrefs, UserNotificationsDto } from '../src/lib/jellycrowd/notifications';
import type { LocalIntrosDto } from '../src/lib/intros';
import type { OutroSkipDto } from '../src/lib/jellycrowd/playback';
import type { PollViewDto } from '../src/lib/jellycrowd/polls';
import type { CatalogItem } from '../src/lib/jellycrowd/types';
import type { WatchlistEntry } from '../src/lib/jellycrowd/watchlist';
import * as fx from './jellycrowd-fixtures';

const DAY = 86_400_000;
const GiB = 1024 ** 3;
const NOW = Date.now();
const TPS = 10_000_000;

// ---- Models/WatchlistEntry.cs (Api/WatchlistController.cs)

export const watchEntry = (item: CatalogItem, daysAgo = 1): WatchlistEntry => ({
  Id: fx.guid(`watch-${item.MediaType}-${item.TmdbId}`), UserId: fx.ALICE, TmdbId: item.TmdbId, MediaType: item.MediaType, Title: item.Title,
  PosterPath: item.PosterPath, ReleaseDate: item.ReleaseDate, AddedAt: fx.instant(NOW - daysAgo * DAY),
});

// ---- Models/MediaReviewsDto.cs, Models/ReviewView.cs (Api/CommentsController.cs)

export const reviews = (o: { mine?: boolean } = {}): MediaReviewsDto => ({
  Average: o.mine ? 7.3 : 7.5,
  Count: o.mine ? 3 : 2,
  Reviews: [
    ...(o.mine ? [{ Id: fx.guid('review-alice'), Rating: 6, Text: 'Un peu long, mais beau.', CreatedAt: fx.instant(NOW - DAY), Mine: true }] : []),
    { Id: fx.guid('review-1'), Rating: 9, Text: 'Magnifique adaptation, Pierre Niney est parfait.', CreatedAt: fx.instant(NOW - 3 * DAY), Mine: false },
    // The admin chose to show the authors: a name comes with this one.
    { Id: fx.guid('review-2'), Rating: 6, Text: '', CreatedAt: fx.instant(NOW - 9 * DAY), UserName: 'Bob', Mine: false },
  ],
});

// ---- Models/PollViewDto.cs (Api/PollsController.cs, Mine)

export const openPoll = (o: Partial<PollViewDto> = {}): PollViewDto => ({
  Id: fx.guid('poll-film-night'), Question: 'Quel film pour la soirée de samedi ?', MultiChoice: false,
  Options: [
    { Id: fx.guid('opt-dune'), Text: 'Dune : Deuxième partie', Votes: 0, Percent: 0, Voters: [] },
    { Id: fx.guid('opt-monte'), Text: 'Le Comte de Monte-Cristo', Votes: 0, Percent: 0, Voters: [] },
    { Id: fx.guid('opt-gladiator'), Text: 'Gladiator II', Votes: 0, Percent: 0, Voters: [] },
  ],
  ClosesAt: fx.instant(NOW + 3 * DAY), Open: true, CanVote: true, Voted: false, MyOptionIds: [], ResultsVisible: false, TotalVotes: 0,
  ...o,
});

/** What Vote answers once Alice picked `optionId`: her vote counted, the tally hers to see (ShowResults). */
export function votedPoll(poll: PollViewDto, optionIds: string[]): PollViewDto {
  const counts: Record<string, number> = { [poll.Options[0]!.Id]: 3, [poll.Options[1]!.Id]: 1, [poll.Options[2]!.Id]: 0 };
  for (const id of optionIds) counts[id] = (counts[id] ?? 0) + 1;
  const voters = 4 + 1;
  return {
    ...poll, Voted: true, MyOptionIds: optionIds, ResultsVisible: true, TotalVotes: voters,
    Options: poll.Options.map((o) => ({ ...o, Votes: counts[o.Id] ?? 0, Percent: Math.round(((counts[o.Id] ?? 0) / voters) * 100) })),
  };
}

// ---- Models/UserNotification.cs, Models/UserNotificationsDto.cs (Api/UserNotificationsController.cs)

const notification = (o: Partial<UserNotification> & Pick<UserNotification, 'Event' | 'Title' | 'Message'>): UserNotification => ({
  Id: fx.guid(`notif-${o.Event}-${o.Title}`), UserId: fx.ALICE, CreatedAt: fx.instant(NOW - 2 * 3_600_000), Read: false, ...o,
});

export function notifications(): UserNotificationsDto {
  const items = [
    notification({ Event: 'Available', Title: 'Le Comte de Monte-Cristo', Message: '« Le Comte de Monte-Cristo » est désormais disponible dans la bibliothèque.', PosterPath: '/poster-1084736.jpg' }),
    notification({ Event: 'Poll', Title: 'Sondage', Message: 'Un nouveau sondage attend ta réponse.', RefId: fx.guid('poll-film-night'), CreatedAt: fx.instant(NOW - 5 * 3_600_000) }),
    notification({ Event: 'Denied', Title: 'La Guerre des étoiles', Message: 'La demande de film « La Guerre des étoiles » a été refusée.', Read: true, CreatedAt: fx.instant(NOW - 2 * DAY) }),
  ];
  return { Items: items, Unread: items.filter((n) => !n.Read).length };
}

/** Models/UserNotificationPrefs.cs, as stored for a member who never opened the page. */
export const prefs = (o: Partial<UserNotificationPrefs> = {}): UserNotificationPrefs => ({
  UserId: fx.ALICE, Enabled: true, NotifyAvailableUnreleased: false, NotifyAvailableReleased: false, NotifyDecisions: false,
  NotifyQuotaExpiry: false, HistoryHidden: false, ...o,
});

// ---- Catalog/Calendar (Models/CatalogItem.cs, with the calendar's fields)

/** Releases around today: films (one requested by someone), episodes of a followed series. */
export function calendar(from: string, to: string): CatalogItem[] {
  const today = new Date();
  const at = (days: number) => fx.day(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + days, 12));
  const all: CatalogItem[] = [
    { ...fx.gladiator2, ReleaseDate: at(0), Requested: true },
    { ...fx.monteCristo, ReleaseDate: at(1) },
    { ...fx.arcane, ReleaseDate: at(0), SeasonNumber: 3, EpisodeNumber: 1, EpisodeName: 'Bienvenue à Piltover' },
    { ...fx.dune, ReleaseDate: at(-1) },
  ];
  return all.filter((i) => (i.ReleaseDate ?? '') >= from && (i.ReleaseDate ?? '') <= to);
}

// ---- Models/MediaUsageDto.cs (Api/QuotaController.cs, MyMedia)

export function myMedia(): MediaUsageDto[] {
  return [
    { RequestId: fx.guid('own-dune'), MediaType: 'movie', TmdbId: fx.dune.TmdbId, Title: fx.dune.Title, PosterPath: fx.dune.PosterPath,
      JellyfinItemId: 'movie-dune', SizeBytes: Math.round(14.2 * GiB), OwnerCount: 3, ExpiresAt: fx.instant(NOW + 12 * DAY + 5 * 3_600_000) },
    { RequestId: fx.guid('own-amelie'), MediaType: 'movie', TmdbId: 194, Title: 'Le Fabuleux Destin d’Amélie Poulain', PosterPath: '/poster-194.jpg',
      JellyfinItemId: 'movie-amelie', SizeBytes: Math.round(4.1 * GiB), OwnerCount: 1,
      DeletionRequestedAt: fx.instant(NOW - 3_600_000), DeletionAt: fx.instant(NOW + 23 * 3_600_000) },
    { RequestId: fx.guid('own-bear-s1'), MediaType: 'tv', TmdbId: fx.bear.TmdbId, Title: 'The Bear', PosterPath: fx.bear.PosterPath, Season: 1,
      JellyfinItemId: 'series-bear', SizeBytes: Math.round(9.6 * GiB), OwnerCount: 2, ExpiresAt: fx.instant(NOW + 40 * DAY) },
    { RequestId: fx.guid('own-bear-s2e1'), MediaType: 'tv', TmdbId: fx.bear.TmdbId, Title: 'The Bear', PosterPath: fx.bear.PosterPath, Season: 2, Episode: 1,
      SizeBytes: Math.round(1.2 * GiB), OwnerCount: 1 },
    { RequestId: fx.guid('own-bear-s2e2'), MediaType: 'tv', TmdbId: fx.bear.TmdbId, Title: 'The Bear', PosterPath: fx.bear.PosterPath, Season: 2, Episode: 2,
      SizeBytes: Math.round(1.1 * GiB), OwnerCount: 1 },
    // Two titles JellyCrowd has no TMDB poster for (as in real data): their picture comes from the library.
    { RequestId: fx.guid('own-madmax'), MediaType: 'movie', TmdbId: 76341, Title: 'Mad Max: Fury Road', JellyfinItemId: 'movie-madmax',
      SizeBytes: Math.round(22.4 * GiB), OwnerCount: 2, ExpiresAt: fx.instant(NOW + 86 * DAY + 3_600_000) },
    { RequestId: fx.guid('own-severance'), MediaType: 'tv', TmdbId: 95396, Title: 'Severance', JellyfinItemId: 'series-severance',
      SizeBytes: Math.round(38.7 * GiB), OwnerCount: 4, ExpiresAt: fx.instant(NOW + 3 * DAY + 6 * 3_600_000) },
  ];
}

// ---- Models/UserDashboardDto.cs (Api/StatsController.cs, Me), Models/MyHistoryDto.cs (Api/HistoryController.cs)

export function dashboard(windowDays: number): UserDashboardDto {
  const days = windowDays > 0 ? Math.min(windowDays, 30) : 30;
  const today = new Date();
  return {
    WindowDays: windowDays, TotalPlays: 42, TotalMinutes: 2_730,
    TopMovies: [{ ItemId: 'movie-dune', Name: 'Dune : Deuxième partie', Plays: 3, Minutes: 410 }, { ItemId: 'movie-madmax', Name: 'Mad Max: Fury Road', Plays: 2, Minutes: 240 }],
    TopShows: [{ ItemId: 'series-severance', Name: 'Severance', Plays: 18, Minutes: 990 }],
    Recent: [
      { UserName: 'Alice', Label: 'Severance · S1E3', Type: 'Episode', PlayedAtUtc: fx.instant(NOW - 3_600_000), Minutes: 22 },
      { UserName: 'Alice', Label: 'Dune : Deuxième partie', Type: 'Movie', PlayedAtUtc: fx.instant(NOW - 2 * DAY), Minutes: 140 },
    ],
    RequestsTotal: 14, RequestsPending: 2, RequestsApproved: 5, RequestsAvailable: 6, RequestsDenied: 1,
    QuotaUsedBytes: Math.round(120.5 * GiB), QuotaTotalBytes: 500 * GiB, QuotaUnlimited: false,
    DataSinceUtc: fx.instant(Date.UTC(2026, 2, 14)), RankByMinutes: 3, RankedUsers: 12,
    Daily: Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)));
      const minutes = [0, 45, 120, 30, 0, 200, 95][i % 7]!;
      return { Date: d.toISOString().slice(0, 10), Plays: minutes ? Math.ceil(minutes / 50) : 0, Minutes: minutes };
    }),
    ByLibrary: [{ ItemId: 'lib-series', Name: 'Séries', Plays: 30, Minutes: 1_700 }, { ItemId: 'lib-films', Name: 'Films', Plays: 12, Minutes: 1_030 }],
  };
}

const entry = (o: Partial<PlaybackHistoryEntryDto> & Pick<PlaybackHistoryEntryDto, 'Title'>): PlaybackHistoryEntryDto => ({
  Id: fx.guid(`history-${o.Title}-${o.PlayedAtUtc}`), ItemType: 'Movie', SeriesName: '', LibraryName: 'Films', PlayedAtUtc: fx.instant(NOW - DAY), Minutes: 120, ...o,
});

export function history(hidden = false): MyHistoryDto {
  if (hidden) return { Hidden: true, Entries: [] };
  return {
    Hidden: false,
    Entries: [
      entry({ Title: 'En perspective', ItemType: 'Episode', SeriesName: 'Severance', Season: 1, Episode: 3, LibraryName: 'Séries', PlayedAtUtc: fx.instant(NOW - 3_600_000), Minutes: 22 }),
      entry({ Title: 'Dune : Deuxième partie', PlayedAtUtc: fx.instant(NOW - 2 * DAY), Minutes: 140 }),
      entry({ Title: 'Mad Max: Fury Road', PlayedAtUtc: fx.instant(NOW - 20 * DAY), Minutes: 120 }),
    ],
  };
}

// ---- the server's intros (gateway: intros/routes.ts, GET Settings/LocalIntros), Models/OutroSkipDto.cs

export const localIntrosOff: LocalIntrosDto = { Enabled: false, OnMovies: true, OnFirstEpisode: true, NonSkippable: true, RandomizeSingle: true, Intros: [] };

export const outro = (startSeconds: number, endSeconds: number, runtimeSeconds: number): OutroSkipDto => ({
  OutroStartTicks: startSeconds * TPS, OutroEndTicks: endSeconds * TPS, RunTimeTicks: runtimeSeconds * TPS,
});
