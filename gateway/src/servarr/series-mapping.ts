// Where Sonarr files a TMDB show TMDB splits otherwise (JellyCrowd 1.8's SeriesMapping and its store): the TVDB series
// and, season by season, TMDB's numbering against Sonarr's - "Monster: The Lizzie Borden Story" S1 is "Monster" S4.
// Found once by the download client (download-client.ts, by air dates), then used by every exchange with Sonarr and by
// the library (library/index.ts): the request stays in TMDB's terms, Sonarr and the files in TVDB's.

import type { Db } from '../db.js';

export interface SeasonLink {
  tmdbSeason: number;
  sonarrSeason: number;
}

export interface SeriesMapping {
  tmdbId: number;
  tvdbId: number;
  tvdbTitle: string | null;
  seasons: SeasonLink[];
  createdAt: string;
}

/** The Sonarr season holding a TMDB season, or null when the mapping does not cover it. */
export const toSonarr = (m: SeriesMapping, tmdbSeason: number) => m.seasons.find((l) => l.tmdbSeason === tmdbSeason)?.sonarrSeason ?? null;

/** The TMDB season a Sonarr season stands for, or null when it is not the show's. */
export const toTmdb = (m: SeriesMapping, sonarrSeason: number) => m.seasons.find((l) => l.sonarrSeason === sonarrSeason)?.tmdbSeason ?? null;

/** A request's scope in Sonarr: its season mapped; a whole show mapped onto a single season is that season; else null. */
export const toSonarrScope = (m: SeriesMapping, tmdbSeason: number | null) =>
  tmdbSeason !== null ? toSonarr(m, tmdbSeason) : m.seasons.length === 1 ? m.seasons[0]!.sonarrSeason : null;

interface Row {
  tmdb_id: number;
  tvdb_id: number;
  tvdb_title: string | null;
  seasons: string;
  created_at: string;
}

function toMapping(r: Row): SeriesMapping {
  let seasons: SeasonLink[] = [];
  try {
    const parsed = JSON.parse(r.seasons) as { TmdbSeason?: unknown; SonarrSeason?: unknown }[];
    seasons = parsed.flatMap((l) => (typeof l?.TmdbSeason === 'number' && typeof l.SonarrSeason === 'number' ? [{ tmdbSeason: l.TmdbSeason, sonarrSeason: l.SonarrSeason }] : []));
  } catch {
    // an unreadable row maps nothing
  }
  return { tmdbId: r.tmdb_id, tvdbId: r.tvdb_id, tvdbTitle: r.tvdb_title, seasons, createdAt: r.created_at };
}

/** The mappings (table series_mappings, migration 12). */
export class SeriesMappingStore {
  constructor(private readonly db: Db) {}

  get(tmdbId: number): SeriesMapping | null {
    const row = this.db.prepare('SELECT * FROM series_mappings WHERE tmdb_id = ?').get(tmdbId) as Row | undefined;
    return row ? toMapping(row) : null;
  }

  /** The TMDB shows mapped into a TVDB series. */
  forTvdb(tvdbId: number): SeriesMapping[] {
    return (this.db.prepare('SELECT * FROM series_mappings WHERE tvdb_id = ? ORDER BY tmdb_id').all(tvdbId) as Row[]).map(toMapping);
  }

  all(): SeriesMapping[] {
    return (this.db.prepare('SELECT * FROM series_mappings ORDER BY tmdb_id').all() as Row[]).map(toMapping);
  }

  set(m: SeriesMapping): void {
    this.db.prepare(`INSERT INTO series_mappings (tmdb_id, tvdb_id, tvdb_title, seasons, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (tmdb_id) DO UPDATE SET tvdb_id = excluded.tvdb_id, tvdb_title = excluded.tvdb_title, seasons = excluded.seasons, created_at = excluded.created_at`)
      .run(m.tmdbId, m.tvdbId, m.tvdbTitle, JSON.stringify(m.seasons.map((l) => ({ TmdbSeason: l.tmdbSeason, SonarrSeason: l.sonarrSeason }))), m.createdAt);
  }

  remove(tmdbId: number): void {
    this.db.prepare('DELETE FROM series_mappings WHERE tmdb_id = ?').run(tmdbId);
  }
}
