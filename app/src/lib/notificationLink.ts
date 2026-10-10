// A notification tapped on the phone (the administrator's idea #28, 24/11/2026: « Un clic sur la notif doit m'amener sur
// le media dans ViewLok »). the app manager posts it as ViewLok, with the link the gateway gives it (its relay,
// APP_LINK: org.loklakh.viewlok://notification/<id>); app/(app)/notification/[id].tsx marks the bell's entry read and goes
// where a tap in the bell goes (notificationTarget): a page, or a poll, which the bell's state opens; an entry without a
// way, or gone, opens the bell. Asked here, done by MemberBarProvider (ui/jellycrowd/member/MemberBar.tsx), mounted
// once the app's frame is: a request made before it is kept for it.
//
// Tested in test/notification-link.test.ts.

import type { RequestRecord } from './jellycrowd/types';
import { notificationTarget, type NotificationTarget, type UserNotification } from './jellycrowd/notifications';

/** What the bell's state opens: a poll, or the bell itself. */
export type BellRequest = { pollId: string } | { bell: true };

let pending: BellRequest | null = null;
const listeners = new Set<(r: BellRequest) => void>();

/** Asks the bell's state to open a poll or the bell; kept until someone listens. */
export function requestBell(r: BellRequest): void {
  if (listeners.size) listeners.forEach((fn) => fn(r));
  else pending = r;
}

/** Listens to those requests; one made before is given at once. */
export function onBellRequest(fn: (r: BellRequest) => void): () => void {
  listeners.add(fn);
  if (pending) {
    const r = pending;
    pending = null;
    fn(r);
  }
  return () => { listeners.delete(fn); };
}

/** Where a tapped notification leads: a page; else what the bell opens (its poll, or itself: no way, or gone). */
export function tappedWay(n: UserNotification | undefined, requests: readonly RequestRecord[]): { page: NotificationTarget & { kind: 'page' } } | { bell: BellRequest } {
  const target: NotificationTarget | null = n ? notificationTarget(n, requests) : null;
  if (target?.kind === 'page') return { page: target };
  return { bell: target?.kind === 'poll' ? { pollId: target.pollId } : { bell: true } };
}
