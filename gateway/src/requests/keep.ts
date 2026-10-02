// How long a member's media are kept (asked 19/10/2026, decided 20/10/2026): each member chooses it, without a choice the
// general time. A change counts at once for every media: their expiry and its reminder follow (deletion.ts,
// Quota/MyMedia). A child keeps the children's time (ChildMediaExpiryDays), the administrator's. A general time of 0
// means nothing lapses: there is nothing to choose then. Asking for a title one owns again still starts its time over.
// When the general time is made shorter, the media already there are given a few more days at least (ExpiryNotBefore:
// nothing lapses before it, its notice sent as usual).
// Since 11/12/2026 films and series each have their time, and the general one is the longest a member may choose: films
// MediaExpiryDays, series SeriesExpiryDays. The member picks, for each, one of a few weeks (KEEP_CHOICES) up to it, to
// free their quota sooner.

import type { PrefsStore } from '../members/prefs.js';
import type { SettingsStore } from '../settings.js';
import type { RequestPolicy } from './policy.js';

const DAY_MS = 86_400_000;

/** When nothing may lapse before (ExpiryNotBefore), in ms; null: no such time. */
export function notBefore(settings: Pick<SettingsStore, 'get'>): number | null {
  const v = settings.get('ExpiryNotBefore');
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : t;
}

/** When something kept `days` from `from` lapses, ExpiryNotBefore applied; null: never (0 days). */
export function expiryAt(settings: Pick<SettingsStore, 'get'>, from: string | number, days: number): number | null {
  if (days <= 0) return null;
  const start = typeof from === 'number' ? from : Date.parse(from);
  if (Number.isNaN(start)) return null;
  return Math.max(start + days * DAY_MS, notBefore(settings) ?? -Infinity);
}

/** What the member is offered, in days (1, 2 and 3 weeks, 30 and 45 days), up to the general time, itself always offered. */
export const KEEP_CHOICES = [7, 14, 21, 30, 45] as const;

/** Films or series: each has its time. */
export type KeepKind = 'movie' | 'tv';

const GENERAL: Record<KeepKind, 'MediaExpiryDays' | 'SeriesExpiryDays'> = { movie: 'MediaExpiryDays', tv: 'SeriesExpiryDays' };

/** One kind's time as the member sees it. */
export interface KeepChoice {
  /** The member's time now, in days (0: never lapses). */
  Days: number;
  /** Their own choice; null: the general time. */
  Chosen: number | null;
  /** The general time, also the longest. */
  Default: number;
  /** What may be chosen (the general time the last). */
  Choices: number[];
  /** False for a child, or when nothing lapses. */
  CanChoose: boolean;
}

/** The films' time at the top (as before 11/12/2026, for an older app), the series' beside it. */
export interface KeepView extends KeepChoice {
  Min: number;
  Max: number;
  Series: KeepChoice;
}

export class KeepPolicy {
  constructor(
    private readonly settings: SettingsStore, private readonly prefs: PrefsStore, private readonly policy: Pick<RequestPolicy, 'isChild'>,
  ) {}

  private generalOf(kind: KeepKind): number {
    return this.settings.get(GENERAL[kind]) as number;
  }

  /** The member's own choice for a kind; null: the general time. */
  chosenOf(userId: string, kind: KeepKind): number | null {
    const p = this.prefs.get(userId);
    return kind === 'tv' ? p.keepSeriesDays : p.keepDays;
  }

  /** The member's own time for a kind: their choice, never longer than the general time; 0: never lapses. */
  private ownDays(userId: string, kind: KeepKind): number {
    const general = this.generalOf(kind);
    if (general <= 0) return 0;
    const chosen = this.chosenOf(userId, kind);
    return chosen === null ? general : Math.max(1, Math.min(general, chosen));
  }

  /** The member's time in days for a kind (films by default): a child's is the children's; 0: never lapses. */
  daysOf(userId: string, kind: KeepKind = 'movie'): number {
    if (this.policy.isChild(userId)) return this.settings.get('ChildMediaExpiryDays') as number;
    return this.ownDays(userId, kind);
  }

  /** When something of the member's kept from then lapses (ExpiryNotBefore applied); null: never. */
  expiryOf(userId: string, from: string, kind: KeepKind = 'movie'): number | null {
    return expiryAt(this.settings, from, this.daysOf(userId, kind));
  }

  private choiceOf(userId: string, kind: KeepKind): KeepChoice {
    const general = this.generalOf(kind);
    const choices = general > 0 ? [...new Set([...KEEP_CHOICES.filter((d) => d < general), general])] : [];
    return {
      Days: this.daysOf(userId, kind), Chosen: this.chosenOf(userId, kind), Default: general, Choices: choices,
      CanChoose: general > 0 && !this.policy.isChild(userId),
    };
  }

  view(userId: string): KeepView {
    const films = this.choiceOf(userId, 'movie');
    return { ...films, Min: films.Choices[0] ?? 0, Max: films.Default, Series: this.choiceOf(userId, 'tv') };
  }

  /** The member's choice for a kind (null: back to the general time); false when it is not one they may make. */
  choose(userId: string, days: number | null, kind: KeepKind = 'movie'): boolean {
    const v = this.choiceOf(userId, kind);
    if (!v.CanChoose || (days !== null && !v.Choices.includes(days))) return false;
    this.prefs.update(userId, (p) => {
      const value = days === null || days === v.Default ? null : days;
      if (kind === 'tv') p.keepSeriesDays = value;
      else p.keepDays = value;
    });
    return true;
  }
}
