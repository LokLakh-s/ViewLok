// Page-wide styles of the web app: the keyboard focus ring in the accent (a music app's
// look: a thin ring, no browser outline) - in the TV mode (html[data-tv], ui/TvRemote.tsx), the Android app's on a TV
// instead: the text's colour, lined with the background, inside what is chosen where what clips it runs close -, scrollbars in the theme's colours, and the
// page's own background (no flash between screens); written again for each new theme. The page's font is react-native-web's
// text font, so native form fields (<select>, date inputs: font-family inherit) match it. The tab's icon, and the
// desktop app's window icon, take the theme's colour too (as a music app's), or the member's icon pack.

import { Platform } from 'react-native';
import { onSiteBrand, pictureUrl, siteBrand, siteBrandName } from '@/lib/siteBrand';
import { accentKey } from './brandAssets';
import { colors, isLight } from './theme';

type DesktopBridge = { setIcon?(accent: string): void; /** From the packs on (the version after 0.98.1). */ setIconPack?(url: string | null): void };

/** Writes the page's styles in the theme's colours: at start, and again for each new theme (lib/theme.tsx). */
export function installWebStyles(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const thumb = `${colors.textDim}66`;
  let style = document.getElementById('lv-web');
  if (!style) {
    style = document.createElement('style');
    style.id = 'lv-web';
    document.head.appendChild(style);
  }
  const light = isLight();
  style.textContent = `
    html, body { background: ${colors.bg}; color-scheme: ${light ? 'light' : 'dark'}; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    ::selection { background: ${colors.accent}55; }
    [role=button]:focus-visible, [role=link]:focus-visible, [role=tab]:focus-visible, a:focus-visible, button:focus-visible,
    [role=menuitem]:focus-visible, [role=menuitemradio]:focus-visible, [role=radio]:focus-visible, [role=separator]:focus-visible {
      outline: none;
      box-shadow: 0 0 0 2px ${colors.bg}, 0 0 0 4px ${colors.accent} !important;
    }
    input:focus-visible { outline: none; }
    html[data-tv] :focus {
      outline: 4px solid ${colors.text} !important; outline-offset: 3px !important;
      box-shadow: 0 0 0 3px ${colors.bg} !important; scroll-margin: 72px 56px;
    }
    html[data-tv] [data-tv-inside]:focus { outline-offset: -4px !important; box-shadow: inset 0 0 0 7px ${colors.bg} !important; }
    html { scrollbar-color: ${thumb} transparent; }
    ::-webkit-scrollbar { width: 10px; height: 10px; background: transparent; }
    ::-webkit-scrollbar-thumb { background: ${thumb}; border-radius: 6px; border: 2px solid transparent; background-clip: padding-box; }
    ::-webkit-scrollbar-corner { background: transparent; }
  `;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', light ? 'light' : 'dark');

  showIcon();
}

/** An icon a brick gives in place of the brand's, for the tab and for the desktop app's window; null: the theme's icons. */
let pack: { tab: string; window: string } | null = null;

export function setPackIcon(icons: { tab: string; window: string } | null): void {
  pack = icons;
  if (Platform.OS === 'web' && typeof document !== 'undefined') showIcon();
}

/**
 * The brick's icon, else the site's (its administrator's tab icon, else its logo: lib/siteBrand.ts), else the badge in
 * the theme's colour (scripts/brand-themes.py: public/favicons/, desktop/icons/ - desktop app 0.22 on). The site's name
 * is the page's title, its logo the iPhone's icon. The desktop app's window keeps the badge: an installed app bears
 * the brand it was built with.
 */
function showIcon(): void {
  const key = accentKey(colors.accent);
  let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) {
    icon = document.createElement('link');
    icon.rel = 'icon';
    document.head.appendChild(icon);
  }
  const site = siteBrand();
  const own = pictureUrl('Favicon', site) ?? pictureUrl(isLight() && site.pictures.LogoLight ? 'LogoLight' : 'Logo', site);
  // The logo may be a WebP: its type said by the server.
  if (!pack && own && !site.pictures.Favicon) icon.removeAttribute('type');
  else icon.type = 'image/png';
  icon.href = pack?.tab ?? own ?? `/favicons/${key}.png`;
  document.title = siteBrandName();
  const touch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (touch) touch.href = pictureUrl('Logo', site) ?? '/apple-touch-icon.png';
  const desktop = (window as { lokviewDesktop?: DesktopBridge }).lokviewDesktop;
  desktop?.setIcon?.(key);
  desktop?.setIconPack?.(pack?.window ?? null);
}

// The site's brand read anew: its icons and title.
if (Platform.OS === 'web' && typeof document !== 'undefined') onSiteBrand(showIcon);
