// The seasons and episodes a member can ask for, as JellyCrowd's SeriesStructureProvider decides
// (JC/Services/SeriesStructureProvider.cs, line references below): Sonarr is the authority when
// it is the download backend - its TVDB numbering is what gets downloaded - TMDB otherwise, and on
// any Sonarr failure. When TMDB and Sonarr split a show differently (an anime TMDB keeps in one
// season, say), no episode is offered: the season goes as a whole (lesson 14).

import type { FastifyBaseLogger } from 'fastify';
import { parseEpisodes, parseSeasons, type Episode, type Season } from '../catalog/parse.js';
import type { SeriesStructure } from '../catalog/service.js';
import type { Settings } from '../settings.js';
import type { CachingTmdbClient } from '../tmdb.js';
import type { ServarrClient } from './client.js';
import { parseTvdbId } from './download-client.js';
import { parseSonarrSeasonEpisodes, parseSonarrSeasons, idOf } from './parse.js';
import type { SeriesMappingStore } from './series-mapping.js';

const str = (s: Settings, k: string) => (typeof s[k] === 'string' ? (s[k] as string) : '');

/** SonarrUsable (:145-148): the backend, its address and key (no root folder or profile needed to read). */
const sonarrUsable = (s: Settings) => s.DownloadBackend === 'servarr' && !!str(s, 'SonarrUrl').trim() && !!str(s, 'SonarrApiKey').trim();

/** Offerable (:165-166): a season known to be empty is left out; an unknown count stays. */
const offerable = (seasons: Season[]) => seasons.filter((s) => s.EpisodeCount !== 0);

/** Numbers (:168-169). */
const numbers = (seasons: Season[]) => new Set(seasons.filter((s) => s.SeasonNumber > 0 && s.EpisodeCount !== 0).map((s) => s.SeasonNumber));

/**
 * mappings: a show Sonarr files under another series (JellyCrowd 1.8) is offered and requested in TMDB's numbering,
 * which its mapping translates.
 */
export function servarrSeriesStructure(tmdb: CachingTmdbClient, servarr: ServarrClient, settings: () => Settings, log: FastifyBaseLogger, mappings: SeriesMappingStore | null = null): SeriesStructure {
  const tmdbSeasons = async (id: number, language: string) => parseSeasons(await tmdb.show(id, language));
  const tmdbEpisodes = async (id: number, season: number, language: string) => parseEpisodes(await tmdb.seasonEpisodes(id, season, language));

  return {
    /** GetSeasonsAsync (:46-87): Sonarr's seasons with TMDB's names where the numbers agree. */
    async seasons(tmdbId: number, language: string): Promise<Season[]> {
      const fromTmdb = await tmdbSeasons(tmdbId, language);
      const s = settings();
      if (!sonarrUsable(s) || mappings?.get(tmdbId)) return offerable(fromTmdb);
      try {
        const tvdb = parseTvdbId(await tmdb.tvExternalIds(tmdbId));
        if (tvdb === null) return offerable(fromTmdb);
        const series = (await servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tvdb))
          ?? (await servarr.lookupSeries(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tvdb));
        if (!series) return offerable(fromTmdb);
        const seasons = parseSonarrSeasons(series);
        if (seasons.length === 0) return offerable(fromTmdb);
        for (const season of seasons) {
          const named = fromTmdb.find((t) => t.SeasonNumber === season.SeasonNumber);
          if (named) season.Name = named.Name;
        }
        return offerable(seasons);
      } catch (err) {
        log.warn({ err: (err as Error).message, tmdbId }, 'Sonarr could not resolve the seasons; using TMDB\'s');
        return offerable(fromTmdb);
      }
    },

    /** GetEpisodesAsync (:90-141). */
    async episodes(tmdbId: number, season: number, language: string): Promise<Episode[]> {
      const s = settings();
      if (!sonarrUsable(s) || mappings?.get(tmdbId)) return tmdbEpisodes(tmdbId, season, language);
      try {
        const tvdb = parseTvdbId(await tmdb.tvExternalIds(tmdbId));
        if (tvdb === null) return tmdbEpisodes(tmdbId, season, language);
        const added = await servarr.seriesByTvdb(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tvdb);
        const seriesId = idOf(added);
        // A show Sonarr tracks: its episode list IS what gets downloaded.
        if (added && seriesId !== null) return parseSonarrSeasonEpisodes(await servarr.episodes(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), seriesId), season);
        const lookup = await servarr.lookupSeries(str(s, 'SonarrUrl'), str(s, 'SonarrApiKey'), tvdb);
        if (!lookup) return tmdbEpisodes(tmdbId, season, language);
        const sonarrNumbers = numbers(parseSonarrSeasons(lookup));
        const tmdbNumbers = numbers(await tmdbSeasons(tmdbId, language));
        const same = sonarrNumbers.size === tmdbNumbers.size && [...sonarrNumbers].every((n) => tmdbNumbers.has(n));
        if (same) return tmdbEpisodes(tmdbId, season, language);
        log.info({ tmdbId, season }, 'TMDB and Sonarr disagree on the seasons; offering the season as a whole');
        return [];
      } catch (err) {
        log.warn({ err: (err as Error).message, tmdbId }, 'Sonarr could not resolve the episodes; using TMDB\'s');
        return tmdbEpisodes(tmdbId, season, language);
      }
    },
  };
}
