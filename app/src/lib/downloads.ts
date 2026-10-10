// « Télécharger » a film or an episode (asked 19/10/2026, decided 20/10/2026; gateway/src/downloads/): for a member
// allowed to (Utilisateurs › « Autoriser le téléchargement des médias », useMyPolicy.ts), the file as it is. ViewLok's
// server hands a link without the member's token in it, good for a day; the browser downloads it into
// « Téléchargements » (on Android, the phone's browser). At most a number of files a day and a speed, the
// administrator's (Réglages › Requêtes et quotas), Jellyfin's own « Télécharger » included.

import { gatewayUrl } from './config';
import { jellycrowd } from './jellycrowd';
import { JellyCrowdError } from './jellycrowd/client';

/** POST /Downloads/Ticket: the link's path on ViewLok's server; Left: files left today after this one (absent: no limit). */
export interface DownloadTicket {
  Path: string;
  Left?: number | null;
}

export type DownloadOutcome =
  | { kind: 'ready'; url: string; left: number | null }
  | { kind: 'dailyLimit' }
  | { kind: 'notAllowed' }
  | { kind: 'failed' };

/** The link's full address: ViewLok's server, as the app reaches it (the site's own address, or the native app's). */
export function downloadUrl(path: string, gateway = gatewayUrl(), origin = typeof window !== 'undefined' ? window.location?.origin ?? '' : ''): string {
  const base = /^https?:\/\//.test(gateway) ? gateway : `${origin}${gateway}`;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Asks ViewLok's server for the file's link (ui/openDownload.ts hands it over); or why not, for the member. */
export async function downloadLink(itemId: string): Promise<DownloadOutcome> {
  let ticket: DownloadTicket;
  try {
    ticket = await jellycrowd.post<DownloadTicket>('/Downloads/Ticket', { ItemId: itemId });
  } catch (e) {
    if (e instanceof JellyCrowdError && e.status === 429) return { kind: 'dailyLimit' };
    if (e instanceof JellyCrowdError && e.status === 403) return { kind: 'notAllowed' };
    return { kind: 'failed' };
  }
  return { kind: 'ready', url: downloadUrl(ticket.Path), left: typeof ticket.Left === 'number' ? ticket.Left : null };
}

/** Whether the item is a file to download: a film, an episode or a video that is there (not a missing episode). */
export const downloadable = (item: { Type?: string | null; IsFolder?: boolean | null; LocationType?: string | null; MediaType?: string | null }): boolean =>
  !item.IsFolder && item.MediaType === 'Video' && item.LocationType !== 'Virtual' && (item.Type === 'Movie' || item.Type === 'Episode' || item.Type === 'Video');
