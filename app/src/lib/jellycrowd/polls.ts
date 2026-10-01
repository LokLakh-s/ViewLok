// Polls, published with the announcement (Api/PollsController.cs: Mine, Vote). As
// JellyCrowd's own header shows them (Web/header.js, buildPollBlock and the poll
// takeover; Web/catalog.lib.js, the poll helpers): in the announcement's panel, with a
// counter of the polls still owed an answer, and the first of them put in front of the
// member once per browser session ("Plus tard" holds for the session only). The server
// decides who sees what: the audience, whether one may still vote, whether the tally is
// shown (to a voter once they voted, or once closed).

import type { JellyCrowdClient } from './client';

/** Models/PollOptionViewDto.cs. Votes and Percent stay 0 when the tally is not the member's to see. */
export interface PollOptionViewDto {
  Id: string;
  Text: string;
  Votes: number;
  /** Share of the voters (a multiple-choice poll can add up to more than 100). */
  Percent: number;
  /** Administrators only; empty for a member. */
  Voters: string[];
}

/** Models/PollViewDto.cs: a poll resolved for this member. */
export interface PollViewDto {
  Id: string;
  Question: string;
  Options: PollOptionViewDto[];
  MultiChoice: boolean;
  /** UTC; absent: no deadline. */
  ClosesAt?: string;
  Open: boolean;
  /** In the audience and still open. */
  CanVote: boolean;
  Voted: boolean;
  MyOptionIds: string[];
  ResultsVisible: boolean;
  TotalVotes: number;
}

/** Models/PollVoteDto.cs. */
export interface PollVoteDto {
  OptionIds: string[];
}

/** The polls this member still owes an answer to (what the counter counts). */
export const pollsAwaitingAnswer = (polls: readonly PollViewDto[]) => polls.filter((p) => p.CanVote && !p.Voted);

/** A ballot may go: something picked, and only one on a single-choice poll. */
export function pollSelectionValid(poll: Pick<PollViewDto, 'MultiChoice'>, selected: readonly string[]): boolean {
  if (!selected.length) return false;
  return poll.MultiChoice || selected.length === 1;
}

/** A click on an option: a checkbox toggles it, a radio button replaces the choice. */
export function pollToggleSelection(selected: readonly string[], optionId: string, multiChoice: boolean): string[] {
  if (!multiChoice) return selected.includes(optionId) ? [] : [optionId];
  return selected.includes(optionId) ? selected.filter((id) => id !== optionId) : [...selected, optionId];
}

/** A bar's width, 0–100 (percentages are of voters: a multiple-choice poll may pass 100). */
export function pollBarPercent(option: Pick<PollOptionViewDto, 'Percent'>): number {
  const p = Number(option.Percent ?? 0);
  if (!Number.isFinite(p) || p < 0) return 0;
  return p > 100 ? 100 : Math.round(p);
}

/** What the session remembers: the polls pushed back with "Plus tard" (catalog.lib.js, pollDismissKey). */
export interface SessionStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const pollDismissKey = (pollId: string) => `lokview.pollLater.${pollId}`;

export function pollDismissed(store: SessionStore, pollId: string): boolean {
  try { return !!store.get(pollDismissKey(pollId)); } catch { return false; }
}

export function pollDismiss(store: SessionStore, pollId: string): void {
  try { store.set(pollDismissKey(pollId), '1'); } catch { /* not kept: asked again next time */ }
}

/** The poll to put in front of the member now: the first still owed an answer and not pushed back this session. */
export function pollToPrompt(polls: readonly PollViewDto[], store: SessionStore): PollViewDto | null {
  return pollsAwaitingAnswer(polls).find((p) => !pollDismissed(store, p.Id)) ?? null;
}

/** The list with one poll replaced by the server's answer to a vote. */
export function replacePoll(polls: readonly PollViewDto[], updated: PollViewDto): PollViewDto[] {
  return polls.some((p) => p.Id === updated.Id) ? polls.map((p) => (p.Id === updated.Id ? updated : p)) : [...polls, updated];
}

/** Why a vote was refused (Api/PollsController.cs, Vote), as a key of polls.errors. */
export function voteRefusal(status: number | null): 'closed' | 'notForYou' | 'invalid' | 'gone' | 'failed' {
  switch (status) {
    case 409: return 'closed';
    case 403: return 'notForYou';
    case 400: return 'invalid';
    case 404: return 'gone';
    default: return 'failed';
  }
}

type Signal = AbortSignal | undefined;

export const pollsApi = {
  /** GET Polls/Mine: open polls addressed to this member, closed ones still showing their result; newest first. */
  mine: (c: JellyCrowdClient, signal?: Signal) => c.get<PollViewDto[]>('/Polls/Mine', undefined, signal),
  /** POST Polls/{id}/Vote: the poll as this member now sees it; 400, 403, 404, 409 (closed). */
  vote: (c: JellyCrowdClient, pollId: string, optionIds: readonly string[], signal?: Signal) =>
    c.post<PollViewDto>(`/Polls/${encodeURIComponent(pollId)}/Vote`, { OptionIds: [...optionIds] } satisfies PollVoteDto, signal),
};
