// A title of the admin lists (ownerships, moderated reviews) as a link to its TMDB page,
// in a new tab, as JellyCrowd's admin page has it (Web/admin.js, tmdbLink); plain text
// when there is no TMDB page to go to (a review of an unknown title). And the small TMDB
// poster these lists show beside a title (Web/admin.js: POSTER_BASE w92).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { tmdbTitleUrl } from '@/lib/jellycrowd/links';
import { NEW_TAB } from '../jellycrowd/ExternalLink';
import { TmdbImage } from '../jellycrowd/TmdbImage';
import { colors, font } from '../theme';

export function TmdbTitle({ mediaType, tmdbId, text }: { mediaType: string; tmdbId: number; text: string }) {
  const [hovered, setHovered] = useState(false);
  const url = tmdbTitleUrl(mediaType, tmdbId);
  const style = { color: colors.text, fontSize: font.body + 1, fontWeight: '700' } as const;
  if (!url) return <Text style={{ ...style, flexShrink: 1 }}>{text}</Text>;
  // react-native-web renders a Pressable with `href` as <a>, and `hrefAttrs` as its target and rel.
  const anchor = { href: url, hrefAttrs: NEW_TAB } as object;
  return (
    <Pressable accessibilityRole="link" aria-label={t('parity.admin.tmdb', { title: text })} {...anchor}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <Text style={{ ...style, flexShrink: 1, textDecorationLine: hovered ? 'underline' : 'none' }}>{text}</Text>
      <Ionicons name="open-outline" size={14} color={colors.textDim} />
    </Pressable>
  );
}

/**
 * The list's poster (TMDB w92 for 46 points), or nothing without one; the library's picture if TMDB's fails. `small`
 * (the rows of "Demandes"): 32 points, and without a poster a frame with the type's icon, so the rows stay aligned.
 */
export function ListPoster({ path, title, jellyfinItemId, small = false, mediaType }: {
  path: string | null | undefined; title: string; jellyfinItemId?: string | null; small?: boolean; mediaType?: string;
}) {
  if (!path) {
    return small ? (
      <View aria-hidden style={{ width: 32, height: 48, borderRadius: 4, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={mediaType === 'tv' ? 'tv-outline' : 'film-outline'} size={16} color={colors.textDim} />
      </View>
    ) : null;
  }
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <TmdbImage path={path} kind="poster" width={small ? 32 : 46} height={small ? 48 : 69} title={title} rounded={small ? 4 : 6} jellyfinItemId={jellyfinItemId} />
    </View>
  );
}
