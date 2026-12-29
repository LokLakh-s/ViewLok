// Bricks: the parts of the app kept out of its core (docs/VERSION-PUBLIQUE.md). A brick adds to the core through what it
// declares here; the core never names one. Which bricks the app has: bricks/installed.ts (none in the public app). A
// brick's screens are files of app/ (Expo Router), each a line that hands over to the brick's folder; its texts are its
// own (i18n: BrickStrings, addStrings).

import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { Href } from 'expo-router';
import type { ImageSourcePropType } from 'react-native';
import type { Key } from '@/i18n';
import type { SignInFlow } from '@/lib/auth/flow';
import type { DeviceKind } from '@/lib/deviceKind';
import type { GuideChapter, GuideShot } from '@/lib/guide';
import type { FieldGroup, FieldSpec } from '@/lib/jellycrowd/admin/settings/form';
import type { StorageDto } from '@/lib/jellycrowd/admin/types';
import type { NotificationTone } from '@/lib/jellycrowd/notifications';
import type { NavEntry, NavIcon } from '@/lib/nav';
import type { LookChange, SharedLook } from '@/lib/sharedLook';
import type { AuthenticationResult } from '@/lib/jellyfin/types';
import type { QuotaInfo } from '@/lib/jellycrowd/types';
import type { TitleSource } from '@/lib/titleLinks';
import type { ThemeChoice } from '@/ui/theme';

/** An entry of the member's navigation a brick gives (lib/nav.ts): among the member's own pages, first or last. */
export interface BrickNavEntry extends NavEntry {
  slot: 'first' | 'last';
}

/**
 * A mode of Recherche a brick adds (app/(app)/search.tsx): a tab beside « Bibliothèque » and « Catalogue », its results
 * under the screen's field, with that field's words and its filters.
 */
export interface BrickSearchMode {
  /** Its value in the address (?mode=). */
  readonly value: string;
  /** Whether the member has it: a hook. */
  useOpen(): boolean;
  /** Its tab: its name (also its short name on a phone) and its icons (Ionicons names). */
  readonly label: Key;
  readonly icon: string;
  readonly iconOn: string;
  /** The search field's label and placeholder in this mode. */
  readonly fieldLabel?: Key;
  readonly placeholder?: Key;
  /** The address's parameters its filters keep. */
  readonly params?: readonly string[];
  /** What it shows for the words (none: its own start). */
  readonly Results: ComponentType<{ term: string; params: Record<string, string | string[] | undefined>; setParams(next: Record<string, string | undefined>): void }>;
}

/** Where a brick's notification leads (lib/jellycrowd/notifications.ts): its page, and the bell's words for the way. */
export interface BrickNotificationPlace {
  /** Its page; an https:// address: out of the app, in the browser. */
  href: string;
  place: string;
  /** « Voir … : {title} », the way's accessible name (none: the core's member.bell.open.<place>). */
  label?: Key;
  /** How it reads at a glance, where it is not as any other. */
  tone?: NotificationTone;
}

/** A link a brick adds under a title's summary, opened in a new tab, after its trailer. */
export interface TitleLink {
  href: string;
  title: string;
  /** Its accessible name: where it leads. */
  label: string;
  /** Where it leads, as a small picture. */
  mark: number;
}

/** A brick's media among Mes médias (app/(app)/my-media.tsx): the server lists them with the rest, under ids of the
 * brick's ("videos:7"), acted on through its routes. */
export interface BrickMedia {
  /** Whether a medium's id is the brick's. */
  owns(id: string): boolean;
  requestDeletion(id: string): Promise<unknown>;
  cancelDeletion(id: string): Promise<unknown>;
  renew(id: string): Promise<unknown>;
  /** The deletion's warning when every medium is the brick's (« {title} »); none: the core's. */
  confirmText?: Key;
  /** Added to « Garder mes films »'s hint: how long its media are kept. */
  keepHint?: Key;
}

/** A brick's block of Réglages › Lecture sur cet appareil (ui/prefs/DevicePlaybackScreen.tsx). */
export interface DeviceSection {
  /** Whether this device and this member have it. A hook. */
  useShown(): boolean;
  readonly Section: ComponentType<{ onSaved(): void }>;
}

/**
 * What a brick adds to Utilisateurs › Stockage (ui/admin/settings/StorageScreen.tsx). Its settings' labels and hints, and
 * its own words for the core's: addFieldTexts (lib/jellycrowd/admin/settings/labels.ts).
 */
export interface StorageSection {
  /** Keeping times of its own, after the films' and the series'. */
  readonly keepFields?: readonly FieldSpec[];
  /** Blocks of settings of its own, before the default quota. */
  readonly groups?: readonly FieldGroup[];
  /** Where the members stand, in place of the core's card: the server's answer, with what the brick's server adds. */
  readonly Members?: ComponentType<{ data: StorageDto; reload(): void }>;
  /** The page's subtitle. */
  readonly subtitle?: Key;
}

/** The words of a shared look (SharedLookSource) in Thème, Langue, Affichage and Réglages. */
export interface SharedLookWords {
  /** Thème: the look followed ({apps}), or ViewLok's own. */
  where: Key;
  own: Key;
  /** The question after a first change: its title, its text ({apps}), its two answers. */
  askTitle: Key;
  ask: Key;
  everywhere: Key;
  here: Key;
  /** Thème's switch. */
  follow: Key;
  followHint: Key;
  /** Langue: its intro, and while the look is out of reach; Réglages' hint under « Langue ». */
  languageIntro: Key;
  languageAway: Key;
  languageHint: Key;
  /** Langue: the choice saved. */
  languageSaved: Key;
  /** Affichage: where a size holds, per kind of device. */
  sizes: Readonly<Record<DeviceKind, Key>>;
}

/**
 * The look a member shares with their other apps (lib/sharedLook.ts, lib/theme.tsx): theme, shapes, font, language,
 * sizes. A brick keeps it; ViewLok follows it unless the member keeps a theme of its own.
 */
export interface SharedLookSource {
  /** The member's look; `own`: ViewLok's own theme (null: none saved). null: out of reach. */
  read(own: ThemeChoice | null): Promise<SharedLook | null>;
  /** A change; the look after it, or null (out of reach, refused). */
  change(c: LookChange): Promise<SharedLook | null>;
  /** The apps that follow it, in words. */
  appsText(apps: readonly string[]): string;
  readonly words: SharedLookWords;
}

/** The member's photo kept by a brick for other apps too (lib/photo.ts); none: the Jellyfin account's picture. */
export interface PhotoSource {
  /** The photo's version (null: none). */
  mine(signal?: AbortSignal): Promise<{ version: string | null }>;
  /** The picture shown without one, for the member's name (none: the name's initial). */
  fallback?(name: string): ImageSourcePropType;
  /** The photo's picture, null when it cannot be had. */
  image(version: string): Promise<ImageSourcePropType | null>;
  /** Refusals: an error with `status` 400 or 415 is not a picture it takes. */
  set(base64: string, type: string): Promise<unknown>;
  remove(): Promise<unknown>;
  /** The types it takes. */
  readonly types: readonly string[];
  /** Its words: under the photo, once changed, once removed, a picture refused. */
  readonly words: { changeHint: Key; uploaded: Key; removed: Key; notAPicture: Key };
}

/** A band a brick shows above the member's screens (app/(app)/_layout.tsx), drawn always, empty when it has nothing to say. */
export interface BrickBand {
  readonly name: string;
  /** Whether it shows now: the bricks' notices wait meanwhile. A hook. */
  useShown(): boolean;
  readonly Band: ComponentType;
}

/** The e-mail of the member's account kept by a brick (Réglages › Notifications): given there, written on the account. */
export interface AccountEmailSource {
  /** The account given this address; else the refusal's code. */
  give(email: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** What a refusal tells the member. */
  errorText(error: string): string;
  /** The field's words: its label, its hint, and the hint when ViewLok writes to another address ({account}). */
  readonly words: { label: Key; hint: Key; ownHint: Key };
}

/**
 * The account menu's « Donner mon avis » and « Soutenir » a brick gives (lib/accountLinks.ts): its own when the
 * administrator set none (Administration › Apparence).
 */
export interface AccountLinks {
  /** Its feedback form, told where the member writes from. */
  feedback?(from: FeedbackFrom): string;
  /** Its donations page, with its words and mark: also when the administrator set this same page. */
  readonly donate?: { url: string; label: Key; mark: ImageSourcePropType };
}

/** Where a member writes their feedback from: the app's version, the platform (web, desktop, android, ios), the screen. */
export interface FeedbackFrom {
  version: string;
  platform: string;
  screen: string;
}

/**
 * « Donner mon avis » written in the app, in place of the feedback link and of « Signaler un problème » (a title's problem
 * opens it, on a problem), where the server takes it: Settings/Visibility says `Feedback` (its brick there).
 */
export interface FeedbackSource {
  readonly Dialog: ComponentType<{ kind?: 'bug'; about?: string | null; onClose(): void }>;
  /** Above Modération's reports, where the administrators read what the members write now. */
  readonly Elsewhere?: ComponentType;
}

/**
 * An identity provider's sign-in, in place of the Jellyfin account's (app/login.tsx, lib/session.tsx). Its failures are
 * SignInFailure (lib/auth/errors.ts): too_many_sessions with the member's devices offers to close one.
 */
export interface SignInSource {
  /** How this platform gets an ID token. */
  readonly flow: SignInFlow;
  /** The ID token traded for a Jellyfin session on this device (`authorization`: its header, without a token). */
  open(idToken: string, authorization: string): Promise<AuthenticationResult>;
  /** The member's session on one of their devices closed, the same ID token as proof. */
  close(idToken: string, deviceId: string): Promise<void>;
  /** The whole screen while a sign-in runs (a TV's code); none: the app's mark. */
  readonly Waiting?: ComponentType;
}

/** An app to install: its version (null: not said) and its file, or the page that gives it. */
export interface AppFile {
  version: string | null;
  url: string;
}
export type AppFiles = Partial<Record<'windows' | 'mac' | 'linux' | 'android', AppFile>>;

/** Where the apps to install and their updates come from (lib/appsSource.ts); none: this server's answer (GET /apps). */
export interface AppsSource {
  /** Shown before the answer, and without one. */
  readonly known?: AppFiles;
  /** The files published now. */
  published(signal?: AbortSignal): Promise<AppFiles>;
  /** An app manager that installs the Android app and keeps it up to date, on its own page: its button, its accessible name. */
  readonly manager?: { open: Key; label: Key };
}

/** A brick's chapter of the members' guide (lib/guide.ts, ui/guide/GuideScreen.tsx), with its pictures. */
export interface BrickGuide {
  readonly chapter: GuideChapter;
  /** Its pictures by name: their shape and marks, their files in each theme. */
  readonly shots: Readonly<Record<string, GuideShot>>;
  readonly images: Readonly<Record<string, { dark: number; light: number }>>;
  /** Shown to a member who has this entry of the navigation (BrickNavEntry.id). */
  readonly entry: string;
}

/** How a brick shows an item of its own on the title's page (ui/item/LibraryTitle.tsx). */
export interface ItemNature {
  /** Above the title: what it is. */
  kind: Key;
  /** Not watched together with friends. */
  alone: boolean;
  /** Played by the brick's own player (app/player/[id].tsx): « Écouter », not « Lire ». */
  audio: boolean;
}

export interface AppBrick {
  /** Its name. */
  readonly name: string;
  /**
   * Its entries in the member's navigation, from what the member may: a React hook, called on each render of the
   * navigation (the list of bricks never changes while the app runs, so the hooks' order holds).
   */
  useNavEntries?(): BrickNavEntry[];
  /** The header's titles of its screens, by address (lib/nav.ts, routeTitle). */
  readonly screenTitles?: ReadonlyArray<readonly [string, Key]>;
  /** A section of its own at the end of « Mes médias » (app/(app)/my-media.tsx): what it keeps for the member. */
  readonly MyMediaSection?: ComponentType<{ onChanged(text: string, ok: boolean): void }>;
  /** Around every screen (app/_layout.tsx): its state shared by them all. */
  readonly Provider?: ComponentType<{ children: ReactNode }>;
  /** Over the member's screens (app/(app)/_layout.tsx): what stays while they go from one to another. */
  readonly Overlay?: ComponentType;
  /**
   * The player of an item it plays itself (app/player/[id].tsx), else null; 'wait' while it cannot tell yet (until
   * `givenUp`). A hook.
   */
  usePlayer?(itemId: string, startSeconds: number | undefined, givenUp: boolean): ReactElement | 'wait' | null;
  /** How an item of its own shows on its page, else null. A hook. */
  useItemNature?(itemId: string): ItemNature | null;
  /** The icons of libraries of its own in the menu, by library id (32 hexadecimal digits). A hook. */
  useLibraryIcons?(): Readonly<Record<string, NavIcon>>;
  /** Its modes of Recherche. */
  readonly searchModes?: readonly BrickSearchMode[];
  /** The modes of Recherche it had once (?mode=), that lead to a screen of its own now, from the address's parameters. */
  readonly movedSearchModes?: Readonly<Record<string, (params: Record<string, string | string[] | undefined>) => Href>>;
  /** Where its notifications lead (lib/jellycrowd/notifications.ts), by event, or "event:kind" for a core event about
   * its thing (the RefId's kind: "Decision:audiobook"). */
  readonly notificationPlaces?: Readonly<Record<string, BrickNotificationPlace>>;
  /** Its media among Mes médias. */
  readonly media?: BrickMedia;
  /** The links it adds to a title's page (null: no title it can have). A hook. */
  useTitleLinks?(title: TitleSource | null): readonly TitleLink[];
  /** A line of the member's quota (ui/jellycrowd/member/QuotaViews.tsx): what the brick takes of it. */
  readonly QuotaLine?: ComponentType<{ quota: QuotaInfo; small: boolean }>;
  /** The look the member shares with their other apps (the first brick's that has one). */
  readonly sharedLook?: SharedLookSource;
  /** The member's photo (the first brick's that has one). */
  readonly photo?: PhotoSource;
  /** The account's e-mail (the first brick's that has one). */
  readonly accountEmail?: AccountEmailSource;
  /** Its block of Réglages › Lecture sur cet appareil. */
  readonly deviceSection?: DeviceSection;
  /** What it adds to Utilisateurs › Stockage. */
  readonly storage?: StorageSection;
  /** Radarr's root folders of its own in Réglages › Téléchargement, after the Enfants one. */
  readonly radarrFolders?: readonly FieldSpec[];
  /** Settings of its own at the end of Réglages › Général's first block (their texts: addFieldTexts). */
  readonly generalFields?: readonly FieldSpec[];
  /** Its bands above the member's screens. */
  readonly bands?: readonly BrickBand[];
  /** A notice of its own above the member's screens, after the bands: it waits while one shows. */
  readonly Notice?: ComponentType;
  /** Its block at the top of Réglages › Notifications: how they reach this device. */
  readonly NotificationsSection?: ComponentType;
  /** Its chapter of the members' guide. */
  readonly guide?: BrickGuide;
  /** The apps to install (the first brick's that has them). */
  readonly apps?: AppsSource;
  /** The sign-in (the first brick's that has one); none: the member's Jellyfin account. */
  readonly signIn?: SignInSource;
  /** Its links of the account menu (each the first brick's that has one). */
  readonly accountLinks?: AccountLinks;
  /** « Donner mon avis » written in the app (the first brick's that has one). */
  readonly feedback?: FeedbackSource;
  /** Its block at the top of Réglages › Thème. */
  readonly ThemeSection?: ComponentType;
}
