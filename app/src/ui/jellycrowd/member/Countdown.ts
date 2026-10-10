// A time left as it reads: "3 j 4 h", "5 h 10 min", "12 min" (catalog.lib.js, deletionCountdown).

import { t } from '@/i18n';
import { countdownParts } from '@/lib/jellycrowd/myMedia';

export function countdownText(targetIso: string | null | undefined, nowMs = Date.now()): string | null {
  const target = targetIso ? new Date(targetIso).getTime() : NaN;
  const p = countdownParts(target, nowMs);
  if (!p) return null;
  if (p.days > 0) return t('member.common.days', { d: p.days, h: p.hours });
  if (p.hours > 0) return t('member.common.hours', { h: p.hours, m: p.minutes });
  return t('member.common.minutes', { m: p.minutes });
}
