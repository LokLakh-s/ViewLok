// The bricks this app has (bricks/types.ts): none.

import type { CatalogAccess } from '@/lib/jellycrowd/access';
import type { TitleSource } from '@/lib/titleLinks';
import type { AccountEmailSource, AccountLinks, AppBrick, AppsSource, BrickBand, BrickGuide, BrickMedia, BrickNotificationPlace, FeedbackSource, PhotoSource, SharedLookSource, SignInSource, StorageSection, TitleLink } from './types';

export const bricks: readonly AppBrick[] = [];

/** Their screens' titles (lib/nav.ts, routeTitle). */
export const brickScreenTitles = bricks.flatMap((b) => b.screenTitles ?? []);

/** Where their notifications lead (lib/jellycrowd/notifications.ts), by event. */
export const brickNotificationPlaces: Readonly<Record<string, BrickNotificationPlace>> = Object.assign({}, ...bricks.map((b) => b.notificationPlaces ?? {}));

/** The brick whose medium of Mes médias this is ("videos:7"); null: the core's, a request. */
export const brickMediaOf = (id: string): BrickMedia | null => bricks.find((b) => b.media?.owns(id))?.media ?? null;

/** Their modes of Recherche. */
export const brickSearchModes = bricks.flatMap((b) => b.searchModes ?? []);

/** Where the modes of Recherche they had once lead now, by their value in the address. */
export const brickMovedModes: NonNullable<AppBrick['movedSearchModes']> = Object.assign({}, ...bricks.map((b) => b.movedSearchModes ?? {}));

/** The look shared with the member's other apps; null: ViewLok keeps it on the account itself. A function: read when used
 * (the bricks import the core that imports this file). */
export const brickSharedLook = (): SharedLookSource | null => bricks.find((b) => b.sharedLook)?.sharedLook ?? null;

/** The member's photo kept by a brick; null: the Jellyfin account's picture. */
export const brickPhoto = (): PhotoSource | null => bricks.find((b) => b.photo)?.photo ?? null;

/** The account's e-mail kept by a brick; null: ViewLok's own address only. */
export const brickAccountEmail = (): AccountEmailSource | null => bricks.find((b) => b.accountEmail)?.accountEmail ?? null;

/** The sign-in of a brick's; null: the member's Jellyfin account. */
export const brickSignIn = (): SignInSource | null => bricks.find((b) => b.signIn)?.signIn ?? null;

/** The apps to install, published by a brick; null: the project's releases, said by this server. */
export const brickApps = (): AppsSource | null => bricks.find((b) => b.apps)?.apps ?? null;

/** Their links of the account menu: each the first brick's that has one. */
export const brickAccountLinks = (): AccountLinks => ({
  feedback: bricks.find((b) => b.accountLinks?.feedback)?.accountLinks?.feedback,
  donate: bricks.find((b) => b.accountLinks?.donate)?.accountLinks?.donate,
});

/** Their chapters of the members' guide. */
/** « Donner mon avis » written in the app (the first brick's that has one); null: the feedback link and the reports. */
export const brickFeedback = (): FeedbackSource | null => bricks.find((b) => b.feedback)?.feedback ?? null;

/** The brick's « Donner mon avis » where the server takes it for this account (Settings/Visibility's Feedback), never a child's. */
export function feedbackFor(access: CatalogAccess): FeedbackSource | null {
  return access.kind === 'visible' && !access.isChild && access.fields?.Feedback === true ? brickFeedback() : null;
}

/** The bricks' blocks at the top of Réglages › Thème. */
export const brickThemeSections = bricks.flatMap((b) => (b.ThemeSection ? [{ name: b.name, Section: b.ThemeSection }] : []));

export const brickGuides = (): readonly BrickGuide[] => bricks.flatMap((b) => (b.guide ? [b.guide] : []));

/** What they add to Utilisateurs › Stockage. */
export const brickStorage: readonly StorageSection[] = bricks.flatMap((b) => (b.storage ? [b.storage] : []));

/** Their Radarr folders in Réglages › Téléchargement. */
export const brickRadarrFolders = bricks.flatMap((b) => b.radarrFolders ?? []);

/** Their settings in Réglages › Général. */
export const brickGeneralFields = bricks.flatMap((b) => b.generalFields ?? []);

/** Their bands above the member's screens. */
export const brickBands = (): readonly BrickBand[] => bricks.flatMap((b) => b.bands ?? []);

/** Whether one of their bands shows now (their notices wait). A hook: each band's, always in order. */
export function useBrickBandShown(): boolean {
  return brickBands().map((band) => band.useShown()).some(Boolean);
}

/** Their links under a title's summary. A hook: each brick's, always in order. */
export function useBrickTitleLinks(title: TitleSource | null): readonly TitleLink[] {
  return bricks.flatMap((b) => b.useTitleLinks?.(title) ?? []);
}

/** Their lines of the member's quota. */
export const brickQuotaLines = bricks.flatMap((b) => (b.QuotaLine ? [{ name: b.name, Line: b.QuotaLine }] : []));
