// A catalogue title as a poster card: the TMDB poster, the title, its TMDB rating, year and
// kind, and where it stands for this member - in the library, requested (and how far),
// requestable. A real link to its catalogue page (/discover/{movie|tv}/{tmdbId}); beside it,
// over the poster's corner, the bookmark that adds the title to "À voir" or takes it out
// without opening it (JellyCrowd's star on every card, Web/catalog.js: renderCard,
// watchlistStar; A-57, A-58). The bookmark is a button of its own, outside the link. Under it,
// the heart (« J'aime », lib/likes.ts, asked 15/10/2026): under the mouse or the keyboard on a
// computer, always on a touch screen (as a music app's tiles), and always once liked.
// Under the mouse (or the keyboard in the card), a title to request shows « Demander » over
// its poster (asked 07/10/2026), which opens the request dialog where the card is
// (RequestLauncher.tsx); a button of its own too.
// A saga's part (a film TMDB lists as a series' episode, gateway/src/catalog/sagas.ts; 21/10/2026): its own name and
// picture, « Partie 2 · » the saga's title under it; a link to the part in the library when it is there, else to the
// saga's page; neither bookmark nor heart (they would be the whole saga's, as on its own card).

import { useRef, useState } from 'react';
import { ActivityIndicator, Text, View, type ViewStyle } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatRating } from '@/lib/jellycrowd/catalogExtras';
import { titleHref } from '@/lib/jellycrowd/routes';
import { itemHref } from '@/lib/routes';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, MovieShelf } from '@/lib/jellycrowd/types';
import { useWatchlist } from '@/lib/jellycrowd/useWatchlist';
import { useLikes } from '@/lib/likes';
import { useCanHover } from '../hover';
import type { PressState } from '../kit';
import { LinkBox } from '../LinkBox';
import { colors, font, pill, radius, space } from '../theme';
import { AvailableMark, CardStateLine, cardStateText } from './Badges';
import { useRequestLauncher } from './RequestLauncher';
import { TmdbImage } from './TmdbImage';

export const yearOf = (item: Pick<CatalogItem, 'ReleaseDate'>) =>
  item.ReleaseDate && /^\d{4}/.test(item.ReleaseDate) ? item.ReleaseDate.slice(0, 4) : null;

/** « Film », « Série », or what ViewLok files a film as (« Documentaire », « Spectacle »: gateway/src/catalog/shelves.ts). */
export const kindLabel = (mediaType: string, shelf?: MovieShelf | null) =>
  t(mediaType === 'tv' ? 'catalog.card.series' : shelf === 'documentary' ? 'catalog.card.documentary' : shelf === 'standup' ? 'catalog.card.standup' : shelf === 'short' ? 'catalog.card.short' : 'catalog.card.movie');

/** The bookmark over a card's poster: in "À voir" (filled, gold) or not; shown once the list is known. */
function WatchlistMark({ item }: { item: CatalogItem }) {
  const watchlist = useWatchlist(true);
  if (!watchlist.loaded) return null;
  const on = watchlist.has(item);
  const busy = watchlist.isBusy(item);
  const failed = watchlist.failedFor(item);
  const action = t(on ? 'explore.card.watchlistRemove' : 'explore.card.watchlistAdd', { title: item.Title });
  // A refused change: the mark turns red, and its name says why (no room for a sentence on a card).
  const label = failed ? `${action} - ${t('member.watchlist.failed')}` : action;
  return (
    <Pressable accessibilityRole="button" aria-pressed={on} accessibilityLabel={label}
      disabled={busy} hitSlop={6} onPress={() => void watchlist.toggle(item)}
      style={({ hovered, pressed }: PressState) => ({
        position: 'absolute', top: 6, left: 6, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
        backgroundColor: hovered || pressed ? 'rgba(0,0,0,0.82)' : 'rgba(0,0,0,0.6)',
        borderWidth: 1, borderColor: failed ? colors.danger : on ? `${colors.gold}aa` : 'rgba(255,255,255,0.22)',
      })}>
      {busy
        ? <ActivityIndicator size="small" color={colors.gold} />
        : <Ionicons name={failed ? 'alert' : on ? 'bookmark' : 'bookmark-outline'} size={16} color={failed ? colors.danger : on ? colors.gold : '#fff'} />}
    </Pressable>
  );
}

/** The heart under the bookmark: liked or not; `shown` (the card under the mouse, a touch screen) or liked, once the likes are known. */
function LikeMark({ item, shown }: { item: CatalogItem; shown: boolean }) {
  const likes = useLikes(true);
  if (!likes.loaded) return null;
  const on = likes.has(item);
  const busy = likes.isBusy(item);
  const failed = likes.failedFor(item);
  if (!shown && !on && !busy && !failed) return null;
  const action = t(on ? 'media.card.unfavorite' : 'media.card.favorite', { title: item.Title });
  const label = failed ? `${action} - ${t('member.likes.failed')}` : action;
  return (
    <Pressable accessibilityRole="button" aria-pressed={on} accessibilityLabel={label}
      disabled={busy} hitSlop={6} onPress={() => void likes.toggle(item)}
      style={({ hovered, pressed }: PressState) => ({
        position: 'absolute', top: 44, left: 6, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
        backgroundColor: hovered || pressed ? 'rgba(0,0,0,0.82)' : 'rgba(0,0,0,0.6)',
        borderWidth: 1, borderColor: failed ? colors.danger : on ? `${colors.accent}aa` : 'rgba(255,255,255,0.22)',
      })}>
      {busy
        ? <ActivityIndicator size="small" color={colors.accent} />
        : <Ionicons name={failed ? 'alert' : on ? 'heart' : 'heart-outline'} size={16} color={failed ? colors.danger : on ? colors.accent : '#fff'} />}
    </Pressable>
  );
}

/** « Demander » over the poster, under the mouse. */
function RequestOverlay({ item, width, height, onPress }: { item: CatalogItem; width: number; height: number; onPress(): void }) {
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, width, height, alignItems: 'center', justifyContent: 'flex-end', padding: space.sm }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.sm, backgroundColor: 'rgba(0,0,0,0.35)' }} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('explore.card.request', { title: item.Title })} onPress={onPress}
        style={({ hovered, pressed }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, alignSelf: 'stretch', minHeight: 36, borderRadius: pill(999),
          backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1, transform: [{ scale: hovered ? 1.04 : 1 }], transitionDuration: '120ms',
          boxShadow: '0 4px 14px rgba(0,0,0,0.45)',
        } as ViewStyle)}>
        <Ionicons name="add" size={18} color={colors.accentText} />
        <Text style={{ color: colors.accentText, fontSize: font.small, fontWeight: '800' }}>{t('catalog.title.request')}</Text>
      </Pressable>
    </View>
  );
}

export function CatalogCard({ item, width, state }: { item: CatalogItem; width: number; state: CardState }) {
  const height = Math.round(width * 1.5);
  const box = useRef<View>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const launch = useRequestLauncher();
  const canHover = useCanHover();
  const askable = canHover && launch !== null && state.kind === 'requestable';
  const lifted = askable && (hovered || focused);
  // The heart: under the mouse or the keyboard; always without a mouse.
  const hearted = !canHover || hovered || focused;
  // Leaving the card with the keyboard: the button goes once the focus is outside it.
  const onBlur = (e: { nativeEvent?: { relatedTarget?: unknown } }) => {
    const next = e.nativeEvent?.relatedTarget as Node | null | undefined;
    const node = box.current as unknown as HTMLElement | null;
    if (!next || !node || !node.contains(next)) setFocused(false);
  };
  const part = item.SagaPart && item.EpisodeNumber ? item.EpisodeNumber : null;
  const partName = part ? t('catalog.card.part', { n: part }) : null;
  const title = part ? item.EpisodeName || partName! : item.Title;
  // A part: the saga's rating is not its own.
  const rating = part ? null : formatRating(item.VoteAverage);
  const subtitle = part ? [partName, item.Title].join(' · ') : [yearOf(item), kindLabel(item.MediaType, item.Shelf)].filter(Boolean).join(' · ');
  // The rating last: the title, its year and kind, and where it stands come first to the ear.
  const label = part
    ? [t('catalog.card.partLabel', { saga: item.Title, n: part, name: title }), cardStateText(state)].filter(Boolean).join(', ')
    : [item.Title, subtitle, cardStateText(state), rating ? t('explore.card.ratingLabel', { rating }) : null].filter(Boolean).join(', ');
  const href = part && item.Available && item.EpisodeItemId ? itemHref(item.EpisodeItemId) : titleHref(item.MediaType, item.TmdbId);
  return (
    <View ref={box} style={{ width, transform: [{ scale: lifted ? 1.03 : 1 }], transitionDuration: '150ms' } as ViewStyle}
      {...(canHover ? { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false), onFocus: () => setFocused(true), onBlur } as object : null)}>
      <LinkBox href={href} label={label}
        style={{ width, gap: space.xs, borderRadius: radius.sm, transitionDuration: '150ms' } as ViewStyle}
        hoverStyle={askable ? undefined : { transform: [{ scale: 1.03 }] }}>
        <View>
          <TmdbImage path={item.PosterPath} kind="poster" width={width} height={height} title={title} jellyfinItemId={item.JellyfinItemId} />
          {state.kind === 'available' && <AvailableMark />}
        </View>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{title}</Text>
        {rating || subtitle ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            {rating ? (
              <>
                <Ionicons name="star" size={11} color={colors.gold} />
                <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>{rating}</Text>
                {subtitle ? <Text style={{ color: colors.textDim, fontSize: 12 }}>·</Text> : null}
              </>
            ) : null}
            {subtitle ? <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.textDim, fontSize: 12 }}>{subtitle}</Text> : null}
          </View>
        ) : null}
        <CardStateLine state={state} />
      </LinkBox>
      {lifted ? <RequestOverlay item={item} width={width} height={height} onPress={() => { setHovered(false); setFocused(false); launch!(item); }} /> : null}
      {part ? null : <WatchlistMark item={item} />}
      {part ? null : <LikeMark item={item} shown={hearted} />}
    </View>
  );
}
