// JellyCrowd's answers for what ViewLok 0.5.0 lacked against JellyCrowd 1.5.0.0 (e2e/
// parity-b.spec.ts), shaped as the plugin's C# models serialize through Jellyfin's JSON
// settings (LokLakh-s/JellyCrowd v1.5.0.0, Jellyfin.Plugin.JellyCrowd/Models/*.cs):
// PascalCase, every non-nullable property present, strings empty when unset.

import type { BrandingDto, DrawerLink } from '../src/lib/jellycrowd/branding';

/** Models/DrawerLink.cs */
export const drawerLink = (o: Partial<DrawerLink> = {}): DrawerLink => ({ Name: 'Wiki', Url: 'https://wiki.example.org/', Icon: 'menu_book', NewTab: true, ...o });

/**
 * Models/BrandingDto.cs, as Api/SettingsController.cs GetBranding fills it from the
 * configuration's defaults (branding off, nothing set, no drawer links): what every
 * scenario gets unless it says otherwise.
 */
export const branding = (o: Partial<BrandingDto> = {}): BrandingDto => ({
  Enabled: false, LogoUrl: '', FaviconUrl: '', DefaultAvatarUrl: '', BackgroundUrl: '', BackgroundColor: '', AccentColor: '',
  FontFamily: '', FontUrl: '', CustomCss: '', PresetCompactEpisodes: false, PresetDarkIndicators: false, PresetNarrowChannels: false,
  PresetHideBackdrop: false, PresetButtonTweaks: false, DrawerLinks: [], ...o,
});

