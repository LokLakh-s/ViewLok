// The site's torrents, for the "Téléchargements" tab of Demandes (ui/admin/sections/Torrents.tsx, 29/10/2026): where each
// stands in a word, the order they show in, what may be done to each.

import type { TorrentDto } from './types';

export type TorrentStateKey = 'queued' | 'remote' | 'stalled' | 'local' | 'done' | 'error' | 'stopped';
export type TorrentTone = 'accent' | 'gold' | 'danger' | 'neutral' | 'solid';

/** Where a torrent stands, and the badge's tone (never alone: the word says it). */
export function torrentState(t: TorrentDto): { key: TorrentStateKey; tone: TorrentTone } {
  if (t.Phase === 'error') return { key: 'error', tone: 'danger' };
  if (t.Phase === 'done') return { key: 'done', tone: 'solid' };
  if (t.Stopped) return { key: 'stopped', tone: 'neutral' };
  if (t.Stalled) return { key: 'stalled', tone: 'danger' };
  if (t.Phase === 'remote' || t.Phase === 'local') return { key: t.Phase, tone: 'accent' };
  return { key: 'queued', tone: 'gold' };
}

const RANK: Record<TorrentStateKey, number> = { local: 0, remote: 1, queued: 2, stalled: 3, error: 4, stopped: 5, done: 6 };

/** Under way first, then waiting, stuck, failed, paused, done; the newest first in each. */
export const torrentOrder = (a: TorrentDto, b: TorrentDto) =>
  RANK[torrentState(a).key] - RANK[torrentState(b).key] || b.AddedAt.localeCompare(a.AddedAt);

/** Its title: the series or film its *arr names (its episodes beside), else the request's, else the torrent's own name. */
export function torrentTitle(t: TorrentDto): string {
  const title = t.Title ?? t.Request?.Title ?? null;
  if (!title) return t.Name;
  return t.Episodes ? `${title} · ${t.Episodes}` : title;
}

export type TorrentAction = 'stop' | 'start' | 'retry' | 'delete';

/** What its menu offers: pause, resume or retry (a failed one, from the start), and delete. */
export function torrentActions(t: TorrentDto): TorrentAction[] {
  const first: TorrentAction[] = t.Phase === 'error' ? ['retry'] : t.Phase === 'done' ? [] : t.Stopped ? ['start'] : ['stop'];
  return [...first, 'delete'];
}

export const arrName = (arr: TorrentDto['Arr']) => (arr === 'radarr' ? 'Radarr' : 'Sonarr');
