// The administrator's tips (asked 15/12/2026): a band in the administration that offers a feature worth turning on
// while it is not. One at a time, each shown until it is dealt with, then never again for that administrator: those
// seen are kept on their account, in a record of their own of Jellyfin's display preferences (lib/jellyfin/
// displayPreferences.ts). The setting AdminTipsEnabled turns them all off. Pure, tested; the band: ui/admin/AdminTip.tsx.

import { brand } from '@/brand';
import { displayPreferencesBody, type DisplayPreferencesDto } from '../../jellyfin/displayPreferences';
import type { ConfigSnapshot } from './settings/config';
import type { StorageSpaceDto } from './types';

export const TIPS_PREFS_ID = 'lokview-tips';
export const TIPS_PREFS_CLIENT = brand.name;
const SEEN_KEY = 'seen';

export type TipId = 'downloads' | 'notifications' | 'storageGuard' | 'keepTimes' | 'unowned';

interface Tip {
  readonly id: TipId;
  /** Where it is turned on. */
  readonly href: string;
  due(settings: ConfigSnapshot, readSpace: () => Promise<StorageSpaceDto | null>): boolean | Promise<boolean>;
}

/** A text typed, or a secret the server has. */
function isSet(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== '';
  return typeof value === 'object' && value !== null && (value as { set?: unknown }).set === true;
}

const CHANNELS = ['DiscordWebhookUrl', 'SmtpHost', 'TelegramBotToken', 'NtfyTopic', 'GotifyServer', 'PushoverToken', 'SlackWebhookUrl', 'NotifyWebhookUrl'] as const;

const keepsForEver = (s: ConfigSnapshot) => s.MediaExpiryDays === 0 && s.SeriesExpiryDays === 0;

/** In the order they are offered. */
export const TIPS: readonly Tip[] = [
  { id: 'downloads', href: '/admin/settings/download', due: (s) => s.DownloadBackend === 'none' },
  { id: 'notifications', href: '/admin/settings/notifications', due: (s) => !CHANNELS.some((key) => isSet(s[key])) },
  // The guard is on, and blind: the server was not given a folder on the media's disk.
  { id: 'storageGuard', href: '/admin/users/storage', due: async (s, readSpace) => s.StorageGuardEnabled === true && (await readSpace())?.Readable === false },
  { id: 'keepTimes', href: '/admin/users/storage', due: keepsForEver },
  // Media that stop being anyone's stay on the disk: only worth saying once they do.
  { id: 'unowned', href: '/admin/settings/requests', due: (s) => !keepsForEver(s) && Array.isArray(s.UnownedCleanupLibraryIds) && s.UnownedCleanupLibraryIds.length === 0 },
];

/** The tip to show now; null: none is due, or they are off. */
export async function nextTip(settings: ConfigSnapshot, seen: readonly string[], readSpace: () => Promise<StorageSpaceDto | null>): Promise<Tip | null> {
  if (settings.AdminTipsEnabled !== true) return null;
  for (const tip of TIPS) if (!seen.includes(tip.id) && await tip.due(settings, readSpace)) return tip;
  return null;
}

/** The tips this account has dealt with. */
export function seenTips(prefs: { CustomPrefs?: Record<string, string | null> } | null | undefined): string[] {
  try {
    const list = JSON.parse(prefs?.CustomPrefs?.[SEEN_KEY] ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The whole record with one more. */
export const seenTipsBody = (seen: readonly string[], id: TipId): DisplayPreferencesDto =>
  displayPreferencesBody(TIPS_PREFS_CLIENT, { [SEEN_KEY]: JSON.stringify([...new Set([...seen, id])]) });
