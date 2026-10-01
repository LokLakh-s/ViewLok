// The rules of a child's Jellyfin account, as pure functions (from the branch of 01/10, adapted
// to JellyCrowd 1.6's ages): the Enfants library only, the parental rating of its age, no
// administration nor deletion.

import { normalizeId, type UserPolicy } from '../jellyfin.js';

/** The ages JellyCrowd's administration offers (Web/catalog.lib.js:1106-1123): anything else is 0. */
export const CHILD_AGES = [0, 10, 12, 16] as const;
export const isChildAge = (v: unknown): v is number => typeof v === 'number' && (CHILD_AGES as readonly number[]).includes(v);

/** A parental rating as GET /Localization/ParentalRatings lists it (Jellyfin 12.1). */
export interface ParentalRating {
  Name?: string;
  Value?: number | null;
}

/**
 * The highest rating score the server lists that a child of this age may watch: Jellyfin shows an
 * item when its rating's score is at most the user's MaxParentalRating. Scores of 1000 and more
 * (X, Banned) never count. Without a list, the age itself.
 */
export function maxParentalRatingFor(age: number, ratings: readonly ParentalRating[]): number {
  const scores = ratings.map((r) => r.Value).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v < 1000 && v <= age);
  return scores.length > 0 ? Math.max(...scores) : age;
}

export interface ChildRules {
  libraryId: string;
  maxParentalRating: number;
}

/** The policy fields a child account must have; the rest of its policy is kept. */
export function childPolicyFields(rules: ChildRules): Partial<UserPolicy> {
  return {
    IsAdministrator: false,
    EnableAllFolders: false,
    EnabledFolders: [rules.libraryId],
    MaxParentalRating: rules.maxParentalRating,
    EnableContentDeletion: false,
    EnableContentDeletionFromFolders: [],
    EnableCollectionManagement: false,
    EnableSubtitleManagement: false,
    EnableLyricManagement: false,
    EnableLiveTvManagement: false,
  };
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    const norm = (v: unknown) => (typeof v === 'string' ? normalizeId(v) ?? v : v);
    return a.length === b.length && a.every((x, i) => norm(x) === norm(b[i]));
  }
  return a === b;
};

/** The policy with the child's rules applied, and whether that changed anything. */
export function applyChildRules(policy: UserPolicy, rules: ChildRules): { policy: UserPolicy; changed: boolean } {
  const fields = childPolicyFields(rules);
  const changed = Object.entries(fields).some(([k, v]) => !sameValue(policy[k], v));
  return { policy: { ...policy, ...fields }, changed };
}
