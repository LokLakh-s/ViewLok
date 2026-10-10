// A library title's page (/item/[id]): a film, a series or an episode, in the layout every
// title page shares (src/ui/title/). The hero: the backdrop, the logo or the name, the
// facts, the genres, the summary, under it the trailer, TMDB and IMDb (asked 02/10/2026), then the actions:
// "Lecture" / "Reprendre à …" / "Reprendre S1 · É3", "Depuis le début", "Marquer vu" (Jellyfin's played state:
// POST/DELETE /UserPlayedItems/{id}), « J'aime » (Jellyfin's favorite, as jellyfin-web's page and the cards have it,
// 02/10/2026), JellyCrowd's "Ajouter à mes médias", « Télécharger » for a member allowed to (lib/downloads.ts, 20/10/2026),
// and "…" (informations du média, rechercher des sous-titres for
// a film or an episode, signaler un problème, "Remettre à zéro" when it has a position: asked 02/10/2026; « Ajouter à
// une liste », and « Ajouter à une collection » for an administrator: 20/10/2026). Under it: a
// series' seasons at a glance (what is there, what is left to request: LibrarySeasons.tsx), its episodes, the cast, similar
// titles, the collections it is in (20/10/2026), the members' reviews, the details. Its data comes and goes through
// lib/titleData.ts only.
//
// A saga of films Jellyfin keeps as a series (lib/sagas.ts, 22/10/2026): a part's page is a film's, « Partie 1 de La
// Révolution française » above its name leading to the saga; the saga's page shows its films, not seasons and episodes.

import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Link, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { refreshLikes } from '@/lib/likes';
import { jellyfinUrl } from '@/lib/config';
import type { BaseItem, BaseItemPerson } from '@/lib/jellyfin/types';
import { backdropImage, imageUrl, logoImage, personImage, posterImage, posterShape, shapeBox, type ImageRef } from '@/lib/jellyfin/urls';
import { itemHref, playerHref, togetherHref } from '@/lib/routes';
import { bricks, useBrickTitleLinks } from '@/bricks/installed';
import type { ItemNature } from '@/bricks/types';
import { personTitlesHref } from '@/lib/search/address';
import { canMarkPlayed, libraryFacts, libraryInfo, libraryLinks, playAction, seasonCount } from '@/lib/title';
import { shownAs } from '@/lib/jellycrowd/libraryTitle';
import { setPlayed, useLibraryCrowd, useMovieShelf, useSimilarTitles, type LibraryCrowd, type LibraryPage } from '@/lib/titleData';
import { PosterCard } from '../Cards';
import { ReportDialog } from '../jellycrowd/member/ReportDialog';
import { ReviewsView } from '../jellycrowd/member/Reviews';
import { ErrorBox } from '../kit';
import { useCardSizes, useContentWidth, useWide } from '../layout';
import { LinkBox } from '../LinkBox';
import { MenuDivider, MenuItem } from '../Menu';
import { Row } from '../Row';
import { colors, font } from '../theme';
import { FriendsOnTitle, RecommendAction, useFriendsOpen } from '../friends/TitleFriends';
import { ActionIcon, ActionNote, ActionRow, MoreActions, PrimaryPill } from '../title/Actions';
import { ClaimAction, useClaimFlow } from '../title/Claim';
import { Eyebrow, LogoImage, TitleHero } from '../title/Hero';
import { ExternalLinkPills, Face, InfoGrid, TitleSection, trailerUrl, useFaceSize } from '../title/Sections';
import { useTitleNotice } from '../title/Shell';
import { SeriesEpisodes } from './Episodes';
import { LibrarySeasons } from './LibrarySeasons';
import { MediaInfoDialog } from './MediaInfoDialog';
import { AdminDialogs, adminEntries, type AdminDialog } from './admin/ItemAdmin';
import { useSession } from '@/lib/session';
import { librarySource } from '@/lib/titleLinks';
import { useCanDownload } from '@/lib/useMyPolicy';
import { downloadable, downloadLink } from '@/lib/downloads';
import { openDownload } from '../openDownload';
import { AheadAction, downloadSeason, OfflineAction, useOfflineAllowed } from '../offline/OfflineAction';
import { SubtitleSearch } from './SubtitleSearch';
import { BadMediaDialog } from '../badMedia/BadMediaDialog';
import { flash } from '@/lib/flash';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { AddToCollectionDialog, AddToPlaylistDialog } from '../lists/ListDialogs';
import { collectable, collectionsApi } from '@/lib/collections';
import { useAsync } from '@/lib/useAsync';
import { useListFeatures } from '@/lib/listFeatures';
import { useLibraryPersonLink, usePersonPages } from '../person/usePersonLink';
import { api, jellyfin } from '@/lib/jellyfin';
import { imagePixelRatio } from '@/lib/uiScale';
import { idKey, partOf, sagaOf, useSagas, type LibrarySaga } from '@/lib/sagas';
import { cardText } from '../itemText';

/** How the bricks show this item (bricks/types.ts): the first that knows it, else null. Their hooks, always in order. */
function useItemNature(itemId: string): ItemNature | null {
  const natures = bricks.map((b) => b.useItemNature?.(itemId) ?? null);
  return natures.find((n) => n !== null) ?? null;
}

const uri = (ref: ImageRef | null, width: number, quality = 90) =>
  (ref ? imageUrl(jellyfinUrl(), ref, { maxWidth: Math.round(width * imagePixelRatio()), quality }) : null);

/** Where the page goes once its item is deleted everywhere: an episode's series (a season has no page of its own), else home. */
function afterDeletion(item: BaseItem): Href {
  if ((item.Type === 'Episode' || item.Type === 'Season') && item.SeriesId) return itemHref(item.SeriesId);
  return '/' as Href;
}

/** The hero's actions: the pill, the round buttons, "…". */
function LibraryActions({ page, crowd, claims, onChanged }: {
  page: LibraryPage;
  crowd: LibraryCrowd;
  claims: ReturnType<typeof useClaimFlow>;
  onChanged(): void;
}) {
  const { item, nextUp } = page;
  const router = useRouter();
  const notify = useTitleNotice();
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [badMedia, setBadMedia] = useState(false);
  const { access } = useCatalogAccess();
  const [searching, setSearching] = useState(false);
  const [info, setInfo] = useState(false);
  const [adminDialog, setAdminDialog] = useState<AdminDialog | null>(null);
  const [listDialog, setListDialog] = useState<'playlist' | 'collection' | null>(null);
  const { session } = useSession();
  // « Regarder ensemble » (ui/player/useTogether.ts): with friends only.
  const friendsOpen = useFriendsOpen();
  const managed = adminEntries(item, session?.user.isAdmin === true);
  // « Télécharger » (lib/downloads.ts): a member allowed to, a file that is there. In the
  // Android app, into the app itself, to watch without the network (lib/offline/, ui/offline/).
  const offlineAllowed = useOfflineAllowed();
  const canDownload = useCanDownload() && downloadable(item) && !offlineAllowed;
  const [downloading, setDownloading] = useState(false);
  const startDownload = async () => {
    setDownloading(true);
    try {
      const r = await downloadLink(item.Id);
      if (r.kind === 'ready') {
        openDownload(r.url);
        notify(r.left === null ? t('title.download.started', { title: name }) : t('title.download.startedLeft', { title: name, count: r.left }));
      } else {
        notify(t(r.kind === 'dailyLimit' ? 'title.download.dailyLimit' : r.kind === 'notAllowed' ? 'title.download.notAllowed' : 'title.download.failed'), 'error');
      }
    } finally {
      setDownloading(false);
    }
  };
  // « J'aime »: shown at once, put back when the server refuses (as the player's).
  const [favorite, setFavorite] = useState<{ id: string; on: boolean } | null>(null);
  const liked = favorite?.id === item.Id ? favorite.on : item.UserData?.IsFavorite === true;
  const toggleFavorite = () => {
    const on = !liked;
    setFavorite({ id: item.Id, on });
    // The catalogue's hearts follow (lib/likes.ts).
    api.setFavorite(jellyfin, item.Id, on).then(refreshLikes, () => setFavorite({ id: item.Id, on: !on }));
  };
  const name = item.Name ?? '';
  const video = !item.IsFolder && item.MediaType === 'Video';
  // Subtitles are a video's: a film, an episode.
  const subtitlesHere = item.Type === 'Movie' || item.Type === 'Episode';
  // An item a brick shows its own way (bricks/types.ts, useItemNature: an audiobook, 11/11/2026).
  const nature = useItemNature(item.Id);
  const play = playAction(item, nextUp, { audio: nature?.audio === true });
  const played = item.UserData?.Played === true;
  const claim = crowd.claim(null);
  const report = crowd.reportable ? crowd.title : null;
  // « Mauvais média » (lib/badMedia.ts, 12/11/2026): a movie's or an episode's file, ViewLok's server saying whether it downloaded it.
  const badMediaHere = access.kind === 'visible' && access.badMedia === true && (item.Type === 'Movie' || item.Type === 'Episode');
  const mediaLabel = item.Type === 'Episode' && item.SeriesName && item.ParentIndexNumber != null && item.IndexNumber != null
    ? `${item.SeriesName} · S${item.ParentIndexNumber}E${item.IndexNumber}` : name;
  const togglePlayed = async () => {
    setBusy(true);
    try {
      await setPlayed(item.Id, !played);
      notify(t(played ? 'title.actions.unplayedDone' : 'title.actions.playedDone', { title: name }));
      onChanged();
    } catch {
      notify(t('title.actions.playedFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const lists = useListFeatures();
  const canCollect = lists.collections && session?.user.isAdmin === true && collectable(item);
  // "Remettre à zéro": the position wiped (seen or not unchanged); the page loads again.
  const resetPosition = async () => {
    try {
      await api.resetPosition(jellyfin, item.Id);
      notify(t('media.menu.resetDone', { title: name }));
      onChanged();
    } catch {
      notify(t('title.actions.playedFailed'), 'error');
    }
  };
  return (
    <>
      <ActionRow primary={play ? (
        <PrimaryPill label={play.label} progress={play.progress} onPress={() => router.push(playerHref(play.itemId, play.startTicks))} />
      ) : null}>
        {play?.resumable ? <ActionIcon icon="refresh" label={t('browse.item.fromStart')} onPress={() => router.push(playerHref(item.Id))} /> : null}
        {canMarkPlayed(item) ? (
          <ActionIcon icon={played ? 'checkmark-circle' : 'checkmark-circle-outline'} label={t(played ? 'title.actions.played' : 'title.actions.markPlayed')}
            accessibilityLabel={t(played ? 'title.actions.markUnplayedLabel' : 'title.actions.markPlayedLabel')} pressed={played}
            tint={played ? colors.accent : null} busy={busy} onPress={() => void togglePlayed()} />
        ) : null}
        <ActionIcon icon={liked ? 'heart' : 'heart-outline'} label={t('title.actions.like')} pressed={liked} tint={liked ? colors.accent : null}
          accessibilityLabel={t(liked ? 'media.card.unfavorite' : 'media.card.favorite', { title: name })} onPress={toggleFavorite} />
        {claim ? <ClaimAction target={claim} owned={crowd.owns(claim)} quotaFull={crowd.quotaFull} flow={claims} /> : null}
        {/* « Regarder ensemble » is the video player's: not for a book (11/11/2026). */}
        {play && friendsOpen && item.Type !== 'TvChannel' && !nature?.alone ? (
          <ActionIcon icon="people-outline" label={t('title.together.button')} accessibilityLabel={t('title.together.label', { title: name })}
            onPress={() => router.push(togetherHref(play.itemId, 'new', play.startTicks))} />
        ) : null}
        {crowd.title ? (
          <RecommendAction title={{ MediaType: crowd.title.mediaType, TmdbId: crowd.title.tmdbId, Title: crowd.title.name,
            ItemId: item.Type === 'Episode' || item.Type === 'Season' ? item.SeriesId ?? null : item.Id }} />
        ) : null}
        {canDownload ? (
          <ActionIcon icon="download-outline" label={t('title.download.button')} accessibilityLabel={t('title.download.label', { title: name })}
            hint={t('title.download.hint')} busy={downloading} onPress={() => void startDownload()} />
        ) : null}
        {offlineAllowed && downloadable(item) ? <OfflineAction item={item} title={name} notify={notify} /> : null}
        {offlineAllowed && item.Type === 'Series' ? <AheadAction series={item} notify={notify} /> : null}
        <MoreActions title={name}>
          {(close) => (
            <>
              {play?.resumable ? <MenuItem icon="reload-circle-outline" label={t('media.menu.reset')} onPress={() => { close(); void resetPosition(); }} /> : null}
              {video ? <MenuItem icon="information-circle-outline" label={t('media.menu.mediaInfo')} onPress={() => { close(); setInfo(true); }} /> : null}
              {subtitlesHere ? <MenuItem icon="chatbox-ellipses-outline" label={t('title.subtitles.search')} onPress={() => { close(); setSearching(true); }} /> : null}
              {report ? <MenuItem icon="warning-outline" label={t('member.report.button')} onPress={() => { close(); setReporting(true); }} /> : null}
              {badMediaHere ? <MenuItem icon="trash-bin-outline" label={t('badMedia.menu')} onPress={() => { close(); setBadMedia(true); }} /> : null}
              {lists.playlists ? <MenuItem icon="list-outline" label={t('lists.add.title')} onPress={() => { close(); setListDialog('playlist'); }} /> : null}
              {canCollect ? <MenuItem icon="albums-outline" label={t('lists.collections.add')} onPress={() => { close(); setListDialog('collection'); }} /> : null}
              {managed.length ? <MenuDivider /> : null}
              {managed.map((a) => <MenuItem key={a.key} icon={a.icon} label={a.label} onPress={() => { close(); setAdminDialog(a.key); }} />)}
            </>
          )}
        </MoreActions>
      </ActionRow>
      {crowd.title ? <FriendsOnTitle mediaType={crowd.title.mediaType} tmdbId={crowd.title.tmdbId} /> : null}
      {reporting && report ? (
        <ReportDialog about={{ mediaType: report.mediaType, tmdbId: report.tmdbId, title: report.name, itemId: item.Id }} onClose={() => setReporting(false)} />
      ) : null}
      {badMedia ? (
        <BadMediaDialog itemId={item.Id} title={mediaLabel} onClose={() => setBadMedia(false)}
          onDone={(text) => { setBadMedia(false); flash(text); router.replace(afterDeletion(item)); }} />
      ) : null}
      {searching ? <SubtitleSearch itemId={item.Id} title={name} onClose={() => setSearching(false)} onAdded={() => {}} /> : null}
      {info ? <MediaInfoDialog itemId={item.Id} title={name} onClose={() => setInfo(false)} /> : null}
      {listDialog === 'playlist' ? <AddToPlaylistDialog items={[item]} onClose={() => setListDialog(null)} onDone={(text) => notify(text)} /> : null}
      {listDialog === 'collection' ? <AddToCollectionDialog items={[item]} onClose={() => setListDialog(null)} onDone={(text) => { notify(text); onChanged(); }} /> : null}
      <AdminDialogs item={item} title={name} dialog={adminDialog} onClose={() => setAdminDialog(null)}
        onDone={(text) => { notify(text); if (adminDialog !== 'delete') onChanged(); }} onDeleted={() => router.replace(afterDeletion(item))} />
    </>
  );
}

/** Above an episode's title: its series, as its logo (else its name), leading to its page. */
function SeriesLink({ id, name, logo }: { id: string; name: string; logo: string | null }) {
  const wide = useWide();
  const [failed, setFailed] = useState(false);
  return (
    <LinkBox href={itemHref(id)} label={t('browse.item.toSeries', { name })} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 }}
      hoverStyle={{ opacity: 0.85 }}>
      {logo && !failed
        ? <LogoImage uri={logo} max={{ width: wide ? 220 : 160, height: wide ? 56 : 40 }} onFailed={() => setFailed(true)} />
        : <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '800' }}>{name}</Text>}
      <Ionicons name="chevron-forward" size={16} color={logo && !failed ? colors.text : colors.accent} />
    </LinkBox>
  );
}

/** Above a saga's part: « Partie 1 de La Révolution française », leading to the saga. */
function SagaLink({ id, text, saga }: { id: string; text: string; saga: string }) {
  return (
    <LinkBox href={itemHref(id)} label={t('title.saga.toSaga', { saga })} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 }}
      hoverStyle={{ opacity: 0.85 }}>
      <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '800' }}>{text}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.accent} />
    </LinkBox>
  );
}

/** A saga's page: its films, each a film's card (ui/itemText.ts). */
function SagaFilms({ saga, refresh }: { saga: LibrarySaga; refresh: number }) {
  const { poster } = useCardSizes();
  const ids = saga.Parts.map((p) => p.ItemId);
  const parts = useAsync((signal) => api.cardsByIds(jellyfin, ids, signal).then((r) => r.Items), [ids.join(','), refresh]);
  const order = new Map(saga.Parts.map((p) => [idKey(p.ItemId), p.Number]));
  const films = [...(parts.data ?? [])].sort((a, b) => (order.get(idKey(a.Id)) ?? 0) - (order.get(idKey(b.Id)) ?? 0));
  if (!films.length) return null;
  return (
    <Row title={t('title.sections.sagaFilms')}>
      {films.map((i) => {
        const text = cardText(i);
        return <PosterCard key={i.Id} item={i} href={itemHref(i.Id)} width={poster} image={posterImage(i)} title={text.title} subtitle={text.subtitle} />;
      })}
    </Row>
  );
}

/** A person's face from Jellyfin, round; their initial when there is none. */
function PersonFace({ person, size }: { person: BaseItemPerson; size: number }) {
  const ref = personImage(person);
  const src = uri(ref, size);
  const [failed, setFailed] = useState(false);
  const name = person.Name ?? '';
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: colors.surfaceHigh,
      alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}>
      {src && !failed
        ? <Image source={{ uri: src }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed(true)} style={{ width: size, height: size }} />
        : <Text style={{ color: colors.textDim, fontSize: Math.round(size * 0.38), fontWeight: '800' }}>{(name || '?').slice(0, 1).toUpperCase()}</Text>}
    </View>
  );
}

/** "Distribution": the actors (an episode: its guests too), as Jellyfin lists them; each leads to their page (or their titles on ViewLok). */
function LibraryCast({ item }: { item: BaseItem }) {
  const size = useFaceSize();
  const link = useLibraryPersonLink(personTitlesHref);
  const named = usePersonPages() ? 'title.info.personPage' : 'title.info.personTitles';
  const cast = (item.People ?? []).filter((p) => (p.Type === 'Actor' || p.Type === 'GuestStar') && p.Name).slice(0, 20);
  if (!cast.length) return null;
  return (
    <Row title={t('title.sections.cast')}>
      {cast.map((p) => (
        <Face key={p.Id} photo={<PersonFace person={p} size={size} />} name={p.Name ?? ''} role={p.Role} width={size}
          href={p.Id ? link(p.Id, p.Name ?? '') : undefined} label={t(named, { name: p.Name ?? '' })} />
      ))}
    </Row>
  );
}

/** The credits' names (a value of the details grid), each a link to their page (or their titles on ViewLok). */
function PersonLinks({ people }: { people: readonly { id: string | number; name: string }[] }) {
  const link = useLibraryPersonLink(personTitlesHref);
  const named = usePersonPages() ? 'title.info.personPage' : 'title.info.personTitles';
  return (
    <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>
      {people.map((p, i) => (
        <Text key={`${p.id}:${p.name}`}>
          {i > 0 ? ', ' : ''}
          {p.id ? (
            <Link href={link(String(p.id), p.name)} aria-label={t(named, { name: p.name })}
              style={{ color: colors.text, textDecorationLine: 'underline', textDecorationColor: colors.textDim } as object}>
              {p.name}
            </Link>
          ) : p.name}
        </Text>
      ))}
    </Text>
  );
}

/** "Collections": those the title is in (GET /Items/{id}/Collections), each to its page. */
function CollectionsRow({ item, refresh }: { item: BaseItem; refresh: number }) {
  const { poster } = useCardSizes();
  const { collections } = useListFeatures();
  const of = useAsync((signal) => (collections && collectable(item) ? collectionsApi.of(jellyfin, item.Id, signal).then((r) => r.Items) : Promise.resolve([])), [item.Id, refresh, collections]);
  if (!of.data?.length) return null;
  return (
    <Row title={t('lists.collections.partOf')}>
      {of.data.map((c) => <PosterCard key={c.Id} item={c} href={itemHref(c.Id)} width={poster} image={posterImage(c)} subtitle={c.ChildCount ? t('lists.titles', { count: c.ChildCount }) : null} />)}
    </Row>
  );
}

/** "Similaires": titles like this one in the member's libraries (a film, a series). */
function SimilarRow({ item }: { item: BaseItem }) {
  const { poster } = useCardSizes();
  const items = useSimilarTitles(item);
  if (!items.length) return null;
  return (
    <Row title={t('title.sections.similar')}>
      {items.map((i) => <PosterCard key={i.Id} item={i} href={itemHref(i.Id)} width={poster} image={posterImage(i)} subtitle={i.ProductionYear ? String(i.ProductionYear) : null} />)}
    </Row>
  );
}

export function LibraryTitle({ page, season, refresh, onChanged, onRetrySeasons }: {
  page: LibraryPage;
  /** The season to open on (a link to a season leads to its series' page). */
  season?: string | null;
  /** Bumped when the episodes must load again (back from the player). */
  refresh: number;
  /** Something changed on the server (seen, not seen): the page loads again. */
  onChanged(): void;
  onRetrySeasons(): void;
}) {
  const { item, nextUp, seasons } = page;
  const links = useBrickTitleLinks(librarySource(item));
  const width = useContentWidth();
  const crowd = useLibraryCrowd(item);
  const shelf = useMovieShelf(item.Type === 'Movie' ? crowd.title : null);
  const claims = useClaimFlow();
  const [changed, setChanged] = useState(0);
  const name = item.Name ?? '';
  const series = item.Type === 'Series';
  const changedHere = () => { setChanged((n) => n + 1); onChanged(); };
  const claim = crowd.claim(null);
  const blocked = claim && !crowd.owns(claim) && crowd.quotaFull;
  // The chosen season's administration (its "…", as jellyfin-web's season menu): the season and the dialog open.
  const { session } = useSession();
  const offlineAllowed = useOfflineAllowed();
  const notify = useTitleNotice();
  const [seasonAdmin, setSeasonAdmin] = useState<{ season: BaseItem; dialog: AdminDialog } | null>(null);

  const episode = item.Type === 'Episode';
  const sagas = useSagas();
  const nature = useItemNature(item.Id);
  const part = partOf(item, sagas);
  const saga = series ? sagaOf(item, sagas) : null;
  const eyebrow = part && item.SeriesId
    ? <SagaLink id={item.SeriesId} saga={item.SeriesName ?? ''} text={t('title.saga.partOf', { n: part.part.Number, saga: item.SeriesName ?? '' })} />
    : episode && item.SeriesId && item.SeriesName
      ? <SeriesLink id={item.SeriesId} name={item.SeriesName} logo={uri(logoImage(item), 320)} />
      : nature ? <Eyebrow>{t(nature.kind)}</Eyebrow>
        : item.Type === 'Movie' || series
          ? <Eyebrow>{t(saga ? 'title.kind.saga' : series ? 'title.kind.series' : shelf ? `title.kind.${shelf}` : 'title.kind.movie')}</Eyebrow> : null;

  return (
    <>
      <TitleHero
        name={name}
        backdrop={uri(backdropImage(item), width, 85)}
        posters={[uri(posterImage(item), shapeBox(posterShape(item, posterImage(item)), 260).width)].filter((u): u is string => u !== null)}
        posterShape={posterShape(item, posterImage(item))}
        // An episode's logo is its series': it goes above, as the way back to the series.
        logo={episode ? null : uri(logoImage(item), 520)}
        eyebrow={eyebrow}
        facts={libraryFacts(item, {
          seasons: seasonCount(Array.isArray(seasons) ? seasons : null), reviews: crowd.reviews?.data, part: part?.part.Number, films: saga?.Parts.length,
        })}
        genres={item.Genres}
        overview={item.Overview}
        links={<ExternalLinkPills trailer={shownAs(item) ? null : trailerUrl(item.RemoteTrailers?.[0]?.Url)} more={links} {...libraryLinks(item)} />}
        actions={<LibraryActions page={page} crowd={crowd} claims={claims} onChanged={changedHere} />}
        notes={blocked ? <ActionNote tone="alert">{t('member.claim.blocked')}</ActionNote> : null}
      />
      {series && !saga && crowd.title?.mediaType === 'tv' ? <LibrarySeasons crowd={crowd} seriesId={item.Id} tmdbId={crowd.title.tmdbId} /> : null}
      {saga ? <SagaFilms saga={saga} refresh={refresh + changed} /> : null}
      {series && !saga && seasons === 'error' ? (
        <TitleSection title={t('title.sections.episodes')}>
          <ErrorBox message={t('member.common.unavailable')} onRetry={onRetrySeasons} />
        </TitleSection>
      ) : null}
      {series && !saga && Array.isArray(seasons) && seasons.length ? (
        <TitleSection title={t('title.sections.episodes')}>
          <SeriesEpisodes series={item} seasons={seasons} initial={season} nextUp={nextUp} refresh={refresh + changed}
            seasonMenu={(season, close) => {
              // A series shown as another show: its season's number is not that show's, and the hero offers the whole of it.
              const target = season.IndexNumber != null && !shownAs(item) ? crowd.claim(season.IndexNumber) : null;
              const claimable = target && !(crowd.owns(target) && !claims.isDone(target));
              const done = target ? claims.isDone(target) : false;
              const managed = adminEntries(season, session?.user.isAdmin === true);
              if (!claimable && !managed.length && !offlineAllowed) return null;
              return (
                <>
                  {offlineAllowed ? (
                    <MenuItem icon="download-outline" label={t('offline.season')}
                      onPress={() => { close(); void downloadSeason(item, season, notify); }} />
                  ) : null}
                  {offlineAllowed && (claimable || managed.length) ? <MenuDivider /> : null}
                  {claimable ? (
                    <MenuItem icon={done ? 'checkmark-circle' : 'library-outline'}
                      label={done ? t('title.actions.claimDone') : t('member.claim.addSeason', { n: season.IndexNumber! })}
                      hint={!done && crowd.quotaFull ? t('member.claim.blocked') : null} disabled={done || crowd.quotaFull}
                      onPress={() => { close(); claims.open(target!); }} />
                  ) : null}
                  {claimable && managed.length ? <MenuDivider /> : null}
                  {managed.map((a) => <MenuItem key={a.key} icon={a.icon} label={a.label} onPress={() => { close(); setSeasonAdmin({ season, dialog: a.key }); }} />)}
                </>
              );
            }} />
          {seasonAdmin ? (
            <AdminDialogs item={seasonAdmin.season} title={`${name} · ${seasonAdmin.season.Name ?? ''}`} dialog={seasonAdmin.dialog} onClose={() => setSeasonAdmin(null)}
              onDone={(text) => { notify(text); changedHere(); }} />
          ) : null}
        </TitleSection>
      ) : null}
      <LibraryCast item={item} />
      <CollectionsRow item={item} refresh={changed} />
      <SimilarRow item={item} />
      {crowd.reviews && crowd.title ? (
        <ReviewsView reviews={crowd.reviews} mediaType={crowd.title.mediaType} tmdbId={crowd.title.tmdbId} title={name} />
      ) : null}
      <InfoGrid entries={libraryInfo(item)} value={(e) => (e.people ? <PersonLinks people={e.people} /> : undefined)} />
      {claims.dialog}
    </>
  );
}
