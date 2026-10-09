// « Supprimer partout » (ViewLok's server, decided 02/10/2026): what its confirmation says, from the plan the
// server gives (GET Maintenance/Items/{id}/Removal) - what goes from the server, from Radarr or Sonarr, whose
// requests go, who keeps the rest of the series - and what a refusal means.

import { t } from '@/i18n';
import { JellyfinError } from '../../jellyfin/client';
import type { RemovalPlanDto, RemovalRequestDto } from './types';

const two = (n: number) => String(n).padStart(2, '0');
export const episodeCode = (season: number, episode: number) => `S${two(season)}E${two(episode)}`;

/** A member and the part of the title their request covers when it is not the whole: "alice (saison 2)". */
export function requestLabel(r: RemovalRequestDto): string {
  if (r.Season != null && r.Episode != null) return `${r.UserName} (${episodeCode(r.Season, r.Episode)})`;
  if (r.Season != null) return `${r.UserName} (${t('media.delete.seasonN', { n: r.Season })})`;
  return r.UserName;
}

/** The confirmation's lines, in order: what goes, from where, whose requests, who keeps the rest. */
export function removalLines(plan: RemovalPlanDto): string[] {
  const lines: string[] = [];
  if (plan.Kind === 'season' && plan.Season != null) lines.push(t('media.delete.season', { n: plan.Season }));
  else if (plan.Kind === 'episode' && plan.Season != null && plan.Episode != null) lines.push(t('media.delete.episode', { code: episodeCode(plan.Season, plan.Episode) }));
  else lines.push(t(`media.delete.${plan.Kind === 'season' || plan.Kind === 'episode' ? 'other' : plan.Kind}`));
  if (plan.Backend) lines.push(t(`media.delete.${plan.Backend}`));
  const names = (list: RemovalRequestDto[]) => list.map(requestLabel).join(', ');
  lines.push(plan.Removed.length ? t('media.delete.requests', { count: plan.Removed.length, names: names(plan.Removed) }) : t('media.delete.noRequests'));
  if (plan.Kept.length) lines.push(t('media.delete.kept', { count: plan.Kept.length, names: names(plan.Kept) }));
  return lines;
}

/**
 * What a failed deletion says: 502, Radarr, Sonarr or Jellyfin did not do their part (trying again finishes it:
 * each step is idempotent); 409, someone wants it again; 503, ViewLok does not act yet.
 */
export function removalFailure(err: unknown): string {
  const status = err instanceof JellyfinError ? err.status : null;
  if (status === 409) return t('media.delete.wanted');
  if (status === 503) return t('media.delete.inactive');
  if (status === 502) return t('media.delete.failedService');
  return t('media.delete.failed');
}
