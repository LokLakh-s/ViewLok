// Polls: the editor's draft, its checks, and the payload JellyCrowd takes
// (Api/PollsController.cs BuildPoll; Web/admin.js renderPolls).

import { parseServerDate } from './dates';
import type { GroupSummaryDto, PollAdminDto, PollDto, PollOptionViewDto } from './types';

/** PollsController: MinOptions, MaxOptions, MaxQuestionLength, MaxOptionLength. */
export const POLL_LIMITS = { minOptions: 2, maxOptions: 10, maxQuestion: 300, maxOption: 120 } as const;

export interface PollDraft {
  question: string;
  options: string[];
  multiChoice: boolean;
  showResults: boolean;
  /** The closing date as the picker gives it ("AAAA-MM-JJTHH:MM", this device's time; typed "JJ/MM/AAAA HH:MM" read too); '' for none. */
  deadline: string;
  /** The audience ticked; empty: everyone. */
  groupIds: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A date as the deadline's picker takes it, in local time: "2026-12-31T20:00" (an <input type="datetime-local">'s value). */
export function formatDeadline(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A new poll (two empty answers, results shown, as JellyCrowd's editor), or an existing one to edit. */
export function draftFromPoll(poll?: PollAdminDto | null): PollDraft {
  if (!poll) return { question: '', options: ['', ''], multiChoice: false, showResults: true, deadline: '', groupIds: [] };
  const closes = parseServerDate(poll.ClosesAt);
  return {
    question: poll.Question,
    options: poll.Options.length ? poll.Options.map((o) => o.Text) : ['', ''],
    multiChoice: poll.MultiChoice,
    showResults: poll.ShowResults,
    deadline: closes ? formatDeadline(closes) : '',
    groupIds: [...poll.GroupIds],
  };
}

/**
 * The deadline typed in the editor, as a local date and time: "31/12/2026 20:00",
 * "2026-12-31 20:00" or "2026-12-31T20:00". Null when empty, 'invalid' otherwise.
 */
export function parseDeadline(text: string): Date | null | 'invalid' {
  const value = text.trim();
  if (!value) return null;
  const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2})[:h](\d{2})$/i.exec(value);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]+(\d{1,2}):(\d{2})$/.exec(value);
  let parts: number[];
  if (fr) parts = [Number(fr[3]), Number(fr[2]), Number(fr[1]), Number(fr[4]), Number(fr[5])];
  else if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3]), Number(iso[4]), Number(iso[5])];
  else return 'invalid';
  const [year, month, day, hours, minutes] = parts as [number, number, number, number, number];
  const date = new Date(year, month - 1, day, hours, minutes);
  // new Date rolls 31/02 over to March: such a date was not a real one.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hours || date.getMinutes() !== minutes) return 'invalid';
  return date;
}

export type PollDraftError = 'questionRequired' | 'minOptions' | 'maxOptions' | 'deadlineInvalid' | 'deadlinePast';

/**
 * The body to send, or why the draft cannot go. Like JellyCrowd's editor: a question,
 * at least two non-empty answers, trimmed. A deadline already past is refused here: the
 * server would silently drop it and publish a poll without one.
 */
export function pollPayload(draft: PollDraft, now: Date): { ok: true; body: PollDto } | { ok: false; error: PollDraftError } {
  const question = draft.question.trim();
  if (!question) return { ok: false, error: 'questionRequired' };
  const options = draft.options.map((o) => o.trim()).filter(Boolean);
  if (options.length < POLL_LIMITS.minOptions) return { ok: false, error: 'minOptions' };
  if (options.length > POLL_LIMITS.maxOptions) return { ok: false, error: 'maxOptions' };
  const deadline = parseDeadline(draft.deadline);
  if (deadline === 'invalid') return { ok: false, error: 'deadlineInvalid' };
  if (deadline && deadline.getTime() <= now.getTime()) return { ok: false, error: 'deadlinePast' };
  return {
    ok: true,
    body: {
      Question: question,
      Options: options,
      MultiChoice: draft.multiChoice,
      ShowResults: draft.showResults,
      ClosesAt: deadline ? deadline.toISOString() : null,
      GroupIds: [...new Set(draft.groupIds)],
    },
  };
}

/** The audience's group names, or null when the poll is for everyone (unknown groups by their id). */
export function audienceNames(groupIds: readonly string[], groups: readonly GroupSummaryDto[]): string[] | null {
  if (!groupIds.length) return null;
  return groupIds.map((id) => groups.find((g) => g.Id === id)?.Name || id);
}

/** An option's bar width: its share of voters, clamped to 0–100 (catalog.lib.js pollBarPercent). */
export function pollBarPercent(option: Pick<PollOptionViewDto, 'Percent'>): number {
  const p = Number(option.Percent ?? 0);
  if (!Number.isFinite(p) || p < 0) return 0;
  return p > 100 ? 100 : Math.round(p);
}
