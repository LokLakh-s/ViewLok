// The library index: Jellyfin's movies, series, seasons and episodes by TMDB id, with their
// sizes, kept in SQLite by library/sync.ts. It answers what JellyCrowd's LibraryMatcher asked
// Jellyfin's internals (JC/Services/LibraryMatcher.cs), which ViewLok cannot reach.
//
// Verified on Jellyfin 12.1 (docs/sortie-jellycrowd/README.md, « Vérifications »):
//   - movies and series carry the TMDB id in ProviderIds.Tmdb; a season's ProviderIds.Tmdb is
//     TMDB's id of the season, another id space, so seasons and episodes hang off their series;
//   - an item's size is that of its own media source (MediaSources[].Id = the item's Id): for
//     a movie with two versions, JellyCrowd 1.5 counts the primary file only, as here;
//   - virtual (missing) episodes are left out by the sweep (LocationType "Virtual"), as
//     JellyCrowd leaves them out of what counts as present (LibraryMatcher.cs:293, 302-310).
//
// Where JellyCrowd takes "the first" matching item, the order of Jellyfin's database decides,
// which nothing documents; here the smallest item id wins, so that answers are stable.

import type { Db } from '../db.js';
import { toSonarr, toTmdb, type SeriesMapping, type SeriesMappingStore } from '../servarr/series-mapping.js';

export type LibraryItemType = 'Movie' | 'Series' | 'Season' | 'Episode';

export interface LibraryEntry {
  itemId: string;
  type: LibraryItemType;
  name: string;
  /** Movies and series only. */
  tmdbId: number | null;
  /** Series only: their TVDB id, where a show Sonarr files under another series is found (JellyCrowd 1.8). */
  tvdbId?: number | null;
  /** Seasons and episodes. */
  seriesId: string | null;
  /** Episodes. */
  seasonId: string | null;
  /** Seasons: their number; episodes: their season's number. */
  seasonNumber: number | null;
  /** Episodes. */
  episodeNumber: number | null;
  /** Episodes of one file (S01E01-E02, Jellyfin's IndexNumberEnd): the last one it holds; null for one episode. */
  episodeNumberEnd?: number | null;
  /** Movies and episodes: bytes of the item's own media source. */
  sizeBytes: number | null;
}

/** A row of LibraryMatcher.ListLibraryMedia (JC/Models/LibraryMediaItem.cs), without owners. */
export interface LibraryMedia {
  jellyfinItemId: string;
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  season: number | null;
  title: string;
  sizeBytes: number;
  /** The show a season (or a show listed whole) belongs to: deleting it deletes the whole show. Null for a movie. */
  seriesItemId: string | null;
}

interface Row {
  item_id: string;
  type: LibraryItemType;
  name: string;
  tmdb_id: number | null;
  tvdb_id: number | null;
  series_id: string | null;
  season_id: string | null;
  season_number: number | null;
  episode_number: number | null;
  episode_number_end: number | null;
  size_bytes: number | null;
}

const toEntry = (r: Row): LibraryEntry => ({
  itemId: r.item_id,
  type: r.type,
  name: r.name,
  tmdbId: r.tmdb_id,
  tvdbId: r.tvdb_id,
  seriesId: r.series_id,
  seasonId: r.season_id,
  seasonNumber: r.season_number,
  episodeNumber: r.episode_number,
  episodeNumberEnd: r.episode_number_end,
  sizeBytes: r.size_bytes,
});

/** Whether two entries say the same thing (an update that changes nothing is not one). */
export const sameEntry = (a: LibraryEntry, b: LibraryEntry) => ENTRY_FIELDS.every((k) => (a[k] ?? null) === (b[k] ?? null));
const ENTRY_FIELDS = [
  'itemId', 'type', 'name', 'tmdbId', 'tvdbId', 'seriesId', 'seasonId', 'seasonNumber', 'episodeNumber', 'episodeNumberEnd', 'sizeBytes',
] as const satisfies readonly (keyof LibraryEntry)[];

/** An episode row holds `episode` when it is its number or within its file's range (S01E01-E02 holds 2). */
const HOLDS_EPISODE = 'episode_number <= ? AND COALESCE(episode_number_end, episode_number) >= ?';

/**
 * A TMDB show as the library holds it (JellyCrowd 1.8's LibraryMatcher.Show): its series item(s), and which of their
 * seasons are the show's. Mapped onto another series (series-mapping.ts), only the mapped seasons, in Sonarr's
 * numbering; a series other shows are mapped into, all but the seasons they claim.
 */
interface Show {
  series: string[];
  mapping: SeriesMapping | null;
  claimed: Set<number>;
}

const restricted = (show: Show) => show.mapping !== null || show.claimed.size > 0;
/** The library season holding a TMDB season, or null when that season is not the show's. */
const librarySeason = (show: Show, tmdbSeason: number) => (show.mapping ? toSonarr(show.mapping, tmdbSeason) : show.claimed.has(tmdbSeason) ? null : tmdbSeason);
/** The TMDB season a library season stands for, or null when it is not the show's. */
const tmdbSeasonOf = (show: Show, season: number) => (show.mapping ? toTmdb(show.mapping, season) : show.claimed.has(season) ? null : season);

export class LibraryIndex {
  /** mappings: where Sonarr files the TMDB shows TMDB splits otherwise (none: every show by its own TMDB id). */
  constructor(private readonly db: Db, private readonly mappings: SeriesMappingStore | null = null) {}

  get(itemId: string): LibraryEntry | null {
    const row = this.db.prepare('SELECT * FROM library_items WHERE item_id = ?').get(itemId) as Row | undefined;
    return row ? toEntry(row) : null;
  }

  all(): LibraryEntry[] {
    return (this.db.prepare('SELECT * FROM library_items ORDER BY item_id').all() as Row[]).map(toEntry);
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM library_items').get() as { n: number }).n;
  }

  private seriesBy(column: 'tmdb_id' | 'tvdb_id', id: number): string[] {
    return (this.db.prepare(`SELECT item_id FROM library_items WHERE type = 'Series' AND ${column} = ? ORDER BY item_id`).all(id) as { item_id: string }[]).map((r) => r.item_id);
  }

  private hasEpisode(seriesId: string, show?: Show): boolean {
    if (!show || !restricted(show)) {
      return this.db.prepare("SELECT 1 FROM library_items WHERE type = 'Episode' AND series_id = ? LIMIT 1").get(seriesId) !== undefined;
    }
    const seasons = this.db.prepare("SELECT DISTINCT season_number AS n FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number IS NOT NULL").all(seriesId) as { n: number }[];
    return seasons.some((r) => tmdbSeasonOf(show, r.n) !== null);
  }

  /**
   * FindShow (JellyCrowd 1.8): the series its own TMDB id names, or - when Sonarr files it under another series - that
   * series, by its TVDB id; a copy filed under the show's own TMDB id (added by hand) still wins when it holds an
   * episode. Seasons other TMDB shows are mapped onto are not this one's.
   */
  private findShow(tmdbId: number): Show | null {
    const mapping = this.mappings?.get(tmdbId) ?? null;
    let series = this.seriesBy('tmdb_id', tmdbId);
    if (mapping) {
      if (series.some((id) => this.hasEpisode(id))) return { series, mapping: null, claimed: new Set() };
      series = this.seriesBy('tvdb_id', mapping.tvdbId);
    }
    if (series.length === 0) return null;
    const claimed = new Set<number>();
    if (!mapping && this.mappings) {
      for (const id of series) {
        const tvdb = (this.db.prepare('SELECT tvdb_id FROM library_items WHERE item_id = ?').get(id) as { tvdb_id: number | null } | undefined)?.tvdb_id ?? null;
        if (tvdb === null) continue;
        for (const other of this.mappings.forTvdb(tvdb)) if (other.tmdbId !== tmdbId) for (const l of other.seasons) claimed.add(l.sonarrSeason);
      }
    }
    return { series, mapping, claimed };
  }

  /** The series of a TVDB id with their seasons and episodes (ViewLok only, 20/12/2026: mapped-cards.ts). */
  heldOnTvdb(tvdbId: number): { series: LibraryEntry; seasons: LibraryEntry[]; episodes: LibraryEntry[] }[] {
    const of = this.db.prepare('SELECT * FROM library_items WHERE series_id = ? AND type = ? ORDER BY season_number, episode_number, item_id');
    return this.seriesBy('tvdb_id', tvdbId).map((id) => ({
      series: this.get(id)!,
      seasons: (of.all(id, 'Season') as Row[]).map(toEntry),
      episodes: (of.all(id, 'Episode') as Row[]).map(toEntry),
    }));
  }

  private seasonItem(seriesId: string, season: number): string | null {
    const row = this.db.prepare("SELECT item_id FROM library_items WHERE type = 'Season' AND series_id = ? AND season_number = ? ORDER BY item_id LIMIT 1").get(seriesId, season) as { item_id: string } | undefined;
    return row?.item_id ?? null;
  }

  /**
   * The movie, or the series, of a TMDB id (LibraryMatcher.FindItemId, :33-62). A series
   * counts only once it holds an episode: Jellyfin keeps an emptied series and its seasons.
   */
  findItemId(mediaType: string, tmdbId: number): string | null {
    if (mediaType === 'movie') {
      const row = this.db.prepare("SELECT item_id FROM library_items WHERE type = 'Movie' AND tmdb_id = ? ORDER BY item_id LIMIT 1").get(tmdbId) as { item_id: string } | undefined;
      return row?.item_id ?? null;
    }
    if (mediaType === 'tv') {
      const show = this.findShow(tmdbId);
      if (!show) return null;
      for (const series of show.series) {
        if (!this.hasEpisode(series, show)) continue;
        // A show mapped onto a single season of another series is that season: deleting "the show" must not take
        // the rest of the series with it.
        if (show.mapping && show.mapping.seasons.length === 1) {
          const season = this.seasonItem(series, show.mapping.seasons[0]!.sonarrSeason);
          if (season) return season;
        }
        return series;
      }
      return null;
    }
    return null;
  }

  /** Every series' TMDB id (ViewLok only, 22/10/2026: the sagas of films, catalog/saga-registry.ts). */
  listSeriesTmdbIds(): number[] {
    return (this.db.prepare("SELECT DISTINCT tmdb_id AS id FROM library_items WHERE type = 'Series' AND tmdb_id IS NOT NULL ORDER BY 1").all() as { id: number }[]).map((r) => r.id);
  }

  /** Whether the title is in the library (LibraryMatcher.Exists, :30). */
  exists(mediaType: string, tmdbId: number): boolean {
    return this.findItemId(mediaType, tmdbId) !== null;
  }

  /**
   * An episode of the season (the given one, or any), or the series for a whole show
   * (LibraryMatcher.FindEpisodeItemId, :65-105).
   */
  findEpisodeItemId(seriesTmdbId: number, season: number | null, episode: number | null): string | null {
    if (season === null) return this.findItemId('tv', seriesTmdbId);
    const show = this.findShow(seriesTmdbId);
    const inLibrary = show ? librarySeason(show, season) : null;
    if (!show || inLibrary === null) return null;
    const series = show.series[0]!;
    const row = (episode === null
      ? this.db.prepare("SELECT item_id FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number = ? ORDER BY item_id LIMIT 1").get(series, inLibrary)
      // The file of that number first, else the one whose range holds it (S01E01-E02 for episode 2).
      : this.db.prepare(`SELECT item_id FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number = ? AND ${HOLDS_EPISODE} ORDER BY episode_number <> ?, item_id LIMIT 1`)
        .get(series, inLibrary, episode, episode, episode)) as { item_id: string } | undefined;
    return row?.item_id ?? null;
  }

  /** The season item of a series (LibraryMatcher.FindSeasonItemId, :141-175). */
  findSeasonItemId(seriesTmdbId: number, season: number): string | null {
    const show = this.findShow(seriesTmdbId);
    const inLibrary = show ? librarySeason(show, season) : null;
    return show && inLibrary !== null ? this.seasonItem(show.series[0]!, inLibrary) : null;
  }

  /**
   * Bytes on disk for a title (LibraryMatcher.GetSizeBytes, :108-138, SumEpisodeSizes :312-337): every movie of the
   * TMDB id, or for shows the episodes of every series of the id, narrowed to the season and
   * episode when given.
   */
  getSizeBytes(mediaType: string, tmdbId: number, season: number | null = null, episode: number | null = null): number {
    if (mediaType === 'movie') {
      return (this.db.prepare("SELECT COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Movie' AND tmdb_id = ?").get(tmdbId) as { n: number }).n;
    }
    if (mediaType !== 'tv') return 0;
    const show = this.findShow(tmdbId);
    if (!show) return 0;
    let total = 0;
    for (const series of show.series) {
      if (season !== null) {
        const inLibrary = librarySeason(show, season);
        if (inLibrary === null) continue;
        let sql = "SELECT COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number = ?";
        const args: (string | number)[] = [series, inLibrary];
        if (episode !== null) {
          sql += ' AND episode_number = ?';
          args.push(episode);
        }
        total += (this.db.prepare(sql).get(...args) as { n: number }).n;
      } else if (restricted(show)) {
        // What is the show's only: the seasons it holds in that series.
        const rows = this.db.prepare("SELECT season_number AS s, COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Episode' AND series_id = ? GROUP BY season_number").all(series) as { s: number | null; n: number }[];
        total += rows.filter((r) => r.s !== null && tmdbSeasonOf(show, r.s) !== null).reduce((sum, r) => sum + r.n, 0);
      } else {
        total += (this.db.prepare("SELECT COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Episode' AND series_id = ?").get(series) as { n: number }).n;
      }
    }
    return total;
  }

  /**
   * The episodes present on disk, as (season, episode) (LibraryMatcher.ListEpisodeKeys, :261-299); a file of several
   * episodes (S01E01-E02) counts for each (ViewLok only, 30/10/2026: JellyCrowd counted it as its first one).
   */
  listEpisodeKeys(seriesTmdbId: number, season: number | null = null): { season: number; episode: number }[] {
    const show = this.findShow(seriesTmdbId);
    if (!show) return [];
    const series = show.series[0]!;
    let inLibrary: number | null = null;
    if (season !== null) {
      inLibrary = librarySeason(show, season);
      if (inLibrary === null) return [];
    }
    const columns = 'season_number AS season, episode_number AS episode, episode_number_end AS last';
    const rows = (inLibrary === null
      ? this.db.prepare(`SELECT ${columns} FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number IS NOT NULL AND episode_number IS NOT NULL`).all(series)
      : this.db.prepare(`SELECT ${columns} FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number = ? AND episode_number IS NOT NULL`).all(series, inLibrary)) as { season: number; episode: number; last: number | null }[];
    const keys = new Map<string, { season: number; episode: number }>();
    for (const r of rows) {
      // In TMDB's numbering: a mapped show's seasons translated, a host series' claimed seasons left out.
      const tmdb = tmdbSeasonOf(show, r.season);
      if (tmdb === null) continue;
      for (let episode = r.episode; episode <= Math.max(r.episode, r.last ?? r.episode); episode++) keys.set(`${tmdb}:${episode}`, { season: tmdb, episode });
    }
    return [...keys.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
  }

  /**
   * Every movie, and every season of every series, with a TMDB id and its size
   * (LibraryMatcher.ListLibraryMedia, :178-244): ownership is per season, so a series is
   * listed by season, or as a whole when it has no numbered season.
   */
  listLibraryMedia(): LibraryMedia[] {
    const out: LibraryMedia[] = [];
    for (const m of this.db.prepare("SELECT * FROM library_items WHERE type = 'Movie' AND tmdb_id IS NOT NULL ORDER BY item_id").all() as Row[]) {
      out.push({ jellyfinItemId: m.item_id, tmdbId: m.tmdb_id!, mediaType: 'movie', season: null, title: m.name, sizeBytes: m.size_bytes ?? 0, seriesItemId: null });
    }
    const seasonSize = this.db.prepare("SELECT COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Episode' AND series_id = ? AND season_number = ?");
    const seriesSize = this.db.prepare("SELECT COALESCE(SUM(size_bytes), 0) AS n FROM library_items WHERE type = 'Episode' AND series_id = ?");
    const seasonsOf = this.db.prepare("SELECT * FROM library_items WHERE type = 'Season' AND series_id = ? AND season_number IS NOT NULL ORDER BY season_number, item_id");
    // A season another TMDB show is mapped onto is listed as that show's (JellyCrowd 1.8).
    for (const s of this.db.prepare("SELECT * FROM library_items WHERE type = 'Series' AND (tmdb_id IS NOT NULL OR tvdb_id IS NOT NULL) ORDER BY item_id").all() as Row[]) {
      const mapped = s.tvdb_id !== null && this.mappings ? this.mappings.forTvdb(s.tvdb_id) : [];
      if (s.tmdb_id === null && mapped.length === 0) continue;
      const seasons = seasonsOf.all(s.item_id) as Row[];
      let emitted = 0;
      for (const season of seasons) {
        const owner = mapped.find((m) => toTmdb(m, season.season_number!) !== null);
        if (!owner && s.tmdb_id === null) continue;
        const size = (seasonSize.get(s.item_id, season.season_number) as { n: number }).n;
        out.push({
          jellyfinItemId: season.item_id, tmdbId: owner ? owner.tmdbId : s.tmdb_id!, mediaType: 'tv',
          season: owner ? toTmdb(owner, season.season_number!) : season.season_number, title: s.name, sizeBytes: size, seriesItemId: s.item_id,
        });
        emitted++;
      }
      if (emitted === 0 && s.tmdb_id !== null) {
        out.push({ jellyfinItemId: s.item_id, tmdbId: s.tmdb_id, mediaType: 'tv', season: null, title: s.name, sizeBytes: (seriesSize.get(s.item_id) as { n: number }).n, seriesItemId: s.item_id });
      }
    }
    return out;
  }

  /**
   * An episode in TMDB's terms (ViewLok's own, 09/12/2026): its show,
   * season and number(s). A season another TMDB show is mapped onto (series-mapping.ts) is that show's.
   */
  episodeKey(itemId: string): { tmdbId: number; season: number; episode: number; last: number } | null {
    const ep = this.get(itemId);
    if (!ep || ep.type !== 'Episode' || ep.seasonNumber === null || ep.episodeNumber === null || !ep.seriesId) return null;
    const series = this.get(ep.seriesId);
    if (!series) return null;
    const last = Math.max(ep.episodeNumber, ep.episodeNumberEnd ?? ep.episodeNumber);
    if (this.mappings && series.tvdbId != null) {
      for (const m of this.mappings.forTvdb(series.tvdbId)) {
        const season = m.tmdbId === series.tmdbId ? null : toTmdb(m, ep.seasonNumber);
        if (season !== null) return { tmdbId: m.tmdbId, season, episode: ep.episodeNumber, last };
      }
    }
    return series.tmdbId === null ? null : { tmdbId: series.tmdbId, season: ep.seasonNumber, episode: ep.episodeNumber, last };
  }

  /** The series of an entry (itself for a series), for the TMDB id seasons and episodes lack. */
  seriesOf(entry: LibraryEntry): LibraryEntry | null {
    if (entry.type === 'Series') return entry;
    return entry.seriesId ? this.get(entry.seriesId) : null;
  }

  /**
   * Writes entries (insert or replace). Resolves with those that are new and those that
   * changed, each as it now is.
   */
  upsert(entries: readonly LibraryEntry[], at: Date): { added: LibraryEntry[]; updated: LibraryEntry[] } {
    const added: LibraryEntry[] = [];
    const updated: LibraryEntry[] = [];
    const write = this.db.prepare(`
      INSERT INTO library_items (item_id, type, name, tmdb_id, tvdb_id, series_id, season_id, season_number, episode_number, episode_number_end, size_bytes, synced_at)
      VALUES (@itemId, @type, @name, @tmdbId, @tvdbId, @seriesId, @seasonId, @seasonNumber, @episodeNumber, @episodeNumberEnd, @sizeBytes, @at)
      ON CONFLICT (item_id) DO UPDATE SET type = excluded.type, name = excluded.name, tmdb_id = excluded.tmdb_id, tvdb_id = excluded.tvdb_id,
        series_id = excluded.series_id, season_id = excluded.season_id, season_number = excluded.season_number,
        episode_number = excluded.episode_number, episode_number_end = excluded.episode_number_end, size_bytes = excluded.size_bytes, synced_at = excluded.synced_at`);
    this.db.transaction(() => {
      for (const entry of entries) {
        const before = this.get(entry.itemId);
        write.run({ tvdbId: null, episodeNumberEnd: null, ...entry, at: at.toISOString() });
        if (!before) added.push(entry);
        else if (!sameEntry(before, entry)) updated.push(entry);
      }
    })();
    return { added, updated };
  }

  /**
   * Forgets an item Jellyfin was just asked to delete, with what it holds (a show's seasons and episodes, a season's
   * episodes), without waiting for Jellyfin's announcement (some 30 s later, 16/10/2026): a list read meanwhile no
   * longer shows it. The announcement, when it comes, finds nothing left to remove.
   */
  forget(itemId: string): LibraryEntry[] {
    const item = this.get(itemId);
    if (!item) return [];
    // A season's episodes by their season id, or by their show and season number when Jellyfin gave none.
    const within = item.type === 'Season'
      ? this.db.prepare("SELECT item_id FROM library_items WHERE season_id = ? OR (type = 'Episode' AND series_id = ? AND season_number = ?)")
        .all(itemId, item.seriesId, item.seasonNumber)
      : this.db.prepare('SELECT item_id FROM library_items WHERE series_id = ? OR season_id = ?').all(itemId, itemId);
    return this.remove([itemId, ...(within as { item_id: string }[]).map((r) => r.item_id)]);
  }

  /** Forgets items; resolves with those the index had, as they were. */
  remove(itemIds: readonly string[]): LibraryEntry[] {
    const removed: LibraryEntry[] = [];
    const del = this.db.prepare('DELETE FROM library_items WHERE item_id = ?');
    this.db.transaction(() => {
      for (const id of itemIds) {
        const before = this.get(id);
        if (!before) continue;
        del.run(id);
        removed.push(before);
      }
    })();
    return removed;
  }

  /** The ids the index holds, for the full sweep's comparison. */
  ids(): Set<string> {
    return new Set((this.db.prepare('SELECT item_id FROM library_items').all() as { item_id: string }[]).map((r) => r.item_id));
  }
}
