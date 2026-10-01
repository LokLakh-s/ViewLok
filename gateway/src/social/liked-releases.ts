// « Sorties de ce que j'aime » (asked 10/11/2026: « Saison + date annoncée », « les suites »,
// « Proposer “Demander” », « tout le monde »). Each member hears, in their bell (and by e-mail or ntfy when they ticked
// the kind, like the other notifications):
//   - of a series they like: the date of a new season once TMDB publishes it (told again if it moves), then the day it
//     starts (its first episode's air date);
//   - of a film they like: the day a new film of its saga (TMDB's collection) comes out.
// The notification opens the title, its page on ViewLok when it is there already, else the catalogue's, where
// « Demander » is: nothing is requested for them. Each is told once (liked_release_alerts). A member who turned
// « Sorties de ce que j'aime » off hears nothing of it, bell included.
//
// What a member likes: the likes of titles not on ViewLok and the favorites of those that are (social/likes.ts). TMDB
// is read once per title and language a pass (its client caches it too); a title that fails is left for the next pass.

import type { FastifyBaseLogger } from 'fastify';
import { parseCollectionParts, parseDetails, parseSeasons } from '../catalog/parse.js';
import type { Db } from '../db.js';
import type { LibraryIndex } from '../library/index.js';
import type { UserDirectory } from '../members/directory.js';
import type { PrefsStore } from '../members/prefs.js';
import type { NotificationService } from '../notify/service.js';
import type { Translate } from '../notify/strings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { LikeEntry } from './likes.js';

/** A release this many days old at most is still told (a pass missed, a title liked just after it came out). */
export const RELEASE_WINDOW_DAYS = 7;
/** A season date further away than this is not told: TMDB's placeholders (a 1st of January) more often than not. */
export const ANNOUNCE_HORIZON_DAYS = 400;

const DAY_MS = 86_400_000;
const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Days from `from` to `to`, both "yyyy-MM-dd" (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** A day written out in the member's language: « 12 mars 2027 », "12 March 2027". */
export function longDate(day: string, lang: string): string {
  const locale = lang === 'en' ? 'en-GB' : lang;
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  } catch {
    return day;
  }
}

/** One thing to tell a member. */
export type Release =
  | { kind: 'season-announced'; tmdbId: number; title: string; posterPath: string | null; season: number; date: string }
  | { kind: 'season-released'; tmdbId: number; title: string; posterPath: string | null; season: number; date: string; itemId: string | null }
  | { kind: 'sequel-released'; tmdbId: number; title: string; posterPath: string | null; saga: string; date: string; itemId: string | null };

/** The ledger's key of a release: a season's date is part of its announcement, so a moved date is told again. */
export function alertKey(r: Release): string {
  switch (r.kind) {
    case 'season-announced': return `tv:${r.tmdbId}:s${r.season}:announced:${r.date}`;
    case 'season-released': return `tv:${r.tmdbId}:s${r.season}:released`;
    case 'sequel-released': return `movie:${r.tmdbId}:released`;
  }
}

/** What a liked series has to tell on `today`: its seasons with a date (specials left out). */
export function seasonReleases(show: { tmdbId: number; title: string; posterPath: string | null; seasons: readonly { SeasonNumber: number; AirDate?: string | null }[] },
  today: string, itemOfSeason: (season: number) => string | null): Release[] {
  return show.seasons.flatMap((s): Release[] => {
    const date = s.AirDate ?? '';
    if (s.SeasonNumber <= 0 || !ISO_DAY.test(date)) return [];
    const ahead = daysBetween(today, date);
    const base = { tmdbId: show.tmdbId, title: show.title, posterPath: show.posterPath, season: s.SeasonNumber, date };
    if (ahead > 0) return ahead <= ANNOUNCE_HORIZON_DAYS ? [{ kind: 'season-announced', ...base }] : [];
    return -ahead <= RELEASE_WINDOW_DAYS ? [{ kind: 'season-released', ...base, itemId: itemOfSeason(s.SeasonNumber) }] : [];
  });
}

/** What a liked film's saga has to tell on `today`: its other films out lately (the member's own likes left out). */
export function sequelReleases(saga: string, parts: readonly { TmdbId: number; Title: string; PosterPath?: string | null; ReleaseDate?: string | null }[],
  today: string, liked: ReadonlySet<number>, itemOfMovie: (tmdbId: number) => string | null): Release[] {
  return parts.flatMap((p): Release[] => {
    const date = p.ReleaseDate ?? '';
    if (liked.has(p.TmdbId) || !ISO_DAY.test(date)) return [];
    const ago = daysBetween(date, today);
    if (ago < 0 || ago > RELEASE_WINDOW_DAYS) return [];
    return [{ kind: 'sequel-released', tmdbId: p.TmdbId, title: p.Title, posterPath: p.PosterPath ?? null, saga, date, itemId: itemOfMovie(p.TmdbId) }];
  });
}

/** The notification of a release, in the member's language. */
export function releaseMessage(r: Release, today: string, t: Translate, lang: string): { title: string; subject: string; body: string } {
  const date = longDate(r.date, lang);
  const when = r.date === today ? t('notif_liked_today') : t('notif_liked_on').replaceAll('{date}', date);
  const fill = (s: string) => s.replaceAll('{title}', r.title).replaceAll('{date}', date).replaceAll('{when}', when)
    .replaceAll('{season}', 'season' in r ? String(r.season) : '').replaceAll('{saga}', 'saga' in r ? r.saga : '');
  switch (r.kind) {
    case 'season-announced':
      return { title: r.title, subject: fill(t('notif_liked_season_announced_subject')), body: fill(t('notif_liked_season_announced_body')) };
    case 'season-released':
      return { title: r.title, subject: fill(t('notif_liked_season_released_subject')),
        body: fill(t(r.itemId ? 'notif_liked_season_available_body' : 'notif_liked_season_released_body')) };
    case 'sequel-released':
      return { title: r.title, subject: fill(t('notif_liked_sequel_subject')),
        body: fill(t(r.itemId ? 'notif_liked_sequel_available_body' : 'notif_liked_sequel_released_body')) };
  }
}

/** What the bell opens: the title on ViewLok when there, else its page in the catalogue ("tv:1399", notifications.ts in the app). */
export const releaseRef = (r: Release) => ('itemId' in r && r.itemId ? r.itemId : `${r.kind === 'sequel-released' ? 'movie' : 'tv'}:${r.tmdbId}`);

export interface LikedReleasesDeps {
  db: Db;
  /** Every title a member likes (LikeService.titlesOf). */
  titlesOf(userId: string): Promise<LikeEntry[]>;
  directory: UserDirectory;
  prefs: PrefsStore;
  notifications: NotificationService;
  tmdb: CachingTmdbClient;
  index: LibraryIndex;
  log: FastifyBaseLogger;
  now?: () => Date;
}

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

export class LikedReleases {
  private readonly now: () => Date;

  constructor(private readonly d: LikedReleasesDeps) {
    this.now = d.now ?? (() => new Date());
  }

  private told(userId: string, key: string): boolean {
    return this.d.db.prepare('SELECT 1 FROM liked_release_alerts WHERE user_id = ? AND alert = ?').get(userId, key) !== undefined;
  }

  private remember(userId: string, key: string): void {
    this.d.db.prepare('INSERT OR IGNORE INTO liked_release_alerts (user_id, alert, sent_at) VALUES (?, ?, ?)').run(userId, key, this.now().toISOString());
  }

  /** A pass (the task, every 6 h). Never throws; answers how many notifications went out. */
  async run(): Promise<number> {
    const today = PARIS_DAY.format(this.now());
    let sent = 0;
    let users;
    try {
      users = await this.d.directory.users();
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, 'liked releases: the members could not be read');
      return 0;
    }
    // One read of TMDB per title and language in a pass, shared by the members who like it.
    const looked = new Map<string, Promise<Release[]>>();
    for (const user of users) {
      if (user.policy.IsDisabled === true || !this.d.prefs.get(user.id).likedReleases) continue;
      let titles: LikeEntry[];
      try {
        titles = await this.d.titlesOf(user.id);
      } catch (err) {
        this.d.log.warn({ userId: user.id, err: (err as Error).message }, 'liked releases: a member\'s likes could not be read');
        continue;
      }
      const lang = this.d.notifications.translate(user.id).lang;
      const likedMovies = new Set(titles.filter((x) => x.MediaType === 'movie').map((x) => x.TmdbId));
      const releases: Release[] = [];
      for (const title of titles) {
        const key = `${title.MediaType}:${title.TmdbId}:${lang}`;
        if (!looked.has(key)) looked.set(key, this.releasesOf(title, lang, today).catch((err: unknown) => {
          this.d.log.warn({ mediaType: title.MediaType, tmdbId: title.TmdbId, err: (err as Error).message }, 'liked releases: a title could not be read');
          return [];
        }));
        // A sequel of a saga the member likes twice (two of its films) is one release; their own likes are not news.
        for (const r of await looked.get(key)!) {
          if (r.kind === 'sequel-released' && likedMovies.has(r.tmdbId)) continue;
          if (!releases.some((x) => alertKey(x) === alertKey(r))) releases.push(r);
        }
      }
      for (const r of releases) {
        const alert = alertKey(r);
        if (this.told(user.id, alert)) continue;
        // Remembered first: a channel failing is never a second notification at the next pass.
        this.remember(user.id, alert);
        await this.d.notifications.personal(user.id, 'LikedRelease', (t, l) => releaseMessage(r, today, t, l), r.posterPath, 'kind', releaseRef(r))
          .catch((err: unknown) => this.d.log.warn({ userId: user.id, alert, err: (err as Error).message }, 'liked releases: a notification failed'));
        this.d.log.info({ userId: user.id, alert }, 'liked releases: a member told');
        sent++;
      }
    }
    return sent;
  }

  /** The series of a show on ViewLok (a show filed as a season of another series: that series), as likes.ts's itemOf. */
  private seriesItem(tmdbId: number): string | null {
    const id = this.d.index.findItemId('tv', tmdbId);
    const entry = id ? this.d.index.get(id) : null;
    return entry?.type === 'Season' ? entry.seriesId : id;
  }

  /** What one liked title has to tell on `today`, in a language. Throws when TMDB fails. */
  private async releasesOf(title: LikeEntry, lang: string, today: string): Promise<Release[]> {
    if (title.MediaType === 'tv') {
      const json = await this.d.tmdb.show(title.TmdbId, lang);
      if (!isJson(json)) return [];
      return seasonReleases({
        tmdbId: title.TmdbId, title: text(json.name) ?? title.Title, posterPath: text(json.poster_path) ?? title.PosterPath, seasons: parseSeasons(json),
      }, today, (season) => (this.d.index.findSeasonItemId(title.TmdbId, season) ? this.seriesItem(title.TmdbId) : null));
    }
    const details = await this.d.tmdb.details('movie', title.TmdbId, lang);
    const collectionId = isJson(details) ? parseDetails(details, 'movie')?.CollectionId ?? null : null;
    if (!collectionId) return [];
    const collection = await this.d.tmdb.collection(collectionId, lang);
    if (!isJson(collection)) return [];
    const saga = text(collection.name) ?? title.Title;
    return sequelReleases(saga, parseCollectionParts(collection), today, new Set([title.TmdbId]), (tmdbId) => this.d.index.findItemId('movie', tmdbId));
  }
}
