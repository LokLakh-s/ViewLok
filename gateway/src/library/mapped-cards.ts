// A show Sonarr files as a season of another series, shown under its own name (ViewLok's own, 20/12/2026).
//
// « Monster: The Lizzie Borden Story » is a show of its own on TMDB, the season 4 of « Monster » on TVDB, which Sonarr
// and the files follow (servarr/series-mapping.ts). Jellyfin gives the whole series the card of TMDB's « Monster », that
// is Dahmer's: opened from « Mes médias », Lizzie Borden read « DAHMER - Monstre », its episodes all named « Monster »
// (seen by a member, 20/12/2026). Decided with the administrator: Lizzie Borden everywhere while it is the only one there; with other
// seasons, the series has a name they share and Lizzie Borden's stays on its season.
//
// Written on Jellyfin's items themselves, so that every screen and every app reads it:
//   - the series: name, summary, dates, genres, cast, tags and pictures of the show, or (several shows) the common name;
//   - the mapped seasons: the show's name, or TMDB's name of the season when the series already says the show;
//   - their episodes: TMDB's names and summaries, by the mapping.
//
// Its TMDB and TVDB ids are NOT touched: the index, the requests, the unowned cleanup and Jellyfin's watched state all go
// by them. A show's own TMDB id there would have its season (1 for TMDB, 4 on disk) read as nobody's, and deleted. Which
// show it is goes beside them instead, as SHOW_ID_KEY, for what is the catalogue's (the app's reviews, seasons, links).
//
// The texts written are locked field by field: LockData would lock every season and episode of the series with it
// (ItemUpdateController, Jellyfin 12.1). What the series said before is kept in mapped_cards and given back when it no
// longer holds that show alone. An administrator's own edit stays until TMDB's texts change.

import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db.js';
import type { JellyfinClient } from '../jellyfin.js';
import type { SeriesMapping, SeriesMappingStore } from '../servarr/series-mapping.js';
import { toTmdb } from '../servarr/series-mapping.js';
import type { TmdbClient } from '../tmdb.js';
import type { LibraryEntry, LibraryIndex } from './index.js';
import { SHOW_ID_KEY } from './sync.js';

const LANGUAGE = 'fr-FR';
const IMAGES = 'https://image.tmdb.org/t/p/original';
const MAX_CAST = 40;

type Json = Record<string, unknown>;
type ImageType = 'Primary' | 'Backdrop' | 'Logo' | 'Thumb';
type Pictures = Partial<Record<ImageType, string | null>>;

/** What of a series' card is written, hence kept to be given back. */
const KEPT = ['Name', 'OriginalTitle', 'Overview', 'PremiereDate', 'EndDate', 'ProductionYear', 'Status', 'Genres', 'Tags', 'Taglines', 'CommunityRating', 'People', 'LockedFields'] as const;

export interface MappedCardsDeps {
  db: Db;
  index: Pick<LibraryIndex, 'heldOnTvdb' | 'get'>;
  mappings: Pick<SeriesMappingStore, 'all'>;
  jellyfin: Pick<JellyfinClient, 'fullItem' | 'updateItem' | 'downloadImage' | 'deleteImage'>;
  tmdb: Pick<TmdbClient, 'details' | 'seasonEpisodes' | 'tvImages'>;
  /** Whether Jellyfin holds the series for another title (library/identity.ts): left alone until it is put right. */
  suspect?: (itemId: string) => boolean;
  admins: () => Promise<string[]>;
  log: FastifyBaseLogger;
  now?: () => Date;
}

interface Row {
  item_id: string;
  card: string;
  before: string | null;
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const objects = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const digest = (v: unknown) => createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? `${str(v)}T00:00:00.0000000Z` : null);
const lock = (item: Json, fields: string[]) => [...new Set([...strings(item.LockedFields), ...fields])];

/** The name the shows of a TVDB series share: « Monster (2022) » without its year. */
export const commonName = (tvdbTitle: string | null) => (tvdbTitle ?? '').replace(/\s*\(\d{4}\)\s*$/, '').trim();

/** TMDB's best picture of a kind: French, then English, then without words; never an SVG, which Jellyfin would not resize. */
function best(list: unknown, languages: (string | null)[]): string | null {
  const usable = objects(list).filter((i) => str(i.file_path) && !str(i.file_path).toLowerCase().endsWith('.svg'));
  for (const lang of languages) {
    const hit = usable.find((i) => (i.iso_639_1 ?? null) === lang);
    if (hit) return str(hit.file_path);
  }
  return null;
}

export class MappedCards {
  private adminId: string | null = null;

  constructor(private readonly d: MappedCardsDeps) {}

  /** Writes what is missing; resolves with how many items were written. Never throws: a failure waits for the next run. */
  async run(): Promise<number> {
    let written = 0;
    const seen = new Set<string>();
    try {
      const mappings = this.d.mappings.all();
      for (const tvdbId of new Set(mappings.map((m) => m.tvdbId))) {
        for (const held of this.d.index.heldOnTvdb(tvdbId)) {
          seen.add(held.series.itemId);
          if (this.d.suspect?.(held.series.itemId)) continue;
          written += await this.guard(held.series, () => this.series(held, mappings.filter((m) => m.tvdbId === tvdbId && m.tmdbId !== held.series.tmdbId)));
        }
      }
      // A series whose mapping went gets its own card back; one that is gone is forgotten.
      for (const row of this.d.db.prepare('SELECT * FROM mapped_cards').all() as Row[]) {
        const entry = this.d.index.get(row.item_id);
        if (!entry) this.forget(row.item_id);
        else if (row.before !== null && !seen.has(row.item_id)) written += await this.guard(entry, () => this.giveBack(entry, row));
      }
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, 'mapped shows: their cards could not be checked');
    }
    if (written > 0) this.d.log.info({ count: written }, 'mapped shows: cards written');
    return written;
  }

  private async guard(series: LibraryEntry, work: () => Promise<number>): Promise<number> {
    try {
      return await work();
    } catch (err) {
      this.d.log.warn({ itemId: series.itemId, series: series.name, err: (err as Error).message }, 'mapped shows: a card could not be written; tried again later');
      return 0;
    }
  }

  private row(itemId: string): Row | null {
    return (this.d.db.prepare('SELECT * FROM mapped_cards WHERE item_id = ?').get(itemId) as Row | undefined) ?? null;
  }

  private record(itemId: string, card: string, before: string | null): void {
    this.d.db.prepare(`INSERT INTO mapped_cards (item_id, card, before, written_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (item_id) DO UPDATE SET card = excluded.card, before = excluded.before, written_at = excluded.written_at`)
      .run(itemId, card, before, (this.d.now?.() ?? new Date()).toISOString());
  }

  private forget(itemId: string): void {
    this.d.db.prepare('DELETE FROM mapped_cards WHERE item_id = ?').run(itemId);
  }

  private async read(itemId: string): Promise<Json> {
    this.adminId ??= (await this.d.admins())[0] ?? null;
    if (!this.adminId) throw new Error('no administrator to read it as');
    const item = await this.d.jellyfin.fullItem(itemId, this.adminId);
    if (!item) throw new Error('Jellyfin has no such item');
    return item;
  }

  /** A series some shows are mapped into: its own card, its mapped seasons', their episodes'. */
  private async series(held: ReturnType<LibraryIndex['heldOnTvdb']>[number], mappings: SeriesMapping[]): Promise<number> {
    const numbers = [...new Set(held.episodes.flatMap((e) => (e.seasonNumber !== null && e.seasonNumber > 0 ? [e.seasonNumber] : [])))];
    const ownerOf = (season: number) => mappings.find((m) => toTmdb(m, season) !== null) ?? null;
    const owners = new Set(numbers.map(ownerOf));
    const row = this.row(held.series.itemId);
    const shows = [...owners].filter((m): m is SeriesMapping => m !== null);
    // Nothing of a mapped show there (any more).
    if (shows.length === 0) return row ? this.giveBack(held.series, row) : 0;
    const alone = owners.size === 1 ? shows[0]! : null;
    const details = new Map<number, Json>();
    for (const m of shows) details.set(m.tmdbId, (await this.d.tmdb.details('tv', m.tmdbId, LANGUAGE)) as Json);

    let written = alone
      ? await this.asShow(held.series, row, alone, details.get(alone.tmdbId)!)
      : await this.asFamily(held.series, row, commonName(shows[0]!.tvdbTitle));
    for (const season of held.seasons) {
      const owner = season.seasonNumber === null ? null : ownerOf(season.seasonNumber);
      if (!owner || !numbers.includes(season.seasonNumber!)) continue;
      const tmdbSeason = toTmdb(owner, season.seasonNumber!)!;
      const json = (await this.d.tmdb.seasonEpisodes(owner.tmdbId, tmdbSeason, LANGUAGE)) as Json;
      written += await this.season(season, json, details.get(owner.tmdbId)!, { alone: alone !== null, single: owner.seasons.length === 1 });
      const texts = new Map(objects(json.episodes).map((e) => [e.episode_number, { name: str(e.name), overview: str(e.overview) }]));
      for (const e of held.episodes) {
        const text = e.seasonNumber === season.seasonNumber && e.episodeNumber !== null ? texts.get(e.episodeNumber) : undefined;
        if (text?.name) written += await this.texts(e, text.name, text.overview);
      }
    }
    return written;
  }

  /** Whether the card is to be written: never yet, TMDB's texts changed, or Jellyfin took its former name again. */
  private due(entry: LibraryEntry, row: Row | null, card: string, name: string): boolean {
    if (!row || row.card !== card) return true;
    const before = row.before ? (JSON.parse(row.before) as Json) : null;
    return entry.name !== name && before !== null && entry.name === before.Name;
  }

  /** What the series says of itself, kept before anything is written; kept anew once Jellyfin identified it otherwise. */
  private keep(series: LibraryEntry, row: Row | null, item: Json): Json {
    const before = row?.before ? (JSON.parse(row.before) as Json) : null;
    if (before && before.tmdbId === series.tmdbId) return before;
    const fresh: Json = { tmdbId: series.tmdbId };
    for (const k of KEPT) fresh[k] = item[k] ?? null;
    this.record(series.itemId, '', JSON.stringify(fresh));
    return fresh;
  }

  private providerIds(item: Json, show: number | null): Json {
    const ids = Object.fromEntries(Object.entries(isObject(item.ProviderIds) ? item.ProviderIds : {}).filter(([k]) => k.toLowerCase() !== SHOW_ID_KEY.toLowerCase()));
    return show === null ? ids : { ...ids, [SHOW_ID_KEY]: String(show) };
  }

  /** The only show there: its whole card. */
  private async asShow(series: LibraryEntry, row: Row | null, m: SeriesMapping, show: Json): Promise<number> {
    const name = str(show.name);
    if (!name) throw new Error(`TMDB has no name for the show ${m.tmdbId}`);
    const overview = str(show.overview);
    const card = `show:${m.tmdbId}:${digest([name, overview])}`;
    if (!this.due(series, row, card, name)) return 0;
    const item = await this.read(series.itemId);
    const before = this.keep(series, row, item);
    const premiere = day(show.first_air_date);
    const ended = ['Ended', 'Canceled'].includes(str(show.status));
    const credits = isObject(show.credits) ? show.credits : {};
    const keywords = isObject(show.keywords) ? show.keywords : {};
    const names = (v: unknown) => objects(v).map((x) => str(x.name)).filter(Boolean);
    await this.d.jellyfin.updateItem(series.itemId, {
      ...item, Name: name, OriginalTitle: str(show.original_name), Overview: overview, PremiereDate: premiere, EndDate: ended ? day(show.last_air_date) : null,
      ProductionYear: premiere ? Number(premiere.slice(0, 4)) : null, Status: ended ? 'Ended' : 'Continuing', Genres: names(show.genres), Tags: names(keywords.results),
      Taglines: str(show.tagline) ? [str(show.tagline)] : [], CommunityRating: typeof show.vote_average === 'number' && show.vote_average > 0 ? show.vote_average : null,
      People: objects(credits.cast).slice(0, MAX_CAST).filter((p) => str(p.name)).map((p) => ({ Name: str(p.name), Role: str(p.character), Type: 'Actor' })),
      LockedFields: lock(item, ['Name', 'Overview', 'Genres', 'Cast', 'Tags']), ProviderIds: this.providerIds(item, m.tmdbId),
    });
    await this.pictures(series.itemId, item, await this.showPictures(m.tmdbId, show));
    this.record(series.itemId, card, JSON.stringify(before));
    this.d.log.info({ itemId: series.itemId, was: item.Name, as: name, tmdbId: m.tmdbId }, 'mapped shows: the series shown as the only show it holds');
    return 1;
  }

  /** Several shows there: the series' own card, under the name they share. */
  private async asFamily(series: LibraryEntry, row: Row | null, common: string): Promise<number> {
    const name = common || series.name;
    const card = `family:${name}`;
    if (!this.due(series, row, card, name)) return 0;
    const item = await this.read(series.itemId);
    const before = this.keep(series, row, item);
    // The pictures first: once the mark is gone, nothing says they are still the show's.
    await this.ownPictures(series, item);
    await this.d.jellyfin.updateItem(series.itemId, {
      ...item, ...this.own(before), Name: name, LockedFields: lock(before, ['Name']), ProviderIds: this.providerIds(item, null),
    });
    this.record(series.itemId, card, JSON.stringify(before));
    this.d.log.info({ itemId: series.itemId, was: item.Name, as: name }, 'mapped shows: the series shown under the name its shows share');
    return 1;
  }

  /** Nothing of a mapped show there: the series as it was. */
  private async giveBack(series: LibraryEntry, row: Row): Promise<number> {
    if (row.before === null) return 0;
    const item = await this.read(series.itemId);
    const before = JSON.parse(row.before) as Json;
    // Identified as another title meanwhile: that card is Jellyfin's own, only the locks and the mark go.
    const same = before.tmdbId === series.tmdbId;
    if (same) await this.ownPictures(series, item);
    await this.d.jellyfin.updateItem(series.itemId, {
      ...item, ...(same ? this.own(before) : {}), LockedFields: strings(before.LockedFields), ProviderIds: this.providerIds(item, null),
    });
    this.forget(series.itemId);
    this.d.log.info({ itemId: series.itemId, was: item.Name, as: same ? before.Name : item.Name }, 'mapped shows: the series given its own card back');
    return 1;
  }

  private own(before: Json): Json {
    return Object.fromEntries(KEPT.map((k) => [k, before[k] ?? (['Genres', 'Tags', 'Taglines', 'People', 'LockedFields'].includes(k) ? [] : null)]));
  }

  /** The series' own pictures again, when it carries a show's (the mark says so). */
  private async ownPictures(series: LibraryEntry, item: Json): Promise<void> {
    const marked = isObject(item.ProviderIds) && Object.keys(item.ProviderIds).some((k) => k.toLowerCase() === SHOW_ID_KEY.toLowerCase());
    if (!marked || series.tmdbId === null) return;
    const show = (await this.d.tmdb.details('tv', series.tmdbId, LANGUAGE)) as Json;
    await this.pictures(series.itemId, item, await this.showPictures(series.tmdbId, show));
  }

  private async season(season: LibraryEntry, json: Json, show: Json, o: { alone: boolean; single: boolean }): Promise<number> {
    const own = str(json.name) || season.name;
    const name = o.alone ? own : o.single ? str(show.name) : `${str(show.name)} · ${own}`;
    const overview = str(json.overview) || str(show.overview);
    const card = `season:${digest([name, overview])}`;
    if (!this.due(season, this.row(season.itemId), card, name)) return 0;
    const item = await this.read(season.itemId);
    await this.d.jellyfin.updateItem(season.itemId, { ...item, Name: name, Overview: overview, LockedFields: lock(item, ['Name', 'Overview']) });
    const poster = str(json.poster_path) || str(show.poster_path);
    if (poster) await this.d.jellyfin.downloadImage(season.itemId, 'Primary', IMAGES + poster);
    this.record(season.itemId, card, null);
    return 1;
  }

  private async texts(episode: LibraryEntry, name: string, overview: string): Promise<number> {
    const card = `episode:${digest([name, overview])}`;
    if (!this.due(episode, this.row(episode.itemId), card, name)) return 0;
    const item = await this.read(episode.itemId);
    await this.d.jellyfin.updateItem(episode.itemId, { ...item, Name: name, Overview: overview || (item.Overview ?? null), LockedFields: lock(item, ['Name', 'Overview']) });
    this.record(episode.itemId, card, null);
    return 1;
  }

  private async showPictures(tmdbId: number, show: Json): Promise<Pictures> {
    const all = (await this.d.tmdb.tvImages(tmdbId, 'fr,en,null')) as Json;
    return {
      Primary: str(show.poster_path) || best(all.posters, ['fr', 'en', null]),
      Backdrop: str(show.backdrop_path) || best(all.backdrops, [null, 'fr', 'en']),
      Logo: best(all.logos, ['fr', 'en', null]),
      Thumb: best(all.backdrops, ['fr', 'en']),
    };
  }

  /** Puts pictures on an item. A kind the show has none of is taken off: the other show's would stay. */
  private async pictures(itemId: string, item: Json, pictures: Pictures): Promise<void> {
    const tags = isObject(item.ImageTags) ? item.ImageTags : {};
    for (const [type, path] of Object.entries(pictures) as [ImageType, string | null][]) {
      if (path) await this.d.jellyfin.downloadImage(itemId, type, IMAGES + path);
      if (type === 'Backdrop') {
        // Jellyfin adds a backdrop after those it has: the former ones go, from the first.
        if (path) for (let i = strings(item.BackdropImageTags).length; i > 0; i--) await this.d.jellyfin.deleteImage(itemId, type, 0);
      } else if (!path && type !== 'Primary' && tags[type]) await this.d.jellyfin.deleteImage(itemId, type);
    }
  }
}
