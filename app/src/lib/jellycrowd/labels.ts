// The words of a "Mes demandes" row: its title ("Severance (2022) · Saison 2") and its
// live download ("Téléchargement 42 % · 4,2 Go · reste 00:12:00"), as JellyCrowd's own
// list says them (Web/requests.js; Web/catalog.lib.js, downloadBadgeLabel).

import { num, t, type Key } from '@/i18n';
import { formatDate } from './format';
import { formatBytesDecimal } from './quota';
import type { RequestRow } from './requests';
import type { DownloadStatusDto } from './types';
import { requestPart } from '../sagas';

const KNOWN_STATES = new Set(['queued', 'downloading', 'importing', 'completed', 'warning', 'missing', 'unreleased']);

export function rowTitle(row: Pick<RequestRow, 'title' | 'year' | 'season' | 'episode'> & { tmdbId?: number }): string {
  const base = row.year ? `${row.title} (${row.year})` : row.title;
  if (row.season == null) return base;
  // A saga's part (lib/sagas.ts): « Partie 2 », not an episode.
  const part = row.tmdbId != null ? requestPart(row.tmdbId, row.season, row.episode) : null;
  if (part) return `${base} · ${t('catalog.card.part', { n: part })}`;
  if (row.episode == null) return `${base} · ${t('catalog.requests.season', { n: row.season })}`;
  return `${base} · ${t('catalog.requests.episode', { season: row.season, episode: row.episode })}`;
}

/** A download's state and progress; an unreleased one says when it comes out, if known. */
export function downloadLabel(s: DownloadStatusDto, releaseDate?: string | number | null): string {
  const state = String(s.State).toLowerCase();
  let label = KNOWN_STATES.has(state) ? t(`catalog.download.${state}` as Key) : String(s.State);
  if (state === 'downloading' || state === 'importing') {
    label += ` ${num(Math.round(s.Percent ?? 0))} %`;
    if ((s.SizeBytes ?? 0) > 0) label += ` · ${formatBytesDecimal(s.SizeBytes!)}`;
    if (s.TimeLeft) label += ` · ${t('catalog.download.timeLeft', { time: s.TimeLeft })}`;
  } else if (state === 'unreleased' && releaseDate) {
    label += ` · ${formatDate(releaseDate)}`;
  }
  return label;
}

/** Downloading or importing: a progress bar goes with the label. */
export const showsProgress = (s: DownloadStatusDto) => s.State === 'downloading' || s.State === 'importing';
