// Polls (JC/Api/PollsController.cs, JC/Services/PollPolicy.cs, JsonPollStore.cs).
//   - Audience: the targeted groups, or everyone; never a child account (RequestPolicy.IsInAudience).
//   - A member sees an open poll of theirs, or a closed one for 7 days when its results are shown;
//     an administrator sees every poll (PollPolicy.ShouldSee, :73-93).
//   - Results: an administrator, or ShowResults and the member voted or the poll is closed (:105-114).
//   - A new vote replaces the member's previous one; a poll with votes can no longer be edited.
//   - At creation, the bell of everyone in the audience but its author (:376-398).
//   - 100 polls at most, the closed ones going first (JsonPollStore.cs:73-83).

import { randomUUID } from 'node:crypto';
import { body, boolField, dateField, field, guidListField, message, noContent, notFound, ok, roundAway, routeGuid, stringField, stringListField } from '../api/http.js';
import type { Router } from '../api/router.js';
import type { Db } from '../db.js';
import type { ActivityLog } from '../members/activity.js';
import type { UserDirectory } from '../members/directory.js';
import type { MemberPolicy } from '../members/policy.js';
import type { NotificationService } from '../notify/service.js';

const MAX_QUESTION = 300;
const MAX_OPTION = 120;
const MAX_OPTIONS = 10;
const MIN_OPTIONS = 2;
const MAX_POLLS = 100;
const CLOSED_RESULTS_GRACE_MS = 7 * 86_400_000;

export interface Poll {
  id: string;
  question: string;
  options: { id: string; text: string }[];
  multiChoice: boolean;
  showResults: boolean;
  createdAt: string;
  closesAt: string | null;
  closed: boolean;
  closedAt: string | null;
  groupIds: string[];
  votes: { userId: string; userName: string; optionIds: string[]; votedAt: string }[];
}

export const ERROR_CLOSED = 'closed';

/** PollPolicy.IsOpen (:40-44). */
export const isOpen = (p: Poll, now: Date) => !p.closed && (p.closesAt === null || Date.parse(p.closesAt) > now.getTime());

/** PollPolicy.Tally (:134-156): a ballot counts each option once. */
export function tally(p: Poll): Map<string, number> {
  const counts = new Map(p.options.map((o) => [o.id, 0]));
  for (const v of p.votes) for (const id of new Set(v.optionIds)) if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
  return counts;
}

/** PollPolicy.Percent (:165-166): rounded away from zero. */
export const percent = (votes: number, voters: number) => (voters <= 0 ? 0 : roundAway((votes * 100.0) / voters));

/** PollPolicy.ValidateVote (:176-197). */
export function validateVote(p: Poll, optionIds: string[], now: Date): string | null {
  if (!isOpen(p, now)) return ERROR_CLOSED;
  const picked = [...new Set(optionIds)];
  if (picked.length === 0) return 'empty';
  if (!p.multiChoice && picked.length > 1) return 'single_choice';
  return picked.some((id) => !p.options.some((o) => o.id === id)) ? 'unknown_option' : null;
}

const closedAt = (p: Poll) => p.closedAt ?? p.closesAt ?? p.createdAt; // :205-206

export class PollStore {
  constructor(private readonly db: Db, private readonly now: () => Date = () => new Date()) {}

  private load(row: Record<string, unknown>): Poll {
    const id = row.id as string;
    return {
      id, question: row.question as string, multiChoice: row.multi_choice !== 0, showResults: row.show_results !== 0,
      createdAt: row.created_at as string, closesAt: row.closes_at as string | null, closed: row.closed !== 0, closedAt: row.closed_at as string | null,
      groupIds: JSON.parse(row.group_ids as string) as string[],
      options: (this.db.prepare('SELECT id, text FROM poll_options WHERE poll_id = ? ORDER BY position, rowid').all(id) as { id: string; text: string }[]),
      votes: (this.db.prepare('SELECT user_id, user_name, option_ids, voted_at FROM poll_votes WHERE poll_id = ? ORDER BY rowid').all(id) as { user_id: string; user_name: string; option_ids: string; voted_at: string }[])
        .map((v) => ({ userId: v.user_id, userName: v.user_name, optionIds: JSON.parse(v.option_ids) as string[], votedAt: v.voted_at })),
    };
  }

  /** GetAllAsync (:32-44): newest first. */
  all(): Poll[] {
    return (this.db.prepare('SELECT * FROM polls ORDER BY created_at DESC, rowid ASC').all() as Record<string, unknown>[]).map((r) => this.load(r));
  }

  byId(id: string): Poll | null {
    const r = this.db.prepare('SELECT * FROM polls WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.load(r) : null;
  }

  private writeOptions(pollId: string, options: { id: string; text: string }[]): void {
    this.db.prepare('DELETE FROM poll_options WHERE poll_id = ?').run(pollId);
    const insert = this.db.prepare('INSERT INTO poll_options (id, poll_id, position, text) VALUES (?, ?, ?, ?)');
    options.forEach((o, i) => insert.run(o.id, pollId, i, o.text));
  }

  /** AddAsync (:62-92). */
  add(p: Omit<Poll, 'id' | 'createdAt' | 'closed' | 'closedAt' | 'votes'>): Poll {
    return this.db.transaction(() => {
      const id = randomUUID().replace(/-/g, '');
      this.db.prepare('INSERT INTO polls (id, question, multi_choice, show_results, created_at, closes_at, closed, closed_at, group_ids) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)').run(
        id, p.question, p.multiChoice ? 1 : 0, p.showResults ? 1 : 0, this.now().toISOString(), p.closesAt, JSON.stringify(p.groupIds));
      this.writeOptions(id, p.options);
      this.db.prepare(`DELETE FROM polls WHERE id NOT IN (SELECT id FROM polls ORDER BY closed ASC, created_at DESC, rowid ASC LIMIT ${MAX_POLLS})`).run();
      return this.byId(id)!;
    })();
  }

  /** UpdateAsync (:95-122): only while nobody voted. */
  update(id: string, p: Omit<Poll, 'id' | 'createdAt' | 'closed' | 'closedAt' | 'votes'>): Poll | null {
    return this.db.transaction(() => {
      const existing = this.byId(id);
      if (!existing || existing.votes.length > 0) return existing;
      this.db.prepare('UPDATE polls SET question = ?, multi_choice = ?, show_results = ?, closes_at = ?, group_ids = ? WHERE id = ?').run(
        p.question, p.multiChoice ? 1 : 0, p.showResults ? 1 : 0, p.closesAt, JSON.stringify(p.groupIds), id);
      this.writeOptions(id, p.options);
      return this.byId(id);
    })();
  }

  /** SetClosedAsync (:125-152): re-opening drops a deadline already past. */
  setClosed(id: string, closed: boolean): Poll | null {
    const existing = this.byId(id);
    if (!existing) return null;
    const now = this.now();
    const closesAt = !closed && existing.closesAt !== null && Date.parse(existing.closesAt) <= now.getTime() ? null : existing.closesAt;
    this.db.prepare('UPDATE polls SET closed = ?, closed_at = ?, closes_at = ? WHERE id = ?').run(closed ? 1 : 0, closed ? now.toISOString() : null, closesAt, id);
    return this.byId(id);
  }

  /** VoteAsync (:155-185): the member's ballot replaced. */
  vote(id: string, vote: { userId: string; userName: string; optionIds: string[] }): Poll | null {
    return this.db.transaction(() => {
      if (!this.byId(id)) return null;
      this.db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').run(id, vote.userId);
      this.db.prepare('INSERT INTO poll_votes (poll_id, user_id, user_name, option_ids, voted_at) VALUES (?, ?, ?, ?, ?)').run(
        id, vote.userId, vote.userName, JSON.stringify(vote.optionIds), this.now().toISOString());
      return this.byId(id);
    })();
  }

  delete(id: string): boolean {
    return this.db.prepare('DELETE FROM polls WHERE id = ?').run(id).changes > 0;
  }
}

/** BuildPoll (:318-373): the payload checked; a reason when it cannot be a poll. */
export function buildPoll(b: Record<string, unknown> | null, now: Date): { poll: Omit<Poll, 'id' | 'createdAt' | 'closed' | 'closedAt' | 'votes'> } | { error: string } {
  const question = (stringField(b, 'Question') ?? '').trim().slice(0, MAX_QUESTION);
  if (!question) return { error: 'A question is required.' };
  const labels = (stringListField(b, 'Options') ?? []).map((o) => (o ?? '').trim()).filter((o) => o.length > 0).map((o) => o.slice(0, MAX_OPTION));
  if (labels.length < MIN_OPTIONS) return { error: `A poll needs at least ${MIN_OPTIONS} options.` };
  if (labels.length > MAX_OPTIONS) return { error: `A poll takes at most ${MAX_OPTIONS} options.` };
  const closesAt = dateField(b, 'ClosesAt') ?? null;
  const groupIds: string[] = [];
  for (const g of guidListField(b, 'GroupIds') ?? []) if (g !== '00000000000000000000000000000000' && !groupIds.includes(g)) groupIds.push(g);
  return {
    poll: {
      question,
      multiChoice: boolField(b, 'MultiChoice') ?? false,
      showResults: field(b, 'ShowResults') === undefined ? true : (boolField(b, 'ShowResults') ?? true),
      // A deadline already past would publish a poll nobody can answer: no deadline (:355-356).
      closesAt: closesAt !== null && Date.parse(closesAt) > now.getTime() ? closesAt : null,
      options: labels.map((text) => ({ id: randomUUID().replace(/-/g, ''), text })),
      groupIds,
    },
  };
}

export function pollRoutes(r: Router, deps: { store: PollStore; policy: MemberPolicy; directory: UserDirectory; notifications: NotificationService; activity: ActivityLog; now: () => Date }) {
  const member = { access: 'member' as const, filters: true };
  const admin = { access: 'admin' as const, filters: true };
  const { store, policy } = deps;

  const shouldSee = (p: Poll, userId: string, isAdmin: boolean, now: Date) => {
    if (isAdmin) return true;
    if (!policy.isInAudience(p.groupIds, userId)) return false;
    if (isOpen(p, now)) return true;
    return p.showResults && Date.parse(closedAt(p)) + CLOSED_RESULTS_GRACE_MS > now.getTime();
  };
  const resultsVisible = (p: Poll, userId: string, isAdmin: boolean, now: Date) =>
    isAdmin || (p.showResults && (p.votes.some((v) => v.userId === userId) || !isOpen(p, now)));

  // ToView (:415-455).
  const toView = (p: Poll, userId: string, isAdmin: boolean, now: Date) => {
    const show = resultsVisible(p, userId, isAdmin, now);
    const counts = tally(p);
    const mine = p.votes.find((v) => v.userId === userId);
    return {
      Id: p.id, Question: p.question,
      Options: p.options.map((o) => {
        const votes = show ? counts.get(o.id)! : 0;
        return { Id: o.id, Text: o.text, Votes: votes, Percent: show ? percent(votes, p.votes.length) : 0, Voters: [] };
      }),
      MultiChoice: p.multiChoice, ClosesAt: p.closesAt, Open: isOpen(p, now),
      CanVote: isOpen(p, now) && policy.isInAudience(p.groupIds, userId),
      Voted: mine !== undefined, MyOptionIds: mine ? mine.optionIds : [], ResultsVisible: show, TotalVotes: show ? p.votes.length : 0,
    };
  };

  // Audience (:400-413): every account in the audience, in Jellyfin's order.
  const audience = async (p: Poll) => (await deps.directory.users()).filter((u) => policy.isInAudience(p.groupIds, u.id));

  // StringComparer.OrdinalIgnoreCase: code units compared once upper-cased.
  const byName = (a: string, b: string) => {
    const x = a.toUpperCase();
    const y = b.toUpperCase();
    return x < y ? -1 : x > y ? 1 : 0;
  };

  // ToAdmin (:457-506): voters and who has not voted yet, by name.
  const toAdmin = async (p: Poll, now: Date) => {
    const counts = tally(p);
    const notVoted = (await audience(p)).map((u, i) => ({ u, i })).sort((a, b) => byName(a.u.name, b.u.name) || a.i - b.i)
      .filter((x) => p.votes.every((v) => v.userId !== x.u.id)).map((x) => x.u.name);
    return {
      Id: p.id, Question: p.question,
      Options: p.options.map((o) => ({
        Id: o.id, Text: o.text, Votes: counts.get(o.id)!, Percent: percent(counts.get(o.id)!, p.votes.length),
        Voters: p.votes.map((v, i) => ({ v, i })).filter((x) => x.v.optionIds.includes(o.id)).sort((a, b) => byName(a.v.userName, b.v.userName) || a.i - b.i).map((x) => x.v.userName),
      })),
      MultiChoice: p.multiChoice, ShowResults: p.showResults, CreatedAt: p.createdAt, ClosesAt: p.closesAt, Open: isOpen(p, now), Closed: p.closed,
      GroupIds: p.groupIds, TotalVotes: p.votes.length, NotVoted: notVoted, Editable: p.votes.length === 0,
    };
  };

  /** GET Polls/Mine (:79-95). */
  r.get('/Polls/Mine', member, (_req, reply, caller) => {
    const now = deps.now();
    return ok(reply, store.all().filter((p) => shouldSee(p, caller.id, caller.isAdmin, now)).map((p) => toView(p, caller.id, caller.isAdmin, now)));
  });

  /** POST Polls/{id}/Vote (:109-159): 403 outside the audience, administrators too; 409 when closed. */
  r.post('/Polls/:id/Vote', member, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    const poll = id === null ? null : store.byId(id);
    if (!poll) return notFound(reply);
    const now = deps.now();
    if (!policy.isInAudience(poll.groupIds, caller.id)) return message(reply, 403, 'This poll is not addressed to you.');
    const picked = guidListField(body(req), 'OptionIds') ?? [];
    const error = validateVote(poll, picked, now);
    if (error === ERROR_CLOSED) return message(reply, 409, 'This poll is closed.');
    if (error !== null) return message(reply, 400, error);
    const updated = store.vote(poll.id, { userId: caller.id, userName: caller.name, optionIds: [...new Set(picked)] });
    return updated ? ok(reply, toView(updated, caller.id, caller.isAdmin, now)) : notFound(reply);
  });

  /** GET Polls/All (:168-176), administrators. */
  r.get('/Polls/All', admin, async (_req, reply) => {
    const now = deps.now();
    const out = [];
    for (const p of store.all()) out.push(await toAdmin(p, now));
    return ok(reply, out);
  });

  /** POST Polls (:187-205): published, its audience told in the bell. */
  r.post('/Polls', admin, async (req, reply, caller) => {
    const built = buildPoll(body(req), deps.now());
    if ('error' in built) return message(reply, 400, built.error);
    const created = store.add(built.poll);
    for (const u of await audience(created)) {
      if (u.id === caller.id) continue;
      deps.notifications.bell(u.id, 'Poll', (t) => ({ title: created.question, message: t('poll_notification_body') }), created.id);
    }
    deps.activity.log('info', 'admin', `${caller.name} published the poll "${created.question}"`, caller.name);
    return ok(reply, await toAdmin(created, deps.now()));
  });

  /** POST Polls/{id} (:218-245): 409 once someone voted. */
  r.post('/Polls/:id', admin, async (req, reply) => {
    const id = routeGuid((req.params as { id: string }).id);
    const existing = id === null ? null : store.byId(id);
    if (!existing) return notFound(reply);
    if (existing.votes.length > 0) return message(reply, 409, 'This poll already has votes and can no longer be edited.');
    const built = buildPoll(body(req), deps.now());
    if ('error' in built) return message(reply, 400, built.error);
    const updated = store.update(existing.id, built.poll);
    return updated ? ok(reply, await toAdmin(updated, deps.now())) : notFound(reply);
  });

  for (const [action, closed] of [['Close', true], ['Reopen', false]] as const) {
    /** POST Polls/{id}/Close and /Reopen (:255-315). */
    r.post(`/Polls/:id/${action}`, admin, async (req, reply, caller) => {
      const id = routeGuid((req.params as { id: string }).id);
      const updated = id === null ? null : store.setClosed(id, closed);
      if (!updated) return notFound(reply);
      deps.activity.log('info', 'admin', `${caller.name}${closed ? ' closed the poll "' : ' re-opened the poll "'}${updated.question}"`, caller.name);
      return ok(reply, await toAdmin(updated, deps.now()));
    });
  }

  /** POST Polls/{id}/Delete (:286-301). */
  r.post('/Polls/:id/Delete', admin, (req, reply, caller) => {
    const id = routeGuid((req.params as { id: string }).id);
    const poll = id === null ? null : store.byId(id);
    if (!poll || !store.delete(poll.id)) return notFound(reply);
    deps.activity.log('info', 'admin', `${caller.name} deleted the poll "${poll.question}"`, caller.name);
    return noContent(reply);
  });
}
