// The member's storage quota as it reads on screen. Used = the real size on disk of what
// they own; what requests in flight will take is only known to the server (and given to
// administrators alone), so a member sees used / total, and a request is refused up front
// only when nothing can fit any more (Web/catalog.lib.js, quotaFull). An administrator also
// sees that reserved part, as an upper bound.

import { num, t, type Key } from '@/i18n';
import type { QuotaInfo } from './types';

export const isUnlimited = (q: QuotaInfo) => q.Unlimited === true || !(q.QuotaBytes > 0);

/** Full: used reaches the quota (never when unlimited). Requests are then offered disabled, with the reason. */
export function quotaFull(q: QuotaInfo | null | undefined): boolean {
  if (!q || isUnlimited(q)) return false;
  return (q.UsedBytes || 0) >= q.QuotaBytes;
}

/** Used share of the quota, 0–100, whole (0 when unlimited). */
export function quotaPercent(q: QuotaInfo): number {
  if (isUnlimited(q)) return 0;
  const p = ((q.UsedBytes || 0) / q.QuotaBytes) * 100;
  return Math.round(Math.min(100, Math.max(0, p)));
}

const BINARY = ['B', 'KiB', 'MiB', 'GiB', 'TiB'] as const;
const DECIMAL = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

function bytes(n: number, step: number, units: readonly string[], key: 'binary' | 'decimal'): string {
  let v = Math.max(0, Number(n) || 0);
  let i = 0;
  while (v >= step && i < units.length - 1) {
    v /= step;
    i++;
  }
  const value = i === 0 ? num(Math.round(v)) : num(v, { maximumFractionDigits: 1 });
  return t(`catalog.units.${key}.${units[i]!}` as Key, { value });
}

/** A size in binary units ("12,5 Gio", "500 Gio"), as JellyCrowd counts quotas. */
export const formatBytes = (n: number) => bytes(n, 1024, BINARY, 'binary');

/** A size in decimal units ("4,2 Go"), as Radarr / Sonarr report downloads. */
export const formatBytesDecimal = (n: number) => bytes(n, 1000, DECIMAL, 'decimal');

// ---- what requests in flight reserve (administrators only)

/**
 * The reserved footprint (Quota/Me, ReservedBytes): what requests in flight are sized at,
 * for the worst case. The server gives it to administrators alone (members get 0:
 * Api/QuotaController.cs, Me), and JellyCrowd draws it after the used part of the bar
 * (Web/header.js refreshQuota, Web/requests.js renderQuota). It is an upper bound: never
 * said as space taken. Null when nothing is reserved.
 */
export interface ReservedPart {
  bytes: number;
  /** Its share of the bar, drawn after the used part (`usedFill`), the two within 100; 0 when unlimited. */
  fill: number;
}

export function reservedPart(q: QuotaInfo | null | undefined, usedFill: number): ReservedPart | null {
  const bytes = Math.max(0, Number(q?.ReservedBytes) || 0);
  if (!q || bytes <= 0) return null;
  if (isUnlimited(q)) return { bytes, fill: 0 };
  const room = Math.max(0, 100 - Math.max(0, usedFill));
  // A sliver as soon as anything is reserved, as the used part has (Web/catalog.lib.js quotaSegments clamps the same way).
  const share = Math.max(1.5, (bytes / q.QuotaBytes) * 100);
  return { bytes, fill: Math.min(room, share) };
}

export interface QuotaView {
  unlimited: boolean;
  /** "12,5 Gio sur 500 Gio", or "12,5 Gio utilisés (illimité)". */
  label: string;
  percent: number;
  full: boolean;
}

export function quotaView(q: QuotaInfo): QuotaView {
  const unlimited = isUnlimited(q);
  const used = formatBytes(q.UsedBytes || 0);
  return {
    unlimited,
    label: unlimited ? t('catalog.quota.usedUnlimited', { used }) : t('catalog.quota.usedOf', { used, total: formatBytes(q.QuotaBytes) }),
    percent: quotaPercent(q),
    full: quotaFull(q),
  };
}
