// An administrator's entries in a title's "…" (a card's and a page's), and their dialogs: jellyfin-web 12.1's
// itemContextMenu.js order - Éditer les métadonnées, Modifier les images, Modifier les sous-titres, Identifier,
// Actualiser les métadonnées - for an administrator only (itemHelper.js canEdit, canEditImages, canEditSubtitles,
// canIdentify, canRefreshMetadata); then, with ViewLok's server, "Supprimer partout" (decided 02/10/2026: the files,
// Radarr/Sonarr and the requests), where jellyfin-web has "Supprimer le média".

import type { BaseItem } from '@/lib/jellyfin/types';
import { canIdentify } from '@/lib/jellyfin/itemAdmin';
import { t } from '@/i18n';
import type { IconName } from '../../kit';
import { DeleteEverywhere } from './DeleteEverywhere';
import { IdentifyDialog } from './IdentifyDialog';
import { ImageEditor } from './ImageEditor';
import { MetadataEditor } from './MetadataEditor';
import { RefreshDialog } from './RefreshDialog';
import { SubtitleEditor } from './SubtitleEditor';

export type AdminDialog = 'metadata' | 'images' | 'subtitles' | 'identify' | 'refresh' | 'delete';

export const ADMIN_DIALOGS: readonly AdminDialog[] = ['metadata', 'images', 'subtitles', 'identify', 'refresh', 'delete'];

/** What « Supprimer partout » applies to: a film, a series, a season, an episode, a video. */
const DELETABLE = ['Movie', 'Series', 'Season', 'Episode', 'Video', 'MusicVideo'];
/** Whether « Supprimer partout » applies to this kind of item (a title, a season, an episode). */
export const deletableEverywhere = (item: BaseItem) => DELETABLE.includes(String(item.Type));

export interface AdminEntry {
  key: AdminDialog;
  icon: IconName;
  label: string;
}

/** The entries an administrator gets for this item (none for anyone else). */
export function adminEntries(item: BaseItem, admin: boolean): AdminEntry[] {
  if (!admin) return [];
  const out: AdminEntry[] = [];
  out.push({ key: 'metadata', icon: 'create-outline', label: t('media.admin.editMetadata') });
  out.push({ key: 'images', icon: 'images-outline', label: t('media.admin.editImages') });
  // A video with a file (canEditSubtitles: not a virtual item).
  if (!item.IsFolder && item.MediaType === 'Video' && (item as { LocationType?: string }).LocationType !== 'Virtual') {
    out.push({ key: 'subtitles', icon: 'chatbox-ellipses-outline', label: t('media.admin.editSubtitles') });
  }
  if (canIdentify(item, admin)) out.push({ key: 'identify', icon: 'search-circle-outline', label: t('media.admin.identify') });
  out.push({ key: 'refresh', icon: 'refresh-circle-outline', label: t('media.admin.refresh') });
  if (deletableEverywhere(item)) out.push({ key: 'delete', icon: 'trash-outline', label: t('media.admin.deleteEverywhere') });
  return out;
}

/** The dialog of the entry chosen; `onDone` says what happened (a notice), then it closes. */
export function AdminDialogs({ item, title, dialog, onClose, onDone, onDeleted }: {
  item: BaseItem; title: string; dialog: AdminDialog | null; onClose(): void; onDone(text: string): void;
  /** The item is gone (« Supprimer partout »): after onDone. */
  onDeleted?(): void;
}) {
  if (dialog === 'delete') return <DeleteEverywhere itemId={item.Id} title={title} onClose={onClose} onDone={(text) => { onClose(); onDone(text); onDeleted?.(); }} />;
  if (dialog === 'refresh') return <RefreshDialog itemId={item.Id} title={title} onClose={onClose} onDone={(text) => { onClose(); onDone(text); }} />;
  if (dialog === 'metadata') return <MetadataEditor itemId={item.Id} title={title} onClose={onClose} onDone={(text) => { onClose(); onDone(text); }} />;
  if (dialog === 'images') return <ImageEditor itemId={item.Id} title={title} onClose={onClose} />;
  if (dialog === 'subtitles') return <SubtitleEditor itemId={item.Id} title={title} onClose={onClose} />;
  if (dialog === 'identify') return <IdentifyDialog itemId={item.Id} title={title} onClose={onClose} onDone={(text) => { onClose(); onDone(text); }} />;
  return null;
}
