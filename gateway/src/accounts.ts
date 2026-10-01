// What the core asks of the brick that signs members in through an identity provider (bricks.ts; OpenID Connect on the
// administrator's server). Without one, members sign in with Jellyfin itself, and none of this has anything to follow.

import type { FastifyBaseLogger } from 'fastify';

export interface ProviderAccounts {
  /** Whether the members sign in through a provider: nobody then uses their Jellyfin account's password. */
  readonly signsIn: boolean;
  /**
   * A child's profile session opened on `deviceId` from a parent's (kids/): followed with the parent's provider
   * account, so that it ends when that account loses its access.
   */
  profileOpened(log: FastifyBaseLogger, parentId: string, userId: string, deviceId: string): void;
  /** `userId` signs in through the provider no more: a child's account changed or deleted. */
  unlink(userId: string): void;
  /** The sessions the gateway opened for `userId`, forgotten as ended at `until` (a child deleted). */
  forgetSessions(userId: string, until: string): void;
  /** The e-mail of `userId`'s provider account: where their notifications go when they gave none. */
  emailOf(userId: string): string | null;
  /** The username of `userId`'s provider account, as the provider names it (never the Jellyfin name); null: not known. */
  usernameOf(userId: string): string | null;
  /** The groups of `userId`'s provider account, as its latest sign-in or check saw them; null: not known. */
  groupsOf(userId: string): string[] | null;
  /** The users whose provider accounts are known to have no e-mail (never a guess: one not read yet is not there). */
  withoutEmail(): string[];
  /** An e-mail just written on `userId`'s provider account: kept as its own until the provider says otherwise. */
  emailGiven(userId: string, email: string): void;
  /** The provider account a Jellyfin user is linked to (its subject, its e-mail), and back: how a brick names a member. */
  accountOf(userId: string): { subject: string; email: string } | null;
  userOf(subject: string): string | null;
}

/** No provider: Jellyfin's own sign-in. */
export const noProviderAccounts: ProviderAccounts = {
  signsIn: false,
  profileOpened: () => {},
  unlink: () => {},
  forgetSessions: () => {},
  emailOf: () => null,
  usernameOf: () => null,
  groupsOf: () => null,
  emailGiven: () => {},
  withoutEmail: () => [],
  accountOf: () => null,
  userOf: () => null,
};
