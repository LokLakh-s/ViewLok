// ViewLok's server for « Mauvais média » (gateway/src/requests/bad-media.ts), faked for the smoke tests: whether an item
// can be reported (and its pack's other episodes), a report (then in the member's list), the member's and the
// administrators' lists, an undo. Every call kept.

import type { Request, Route } from '@playwright/test';

export interface BadMediaMock {
  /** GET BadMedia/Check by item id; an item not listed is « not downloaded here ». */
  checks: Record<string, Record<string, unknown>>;
  mine: Record<string, unknown>[];
  admin: Record<string, unknown>[];
  /** A report refused with this status and message (409 already, 503 Radarr away…). */
  refuse?: { status: number; message: string };
  /** "POST /BadMedia movie-dune quality false", "POST /BadMedia/12/Undo"… */
  calls: string[];
}

export function badMediaMock(o: Partial<Omit<BadMediaMock, 'calls'>> = {}): BadMediaMock {
  return { checks: o.checks ?? {}, mine: o.mine ?? [], admin: o.admin ?? [], refuse: o.refuse, calls: [] };
}

export async function badMediaRoute(req: Request, sub: string, url: URL, route: Route, m: BadMediaMock,
  json: (body: unknown, status?: number) => Promise<void>): Promise<boolean> {
  if (!sub.startsWith('/BadMedia')) return false;
  const method = req.method();
  if (sub === '/BadMedia/Check' && method === 'GET') {
    await json(m.checks[url.searchParams.get('ItemId') ?? ''] ?? { Reportable: false, Why: 'not_downloaded' });
    return true;
  }
  if (sub === '/BadMedia' && method === 'POST') {
    const b = req.postDataJSON() as { ItemId: string; Reason: string; Note?: string; WithOthers?: boolean };
    m.calls.push(`POST /BadMedia ${b.ItemId} ${b.Reason} ${String(b.WithOthers === true)}${b.Note ? ` ${b.Note}` : ''}`);
    if (m.refuse) {
      await json(m.refuse.message, m.refuse.status);
      return true;
    }
    const report = { Id: 100 + m.mine.length, Title: 'Média', MediaType: 'movie', TmdbId: 1, Others: [], Reason: b.Reason, ReportedAt: '2026-11-12T10:00:00.000Z',
      ReportedBy: 'Toi', ByMe: true, Owner: false, Status: 'searching', CanUndo: true };
    m.mine.unshift(report);
    await json({ Report: report }, 201);
    return true;
  }
  if (sub === '/BadMedia/Mine' && method === 'GET') {
    await json({ Reports: m.mine });
    return true;
  }
  if (sub === '/BadMedia/Admin' && method === 'GET') {
    await json({ Reports: m.admin });
    return true;
  }
  const undo = /^\/BadMedia\/(\d+)\/Undo$/.exec(sub);
  if (undo && method === 'POST') {
    m.calls.push(`POST /BadMedia/${undo[1]}/Undo`);
    let done: Record<string, unknown> | null = null;
    for (const list of [m.mine, m.admin]) {
      for (const r of list) {
        if (String(r.Id) !== undo[1]) continue;
        Object.assign(r, { Status: 'cancelled', CanUndo: false, CancelledBy: 'Toi', CancelledAt: '2026-11-12T11:00:00.000Z' });
        done = r;
      }
    }
    await (done ? json({ Report: done }) : route.fulfill({ status: 404 }));
    return true;
  }
  await route.fulfill({ status: 404 });
  return true;
}
