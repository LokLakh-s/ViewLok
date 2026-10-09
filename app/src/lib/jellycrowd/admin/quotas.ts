// Disk quotas, per member: what is on disk, what in-flight requests reserve (an upper
// bound: JellyCrowd sizes each episode for the worst case, QuotaService.ReservationBytes),
// and the quota itself (Api/QuotaController.cs All; Web/catalog.lib.js quotaSegments).
// Shown in Utilisateurs' "Stockage" column since 20/10/2026 (the Quotas page went into it).

import { currentLang } from '@/i18n';
import type { UserQuotaInfoDto } from './types';

export const isUnlimited = (info: Pick<UserQuotaInfoDto, 'Unlimited' | 'QuotaBytes'>) => info.Unlimited || !(info.QuotaBytes > 0);

/** More on disk than the quota allows (what is reserved does not count: it may never come). */
export const isOverQuota = (info: Pick<UserQuotaInfoDto, 'Unlimited' | 'QuotaBytes' | 'UsedBytes'>) => !isUnlimited(info) && info.UsedBytes > info.QuotaBytes;

/**
 * The quota bar: the share used, then the share reserved after it, both clamped to 100 %
 * together (a full bar never spills). Nothing to draw for an unlimited quota.
 */
export function quotaSegments(used: number, reserved: number, quota: number): { used: number; reserved: number } {
  if (!(quota > 0)) return { used: 0, reserved: 0 };
  const usedPct = Math.min(100, Math.max(0, Math.round(((Number(used) || 0) / quota) * 100)));
  let reservedPct = reserved > 0 ? Math.round((reserved / quota) * 100) : 0;
  if (usedPct + reservedPct > 100) reservedPct = 100 - usedPct;
  return { used: usedPct, reserved: Math.max(0, reservedPct) };
}

const UNITS = { fr: ['o', 'Kio', 'Mio', 'Gio', 'Tio'], en: ['B', 'KiB', 'MiB', 'GiB', 'TiB'] } as const;

/** A size in binary units, as JellyCrowd shows them: "12,3 Gio" (fr), "12.3 GiB" (en). */
export function formatBytes(bytes: number): string {
  const lang = currentLang();
  let n = Math.max(0, Number(bytes) || 0);
  let i = 0;
  while (n >= 1024 && i < 4) {
    n /= 1024;
    i++;
  }
  const value = i === 0 ? String(Math.round(n)) : n.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${value} ${UNITS[lang][i]}`;
}
