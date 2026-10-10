// The app's brand: its name, the theme it opens with, its images in each theme's colour. The app is the same under two
// of them (docs/VERSION-PUBLIQUE.md, decision 16): ViewLok, the public version (viewlok/), and ViewLok, the
// administrator's own server's (private/brand/). Which one this app bears: brand/index.ts and brand/images.ts, two
// lines the public export writes anew.
//
// The images apart (BrandImages): the rest is read by plain modules too, which the unit tests run without Metro.

/** A dark theme's greys, leaning towards its accent (ui/theme.ts). */
export interface BrandTheme {
  /** The theme's id, as saved on the account. */
  readonly id: string;
  readonly bg: string;
  readonly surface: string;
  readonly surfaceHigh: string;
  readonly border: string;
  /** The brand's colour, also among the colours offered for a theme of one's own. */
  readonly accent: string;
  /** The same on a light background: the ready-made light theme's. */
  readonly accentOnLight: string;
}

export interface Brand {
  /** Its name: {brand} in the texts (i18n), and the client's name Jellyfin shows (Appareils, Activité). */
  readonly name: string;
  /** The theme until the member picks one, the first offered. */
  readonly theme: BrandTheme;
  /** The core's texts it says in its own words (its accounts, its torrent client): by the core's keys. */
  readonly texts?: { readonly fr: BrandTexts; readonly en: BrandTexts };
  /** Where its code is shared, under which licence: Réglages names it when the site bears a name of its own
   * (lib/siteBrand.ts, « avec ViewLok »). Absent: a brand of its own, not shared. */
  readonly project?: { readonly url: string; readonly licence: string };
}

export type BrandTexts = { readonly [key: string]: string | BrandTexts };

/** One image per accent the app offers ("12c46a"), drawn by scripts/brand-themes.py. */
export type PerAccent = Readonly<Record<string, number>>;

export interface BrandImages {
  /** The brand's own accent: the images of a colour that has none. */
  readonly own: string;
  /** The mark, 300 × 300. */
  readonly marks: PerAccent;
  /** The name, in the light ink (dark themes) and in the dark one (light themes). */
  readonly names: PerAccent;
  readonly namesOnLight: PerAccent;
  /** The name's width over its height. */
  readonly nameRatio: number;
}
