// The links the admin adds to the navigation in JellyCrowd's "Apparence" tab (GET
// Settings/Branding, anonymous: Api/SettingsController.cs GetBranding, Models/BrandingDto.cs,
// Models/DrawerLink.cs). JellyCrowd appends them to jellyfin-web's left drawer, for every
// visitor, while branding is on (Web/header.js applyDrawerLinks, behind brandingEnabled);
// ViewLok puts them in its sidebar and in the phone's "Plus" sheet, whatever that switch says (it themes
// jellyfin-web, and is not in ViewLok's settings since 02/10/2026). The rest of the branding (logo, colours, CSS)
// themes jellyfin-web and is not ViewLok's.
//
// Only http(s) addresses are kept: an in-app hash of jellyfin-web ("#/home") means nothing
// here, and an admin's typo never becomes a script link. Pure, tested in
// test/jellycrowd-parity.test.ts.

import type { JellyCrowdClient } from './client';
import { externalUrl } from './links';

/** Models/DrawerLink.cs */
export interface DrawerLink {
  Name: string;
  /** An absolute address, or an in-app hash of jellyfin-web ("#/home"). */
  Url: string;
  /** A Material icon name ("link", "movie"); empty: JellyCrowd draws "link". */
  Icon: string;
  NewTab: boolean;
}

/** Models/BrandingDto.cs: every property is always there (strings empty when unset). */
export interface BrandingDto {
  /** Branding applied at all (the master switch). */
  Enabled: boolean;
  LogoUrl: string;
  FaviconUrl: string;
  DefaultAvatarUrl: string;
  BackgroundUrl: string;
  BackgroundColor: string;
  AccentColor: string;
  FontFamily: string;
  FontUrl: string;
  CustomCss: string;
  PresetCompactEpisodes: boolean;
  PresetDarkIndicators: boolean;
  PresetNarrowChannels: boolean;
  PresetHideBackdrop: boolean;
  PresetButtonTweaks: boolean;
  DrawerLinks: DrawerLink[];
}

/** The Ionicons ViewLok draws for the drawer links (outlined, like the navigation's). */
export type DrawerIcon =
  | 'link-outline' | 'film-outline' | 'tv-outline' | 'home-outline' | 'help-circle-outline' | 'information-circle-outline'
  | 'star-outline' | 'heart-outline' | 'chatbubbles-outline' | 'settings-outline' | 'musical-notes-outline' | 'book-outline'
  | 'calendar-outline' | 'globe-outline' | 'download-outline' | 'cloud-outline' | 'mail-outline' | 'image-outline' | 'person-outline'
  | 'people-outline' | 'cart-outline' | 'cash-outline' | 'document-text-outline' | 'notifications-outline' | 'grid-outline'
  | 'search-outline' | 'videocam-outline' | 'logo-discord' | 'open-outline' | 'game-controller-outline' | 'newspaper-outline'
  | 'stats-chart-outline' | 'server-outline' | 'shield-checkmark-outline';

/** The Material icon names an admin is likely to type, and their nearest Ionicon; anything else is a link. */
const MATERIAL: Record<string, DrawerIcon> = {
  link: 'link-outline', insert_link: 'link-outline', open_in_new: 'open-outline', launch: 'open-outline',
  movie: 'film-outline', movie_filter: 'film-outline', theaters: 'film-outline', local_movies: 'film-outline',
  tv: 'tv-outline', live_tv: 'tv-outline', ondemand_video: 'tv-outline', videocam: 'videocam-outline', video_library: 'videocam-outline',
  home: 'home-outline', help: 'help-circle-outline', help_outline: 'help-circle-outline', support: 'help-circle-outline',
  info: 'information-circle-outline', info_outline: 'information-circle-outline',
  star: 'star-outline', grade: 'star-outline', favorite: 'heart-outline', favorite_border: 'heart-outline', volunteer_activism: 'heart-outline',
  chat: 'chatbubbles-outline', forum: 'chatbubbles-outline', question_answer: 'chatbubbles-outline', discord: 'logo-discord',
  settings: 'settings-outline', tune: 'settings-outline',
  music_note: 'musical-notes-outline', library_music: 'musical-notes-outline', headphones: 'musical-notes-outline',
  book: 'book-outline', menu_book: 'book-outline', auto_stories: 'book-outline', library_books: 'book-outline',
  event: 'calendar-outline', calendar_today: 'calendar-outline', calendar_month: 'calendar-outline', today: 'calendar-outline',
  public: 'globe-outline', language: 'globe-outline', travel_explore: 'globe-outline',
  download: 'download-outline', file_download: 'download-outline', cloud: 'cloud-outline', cloud_download: 'cloud-outline',
  mail: 'mail-outline', email: 'mail-outline', image: 'image-outline', photo: 'image-outline', photo_library: 'image-outline',
  person: 'person-outline', account_circle: 'person-outline', group: 'people-outline', people: 'people-outline',
  shopping_cart: 'cart-outline', store: 'cart-outline', payments: 'cash-outline', paid: 'cash-outline', attach_money: 'cash-outline',
  description: 'document-text-outline', article: 'document-text-outline', notifications: 'notifications-outline',
  dashboard: 'grid-outline', apps: 'grid-outline', search: 'search-outline', sports_esports: 'game-controller-outline',
  videogame_asset: 'game-controller-outline', newspaper: 'newspaper-outline', feed: 'newspaper-outline',
  bar_chart: 'stats-chart-outline', insights: 'stats-chart-outline', dns: 'server-outline', storage: 'server-outline',
  security: 'shield-checkmark-outline', verified_user: 'shield-checkmark-outline',
};

export function drawerIcon(material: string | null | undefined): DrawerIcon {
  return MATERIAL[String(material ?? '').trim().toLowerCase()] ?? 'link-outline';
}

/** A link of the navigation, as ViewLok draws it. */
export interface NavExternalLink {
  name: string;
  href: string;
  icon: DrawerIcon;
  newTab: boolean;
}

/**
 * The admin's links, in their order: nothing while branding is off; a link without a
 * name is skipped (as applyDrawerLinks does), and so is one whose address is not http(s).
 */
export function drawerLinks(branding: Partial<BrandingDto> | null | undefined): NavExternalLink[] {
  if (!branding || !Array.isArray(branding.DrawerLinks)) return [];
  const out: NavExternalLink[] = [];
  for (const link of branding.DrawerLinks) {
    const name = String(link?.Name ?? '').trim();
    const href = externalUrl(link?.Url);
    if (!name || !href) continue;
    out.push({ name, href, icon: drawerIcon(link.Icon), newTab: link.NewTab === true });
  }
  return out;
}

export const brandingApi = {
  /** GET Settings/Branding (anonymous; same answer for everyone). */
  branding: (c: JellyCrowdClient, signal?: AbortSignal) => c.get<BrandingDto>('/Settings/Branding', undefined, signal),
};
