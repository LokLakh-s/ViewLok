// The bricks of the app under test (src/bricks/installed.ts), as their servers answer when a test says nothing of them:
// none installed.

import type { BrickMock } from './bricks';

export const brickMocks = (): BrickMock[] => [];

/** Whether a brick signs the members in (src/bricks/types.ts, SignInSource); else, their Jellyfin account. */
export const providerSignsIn: boolean = false;

/** Whether a brick gives the apps to install (src/bricks/types.ts, AppsSource); else, the server says what is released. */
export const brickGivesApps: boolean = false;

/** What the bricks add to the menu when a test says nothing of them, between Découvrir and the libraries. */
export const brickMenu: readonly string[] = [];

/** Whether a brick writes « Donner mon avis » in the app where the server takes it (src/bricks/types.ts, FeedbackSource). */
export const feedbackWritten: boolean = false;
