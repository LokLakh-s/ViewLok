// « Doublons » in the administrators' « Médias » (19/10/2026, ViewLok's server only): a movie or an episode in more than
// one file, each file with its size, its arrival and who placed it - Sonarr or Radarr, or a copy beside theirs. An
// episode's copy can be deleted from there; a movie's cannot (Jellyfin would delete its whole folder): its path is
// shown, to delete by hand.

import { t } from '@/i18n';
import { formatDayTime } from './dates';
import { searchKey } from './media';
import { formatBytes } from './quotas';
import type { DuplicateDto, DuplicateFileDto } from './types';

/** "The Leftovers · S1E10 · Le retour du fils prodige", or the movie's name. */
export function duplicateTitle(d: DuplicateDto): string {
  if (d.Type !== 'Episode') return d.Name;
  const number = d.SeasonNumber != null && d.EpisodeNumber != null ? `S${d.SeasonNumber}E${d.EpisodeNumber}` : '';
  return [d.SeriesName, number, d.Name].filter(Boolean).join(' · ');
}

/** The file's name, without its folders. */
export const fileName = (path: string) => path.split(/[/\\]/).pop() || path;

/** Who placed the file: Sonarr or Radarr, a copy beside theirs, or '' when they could not be asked. */
export function fileOrigin(file: DuplicateFileDto, backend: DuplicateDto['Backend']): string {
  if (file.KnownByBackend === undefined) return '';
  return file.KnownByBackend ? backend : t('admin.media.duplicates.copy');
}

/** "4,1 Go · arrivé le 19/10/2026 00:48 · Sonarr". */
export function fileFacts(file: DuplicateFileDto, backend: DuplicateDto['Backend']): string {
  const arrived = formatDayTime(file.DateCreated);
  return [file.Size != null ? formatBytes(file.Size) : '', arrived ? t('admin.media.duplicates.arrived', { date: arrived }) : '', fileOrigin(file, backend)]
    .filter(Boolean).join(' · ');
}

/** Whether Sonarr or Radarr could not say which file it knows. */
export const backendUnknown = (d: DuplicateDto) => d.Files.some((f) => f.KnownByBackend === undefined);

/** The duplicates whose title (or show) matches the search. */
export function filterDuplicates(list: readonly DuplicateDto[], query: string): DuplicateDto[] {
  const q = searchKey(query);
  return q ? list.filter((d) => searchKey(duplicateTitle(d)).includes(q)) : [...list];
}
