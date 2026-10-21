// The members' guide (asked 21/10/2026: illustrated, clear, short, relevant, one tab per subject, nothing about the
// administration), as data: its tabs, their sections, and which ones a member sees - only what their account has (no
// requests for a child account…). The texts are in i18n (guide.*), the pictures in lib/guideShots.ts (taken from the app
// by e2e/guide-shots.spec.ts). A brick adds a chapter of its own (GuideChapter, bricks/types.ts: guide), with its texts and
// its pictures. Pure, tested: test/guide.test.ts. Drawn by ui/guide/GuideScreen.tsx at /guide/<tab>.

import type { Key } from '@/i18n';
import type { KeyValueStore } from './storageCore';
import type { GuideShotId } from './guideShots';
import { myMediaHref, notificationSettingsHref, viewingSettingsHref, watchlistHref, calendarHref, activityHref, displaySettingsHref } from './jellycrowd/routes';

/** What decides what the guide shows: what this member's account has. */
export interface GuideFacts {
  /** The catalogue's pages: requests, "Mes médias", "À voir", the bell (lib/nav.ts, NavRights.catalog). */
  catalog: boolean;
  /** A child account: nothing to request, no report. */
  child: boolean;
  /** A parent: their child's profile and "Mes enfants". */
  parent: boolean;
  /** The sign-in page lists the member's devices when there are too many (bricks/types.ts, SignInSource). */
  deviceList: boolean;
  /** The account has an e-mail of its own, asked for in the app (bricks/types.ts, AccountEmailSource). */
  accountEmail: boolean;
  /** Allowed to download (« Télécharger »; in the Android app, to watch without the network). */
  download: boolean;
}

/** What a section draws besides its text and picture. */
export type GuideExtra = 'tiles' | 'keys' | 'statuses';

/** A picture: its width over its height, its width in pixels, its numbered marks (fractions of it). */
export interface GuideShot {
  readonly ratio: number;
  readonly px: number;
  readonly marks: readonly (readonly [number, number, number, number])[];
}

/** `Shot`: its pictures' names. */
export interface GuideSection<Shot extends string = string> {
  /** Its texts: <texts>.s.<id>.title, .text, and .m1… for its picture's marks (.p1… for the phone's), .tip if any. */
  id: string;
  /** Where its texts are: a brick's chapter; none: the guide's own (guide). */
  texts?: string;
  shot?: Shot;
  /** On a phone, this picture instead (the phone's own layout). */
  phoneShot?: Shot;
  /** « Y aller »: the screen it talks about. */
  href?: string;
  tip?: boolean;
  extra?: GuideExtra;
  when?(f: GuideFacts): boolean;
}

/** An Ionicons name. */
export type GuideIcon = 'sparkles-outline' | 'play-circle-outline' | 'add-circle-outline' | 'library-outline' | 'radio-outline' | 'cloud-download-outline'
  | 'settings-outline' | 'person-circle-outline' | 'help-circle-outline';

export interface GuideTab<Shot extends string = string> {
  /** Its address (/guide/<id>). */
  id: string;
  icon: GuideIcon;
  /** Where its texts are: a brick's chapter; none: the guide's own. */
  texts?: string;
  /** Questions and answers (a section's .title and .text), drawn as a list. */
  faq?: boolean;
  sections: GuideSection<Shot>[];
  when?(f: GuideFacts): boolean;
}

/** A brick's part of the guide: a tab after « Mes médias », its questions at the end of « Questions ». */
export interface GuideChapter<Shot extends string = string> {
  id: string;
  icon: GuideIcon;
  /** Where its texts are: <texts>.tab, .intro, .hint, and .s.<section> as the guide's. */
  texts: string;
  sections: GuideSection<Shot>[];
  questions?: GuideSection<Shot>[];
}

const catalog = (f: GuideFacts) => f.catalog;
const requests = (f: GuideFacts) => f.catalog && !f.child;

export const GUIDE_TABS: readonly GuideTab<GuideShotId>[] = [
  {
    id: 'start', icon: 'sparkles-outline', sections: [
      { id: 'tour', extra: 'tiles' },
      { id: 'home', shot: 'home', phoneShot: 'home-phone', href: '/' },
      { id: 'bell', shot: 'bell', when: catalog },
      { id: 'everywhere', shot: 'apps', href: '/settings/apps' },
    ],
  },
  {
    id: 'watch', icon: 'play-circle-outline', sections: [
      { id: 'library', shot: 'library' },
      { id: 'search', shot: 'search', href: '/search', when: requests },
      { id: 'title', shot: 'title' },
      { id: 'series', shot: 'series' },
      { id: 'offline', tip: true, when: (f) => f.download },
      { id: 'player', shot: 'player' },
      { id: 'playerSubtitles', shot: 'player-subtitles' },
      { id: 'keys', extra: 'keys' },
    ],
  },
  {
    id: 'request', icon: 'add-circle-outline', when: requests, sections: [
      { id: 'discover', shot: 'discover', href: '/discover' },
      { id: 'request', shot: 'request' },
      { id: 'requests', shot: 'requests', href: String(myMediaHref), extra: 'statuses' },
      { id: 'quota', shot: 'quota', href: String(myMediaHref), tip: true },
      { id: 'version', href: String(viewingSettingsHref), when: () => true },
    ],
  },
  {
    id: 'mine', icon: 'library-outline', when: catalog, sections: [
      { id: 'myMedia', shot: 'my-media', href: String(myMediaHref) },
      { id: 'liked', shot: 'liked', href: '/liked' },
      { id: 'watchlist', shot: 'watchlist', href: String(watchlistHref) },
      { id: 'calendar', shot: 'calendar', href: String(calendarHref) },
      { id: 'activity', shot: 'activity', href: String(activityHref) },
    ],
  },
  {
    id: 'settings', icon: 'settings-outline', sections: [
      { id: 'overview', shot: 'settings', href: '/settings' },
      { id: 'theme', shot: 'theme', href: '/settings/theme' },
      { id: 'language', shot: 'language', href: '/settings/language' },
      { id: 'homeLayout', shot: 'home-layout', href: '/home-layout' },
      { id: 'display', shot: 'display', href: String(displaySettingsHref) },
      { id: 'playback', shot: 'playback', href: '/settings/playback' },
      { id: 'subtitles', shot: 'subtitles', href: '/settings/subtitles' },
      { id: 'devicePlayback', shot: 'device-playback', href: '/settings/device-playback' },
      { id: 'viewing', shot: 'viewing', href: String(viewingSettingsHref), when: (f) => f.catalog && !f.child },
      { id: 'notifications', shot: 'notifications', href: String(notificationSettingsHref), when: catalog },
      { id: 'quickConnect', shot: 'quick-connect', href: '/settings/quick-connect' },
      { id: 'friends', shot: 'friends', href: '/settings/friends', when: (f) => f.catalog && !f.child },
      { id: 'news', href: '/settings/news' },
    ],
  },
  {
    id: 'account', icon: 'person-circle-outline', sections: [
      { id: 'photo', shot: 'photo', href: '/settings' },
      { id: 'menu', shot: 'account-menu' },
      { id: 'report', when: requests },
      { id: 'devices', when: (f) => f.deviceList },
      { id: 'email', when: (f) => f.accountEmail },
      { id: 'kids', shot: 'kids', href: '/kids', when: (f) => f.parent },
    ],
  },
  {
    id: 'faq', icon: 'help-circle-outline', faq: true, sections: [
      { id: 'qReady', when: catalog },
      { id: 'qSeason', when: requests },
      { id: 'qWaiting', when: requests },
      { id: 'qStutter' },
      { id: 'qSubtitles' },
      { id: 'qTv' },
      { id: 'qDevices', when: (f) => f.deviceList },
      { id: 'qExpire', when: catalog },
      { id: 'qJellyfin' },
      { id: 'qProblem', when: requests },
    ],
  },
];

/** The guide's tabs with the bricks' chapters: their tabs before « Réglages », their questions after the others. */
export function withChapters(chapters: readonly GuideChapter[]): GuideTab[] {
  const own = (texts: string, sections: GuideSection[] = []) => sections.map((s) => ({ ...s, texts }));
  return GUIDE_TABS.flatMap((tab): GuideTab[] => {
    if (tab.id === 'settings') return [...chapters.map(({ id, icon, texts, sections }) => ({ id, icon, texts, sections: own(texts, sections) })), tab];
    if (tab.faq) return [{ ...tab, sections: [...tab.sections, ...chapters.flatMap((c) => own(c.texts, c.questions))] }];
    return [tab];
  });
}

/** The tabs this member sees, each with only its sections for them; `chapters`: those of the bricks they have. */
export function guideTabs(f: GuideFacts, chapters: readonly GuideChapter[] = []): GuideTab[] {
  return withChapters(chapters).filter((tab) => !tab.when || tab.when(f)).map((tab) => ({ ...tab, sections: tab.sections.filter((s) => !s.when || s.when(f)) }));
}

/** The tab an address names, if this member has it; else the first. */
export function guideTab(tabs: readonly GuideTab[], id: string | undefined): GuideTab {
  return tabs.find((tab) => tab.id === id) ?? tabs[0]!;
}

export const guideHrefOf = (tab: string) => `/guide/${tab}`;

/** A tab's texts: its name, what it is about, its line among the tiles. */
export const tabKey = (tab: Pick<GuideTab, 'id' | 'texts'>, part: 'tab' | 'intro' | 'hint') => (tab.texts ? `${tab.texts}.${part}` : `guide.${part}s.${tab.id}`) as Key;

/** A section's text keys. */
export const sectionKey = (s: Pick<GuideSection, 'id' | 'texts'>, part: string) => `${s.texts ?? 'guide'}.s.${s.id}.${part}` as Key;

/** The keys of a picture's marks, in order: m1… (p1… for the phone's). */
export function markKeys(s: GuideSection, shot: GuideShot, phone = false): Key[] {
  return shot.marks.map((_, i) => sectionKey(s, `${phone ? 'p' : 'm'}${i + 1}`));
}

/**
 * The keyboard's keys in the player (lib/playback/shortcuts.ts), as the guide lists them: a letter as printed, or a key's
 * name (guide.keys.names.<name>).
 */
export const PLAYER_KEYS: readonly { keys: string[]; what: 'play' | 'jump' | 'volume' | 'fullscreen' | 'mute' | 'percent' | 'episodes' | 'subtitles' }[] = [
  { keys: ['space', 'K'], what: 'play' },
  { keys: ['←', '→'], what: 'jump' },
  { keys: ['↑', '↓'], what: 'volume' },
  { keys: ['F'], what: 'fullscreen' },
  { keys: ['M'], what: 'mute' },
  { keys: ['0', '9'], what: 'percent' },
  { keys: ['shiftN', 'shiftP'], what: 'episodes' },
  { keys: ['G', 'H'], what: 'subtitles' },
];

/** A key's name to translate, or null for a letter or an arrow shown as it is. */
export const keyName = (key: string): 'space' | 'shiftN' | 'shiftP' | null => (key === 'space' || key === 'shiftN' || key === 'shiftP' ? key : null);

/** The statuses "Mes demandes" shows, in the order a request meets them, and their colour. */
export const REQUEST_STATUSES: readonly { id: 'pending' | 'held' | 'heldSpace' | 'approved' | 'scheduled' | 'downloading' | 'missing' | 'blocked' | 'denied' | 'available'; tone: 'gold' | 'info' | 'accent' | 'danger' | 'dim' }[] = [
  { id: 'pending', tone: 'gold' },
  { id: 'held', tone: 'gold' },
  { id: 'heldSpace', tone: 'gold' },
  { id: 'approved', tone: 'info' },
  { id: 'scheduled', tone: 'dim' },
  { id: 'downloading', tone: 'info' },
  { id: 'missing', tone: 'gold' },
  { id: 'blocked', tone: 'danger' },
  { id: 'denied', tone: 'danger' },
  { id: 'available', tone: 'accent' },
];

/**
 * The home's band offering the guide (asked 21/10/2026, "1re fois"): shown until closed for good, or until the guide is
 * opened, on this device.
 */
export const GUIDE_SEEN_KEY = 'lokview.guide.seen';

export const guideBannerDue = (store: KeyValueStore): boolean => store.get(GUIDE_SEEN_KEY) !== '1';

export const markGuideSeen = (store: KeyValueStore): void => store.set(GUIDE_SEEN_KEY, '1');
