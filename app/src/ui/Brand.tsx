// The brand's lockup (brand/): the mark (a badge with a play mark) and the
// wordmark, half in cream (in the dark ink on a light theme), half in the brand's colour. Both take the theme's colour
// in place of the brand's (brandAssets.ts). The site's own brand, when its administrator set one (lib/siteBrand.ts),
// takes their place: its logo and its drawn name as they were sent (their light themes' versions there), else its name
// written in the app's lettering.

import { Image, Text, View } from 'react-native';
import { brand } from '@/brand';
import { pictureUrl, useSiteBrand, type PictureKind, type SiteBrand } from '@/lib/siteBrand';
import { markFor, NAME_RATIO, nameFor } from './brandAssets';
import { colors, isLight, luminance } from './theme';

/** Width over height of the mark (a round badge, 300 × 300). */
export const MARK_RATIO = 1;

/** What the lockup is drawn for: the site's brand and a theme. The app's own by default; the administrator's preview
 * (admin/server/SiteBrandSection.tsx) draws a draft in other themes. */
export interface LockupLook {
  readonly site: SiteBrand;
  readonly bg: string;
  readonly accent: string;
  readonly text: string;
}

function useLook(given?: LockupLook): LockupLook {
  const site = useSiteBrand();
  return given ?? { site, bg: colors.bg, accent: colors.accent, text: colors.text };
}

const lightLook = (look: LockupLook) => luminance(look.bg) > 0.5;
const nameOf = (look: LockupLook) => look.site.name ?? brand.name;

/** The site's picture for the theme: its light themes' version on a light one, when it has one. */
function sitePicture(look: LockupLook, kind: 'Logo' | 'Wordmark'): { uri: string; ratio: number } | null {
  const { site } = look;
  const which: PictureKind = lightLook(look) && site.pictures[`${kind}Light`] ? `${kind}Light` : kind;
  const p = site.pictures[which];
  const uri = pictureUrl(which, site);
  return p && uri ? { uri, ratio: p.width / p.height } : null;
}

export function Mark({ height, look: given }: { height: number; look?: LockupLook }) {
  const look = useLook(given);
  const own = sitePicture(look, 'Logo');
  return (
    <Image source={own ? { uri: own.uri } : markFor(look.accent)} accessibilityIgnoresInvertColors resizeMode="contain"
      style={{ height, width: height * MARK_RATIO }} />
  );
}

/** The lettering's height (top of L and k to the baseline) for a font size: 0.741 em in Outfit Bold. */
const NAME_HEIGHT = 0.741;

/**
 * The name, as the brand writes it: "Lok" in cream and "View" in the theme's colour darkening across (ViewLok: "View"
 * and "Lok"), in Outfit Bold - an image, after the family's
 * brand rules (docs/CHARTE-MARQUE.md there). `size` is the font size it stands for. A name: not
 * translated. The site's: its drawn name, else its name written.
 */
export function BrandName({ size, look: given }: { size: number; look?: LockupLook }) {
  const look = useLook(given);
  const height = size * NAME_HEIGHT;
  const drawn = sitePicture(look, 'Wordmark');
  if (drawn) {
    return (
      <Image source={{ uri: drawn.uri }} accessibilityRole="text" accessibilityLabel={nameOf(look)} accessibilityIgnoresInvertColors
        resizeMode="contain" style={{ height, width: height * drawn.ratio }} />
    );
  }
  if (look.site.name) {
    return (
      <Text numberOfLines={1} style={{ fontWeight: '700', fontSize: size * 0.86, lineHeight: size, color: look.text, flexShrink: 1 }}>
        {look.site.name}
      </Text>
    );
  }
  return (
    <Image source={nameFor(look.accent, lightLook(look))} accessibilityRole="text" accessibilityLabel={nameOf(look)} accessibilityIgnoresInvertColors
      style={{ height, width: height * NAME_RATIO }} />
  );
}

/** The mark's height and the gap over the name's lettering, as on the family's lockups (a music app's sidebar): a 280 px
 * mark, 74 px apart from a 120 px name. */
const LOCKUP_MARK = 280 / 120;
const LOCKUP_GAP = 74 / 120;

/** The mark and the name side by side (the sidebar, the phone's header at home), in the family's lockup proportions. */
export function Wordmark({ size, look: given }: { size: number; look?: LockupLook }) {
  const look = useLook(given);
  const lettering = size * NAME_HEIGHT;
  return (
    <View accessibilityRole="text" accessibilityLabel={nameOf(look)} style={{ flexDirection: 'row', alignItems: 'center', gap: lettering * LOCKUP_GAP, flexShrink: 1 }}>
      <Mark height={lettering * LOCKUP_MARK} look={look} />
      <BrandName size={size} look={look} />
    </View>
  );
}
