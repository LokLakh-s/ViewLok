// The sections of a catalogue title's page (/discover/[mediaType]/[tmdbId]), in order, in
// the layout every title page shares (ui/title/). Each is a component of the page's
// context (./context.ts); more sections (polls…) are added to TITLE_SECTIONS, and more
// actions to TITLE_ACTIONS, without touching the page.
//
//   hero        backdrop (else the poster), the kind, the title, release date, runtime (a
//               series: seasons and an episode's runtime), TMDB's rating and the members'
//               average, genres, summary (A-61, A-62, A-64); then the actions: "Regarder"
//               (in the library) or "Demander", or the member's request; "Demander des
//               saisons", "À voir", « J'aime » (any title, asked 15/10/2026: lib/likes.ts), "Ajouter à
//               mes médias" (a film in the library); "…":
//               "Signaler un problème", TMDB, IMDb, an administrator's "Demander au nom de"
//   seasons     a series: each season in the library, in part, asked for, not out yet or to request, with
//               "Demander" opening the dialog on it (../SeasonsOverview.tsx; asked 07/10/2026)
//   cast        the billed cast, each opening their filmography (./people.tsx)
//   collection  the other films of its saga
//   related     TMDB's titles of the same kind
//   reviews     the members' reviews (when the admin turned them on; never for a child); an
//               administrator hides or deletes them here (A-126)
//   info        the details: credits (each name a filmography), date, runtime, original
//               title, TMDB and IMDb; for an administrator, who asked for the title (A-71)
//
// What they read and do goes through lib/titleData.ts (and the page's context), never an
// API client of their own.

import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useBrickTitleLinks } from '@/bricks/installed';
import { t } from '@/i18n';
import { itemHref } from '@/lib/routes';
import { requesterCount, requestScopeTag, type MediaAdminRequestDto } from '@/lib/jellycrowd/catalogExtras';
import { formatDate } from '@/lib/jellycrowd/format';
import { backdropUrl } from '@/lib/jellycrowd/images';
import { imdbTitleUrl, tmdbTitleUrl } from '@/lib/jellycrowd/links';
import { posterSources } from '@/lib/jellycrowd/poster';
import { quotaFull } from '@/lib/jellycrowd/quota';
import { ownsScope, type ClaimTarget } from '@/lib/jellycrowd/requestActions';
import { myMediaHref } from '@/lib/jellycrowd/routes';
import { seasonLines } from '@/lib/jellycrowd/seasons';
import { normalizeStatus, statusLabel } from '@/lib/jellycrowd/status';
import { isoDay } from '@/lib/jellycrowd/calendar';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useWatchlist } from '@/lib/jellycrowd/useWatchlist';
import { useLikes } from '@/lib/likes';
import { catalogActions, catalogFacts, catalogInfo } from '@/lib/title';
import { useRelatedTitles, useSagaTitles, useTitleRequesters } from '@/lib/titleData';
import { ReportDialog } from '../member/ReportDialog';
import { ReviewsView } from '../member/Reviews';
import { LikeToggle } from '../member/LikeToggle';
import { FriendsOnTitle, RecommendAction } from '../../friends/TitleFriends';
import { WatchlistToggle } from '../member/WatchlistToggle';
import { useCardSizes, useContentWidth } from '../../layout';
import { LinkBox } from '../../LinkBox';
import { MenuDivider, MenuItem } from '../../Menu';
import { Row } from '../../Row';
import { colors, font, radius, space } from '../../theme';
import { ActionIcon, ActionNote, ActionRow, MoreActions, PrimaryPill, SecondaryPill } from '../../title/Actions';
import { ClaimAction, useClaimFlow } from '../../title/Claim';
import { Eyebrow, TitleHero } from '../../title/Hero';
import { ExternalLinkPills, InfoGrid, trailerUrl } from '../../title/Sections';
import { StatusPill, statusText } from '../Badges';
import { CatalogCard, kindLabel } from '../CatalogCard';
import { SeasonsOverview } from '../SeasonsOverview';
import type { TitleAction, TitleContext, TitleSection } from './context';
import { REQUEST_FOR_CHILD } from '../../kids/RequestForChild';
import { Cast, PeopleNames } from './people';
import { imagePixelRatio } from '@/lib/uiScale';
import { catalogSource } from '@/lib/titleLinks';

/**
 * More actions on a title, from elsewhere (./context.ts, TitleAction): their round buttons
 * after the row's own, their entries at the end of "…": "Demander pour …" of a parent (ui/kids).
 */
export const TITLE_ACTIONS: TitleAction[] = [REQUEST_FOR_CHILD];

/** What the title lets this member do (lib/title.ts, catalogActions; a child requests nothing: its star is its wish list). */
const actionsOf = (ctx: TitleContext) => catalogActions({
  item: ctx.item, mediaType: ctx.mediaType, scope: ctx.scope, mineForTitle: ctx.mineForTitle, quotaFull: quotaFull(ctx.quota),
});

/** "Ajouter à mes médias" for a film already in the library (catalog.js: films only). */
const claimOf = (ctx: TitleContext): ClaimTarget | null => (actionsOf(ctx).claim
  ? { mediaType: 'movie', tmdbId: ctx.item.TmdbId, title: ctx.item.Title, season: null, posterPath: ctx.item.PosterPath, releaseDate: ctx.item.ReleaseDate }
  : null);

/** The action row of the hero. */
export function Actions({ ctx }: { ctx: TitleContext }) {
  const { item } = ctx;
  const a = actionsOf(ctx);
  // The list as it is now (another device may have changed it): asked again on this page.
  const watchlist = useWatchlist(true, 0);
  const likes = useLikes(true, 0);
  const claims = useClaimFlow(ctx.refresh);
  const [reporting, setReporting] = useState(false);
  const claim = claimOf(ctx);

  let primary = null;
  if (a.watch) primary = <PrimaryPill href={itemHref(a.watch)} label={t('catalog.title.watch')} />;
  else if (a.request === 'request') primary = <PrimaryPill icon="add" label={t('catalog.title.request')} disabled={a.requestBlocked} onPress={ctx.openRequest} />;
  else if (a.status) {
    // Requested already: where it is, leading to « Mes médias » (its « En cours »; « Mes demandes » before 22/10/2026).
    primary = (
      <SecondaryPill href={myMediaHref} icon="chevron-forward" label={t('catalog.title.seeMyRequests')}
        accessibilityLabel={`${statusText(a.status)} · ${t('catalog.title.seeMyRequests')}`}>
        <StatusPill status={a.status} />
      </SecondaryPill>
    );
  }
  return (
    <>
      <ActionRow primary={primary}>
        {a.request === 'requestSeasons' ? (
          <ActionIcon icon="add-circle-outline" label={t('catalog.title.requestSeasons')} disabled={a.requestBlocked} onPress={ctx.openRequest} />
        ) : null}
        <WatchlistToggle item={item} watchlist={watchlist} />
        <LikeToggle item={item} likes={likes} />
        {ctx.isChild ? null : (
          <RecommendAction title={{ MediaType: ctx.mediaType, TmdbId: item.TmdbId, Title: item.Title, PosterPath: item.PosterPath, ItemId: a.watch ?? null }} />
        )}
        {claim ? <ClaimAction target={claim} owned={ownsScope(ctx.mine, claim)} quotaFull={quotaFull(ctx.quota)} flow={claims} sayOwned /> : null}
        {TITLE_ACTIONS.map(({ id, Button }) => (Button ? <Button key={id} ctx={ctx} /> : null))}
        {/* A child: no report (its parents file them, decided 03/10/2026), nor anything else here. */}
        {ctx.isChild ? null : <MoreActions title={item.Title}>
          {(close) => (
            <>
              <MenuItem icon="warning-outline" label={t('member.report.button')} onPress={() => { close(); setReporting(true); }} />
              {ctx.isAdmin && a.request && !a.requestBlocked ? (
                <>
                  <MenuDivider />
                  <MenuItem icon="person-add-outline" label={t('title.actions.askFor')} onPress={() => { close(); ctx.openRequest(); }} />
                </>
              ) : null}
              {TITLE_ACTIONS.map(({ id, MenuItems }) => (MenuItems ? <MenuItems key={id} ctx={ctx} close={close} /> : null))}
            </>
          )}
        </MoreActions>}
      </ActionRow>
      {watchlist.failedFor(item) ? <ActionNote tone="alert">{t('member.watchlist.failed')}</ActionNote> : null}
      {likes.failedFor(item) ? <ActionNote tone="alert">{t('member.likes.failed')}</ActionNote> : null}
      {ctx.isChild ? null : <FriendsOnTitle mediaType={ctx.mediaType} tmdbId={item.TmdbId} />}
      {reporting ? <ReportDialog about={{ mediaType: ctx.mediaType, tmdbId: item.TmdbId, title: item.Title }} onClose={() => setReporting(false)} /> : null}
      {claims.dialog}
    </>
  );
}

/** Under the row: the member's request (when the pill is taken), why something is not offered. */
function ActionNotes({ ctx }: { ctx: TitleContext }) {
  const a = actionsOf(ctx);
  const claim = claimOf(ctx);
  const claimBlocked = claim !== null && quotaFull(ctx.quota) && !ownsScope(ctx.mine, claim);
  const status = a.status && (a.watch || a.request) ? a.status : null;
  // A child: its parents request for it, from its wish list (JellyCrowd 1.6, child_wish_hint).
  const wish = ctx.isChild && !a.watch;
  if (!status && !a.typeOff && !a.requestBlocked && !claimBlocked && !wish) return null;
  return (
    <View style={{ gap: space.sm }}>
      {wish ? <ActionNote>{t('kids.request.wishHint')}</ActionNote> : null}
      {status ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
          <StatusPill status={status} />
          <SeeMyRequests />
        </View>
      ) : null}
      {a.typeOff ? <ActionNote>{t('catalog.title.typeOff')}</ActionNote> : null}
      {a.requestBlocked ? <ActionNote tone="alert">{t('catalog.title.quotaFull')}</ActionNote> : null}
      {claimBlocked ? <ActionNote tone="alert">{t('member.claim.blocked')}</ActionNote> : null}
    </View>
  );
}

/** « Voir dans Mes médias », small, beside the request's state. */
function SeeMyRequests() {
  return (
    <LinkBox href={myMediaHref} style={{ paddingVertical: 4, paddingHorizontal: space.sm, borderRadius: radius.sm }} hoverStyle={{ backgroundColor: colors.surfaceHigh }}>
      <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{t('catalog.title.seeMyRequests')}</Text>
    </LinkBox>
  );
}

function Hero({ ctx }: { ctx: TitleContext }) {
  const { item, mediaType } = ctx;
  const links = useBrickTitleLinks(catalogSource(item, mediaType));
  const width = useContentWidth();
  const px = Math.round(width * imagePixelRatio());
  return (
    <TitleHero
      name={item.Title}
      backdrop={backdropUrl(item.BackdropPath, px)}
      posters={posterSources(item.PosterPath, item.JellyfinItemId, Math.round(220 * imagePixelRatio()))}
      // JellyCrowd gives no logo (Models/CatalogItem.cs): the title, in large letters.
      logo={null}
      eyebrow={<Eyebrow>{kindLabel(item.MediaType, item.Shelf)}</Eyebrow>}
      facts={catalogFacts(item, mediaType, { seasons: ctx.seasons?.length ?? null, reviews: ctx.reviews?.data })}
      genres={item.Genres}
      overview={item.Overview}
      // No summary from TMDB: said so, as JellyCrowd does (catalog.js, no_overview; A-64).
      noOverview={t('explore.title.noOverview')}
      // Under the summary (asked 02/10/2026): the trailer (ViewLok's server), TMDB, IMDb.
      links={<ExternalLinkPills trailer={trailerUrl(item.TrailerUrl)} more={links} tmdb={tmdbTitleUrl(mediaType, item.TmdbId)} imdb={imdbTitleUrl(item.ImdbId)} />}
      actions={<Actions ctx={ctx} />}
      notes={<ActionNotes ctx={ctx} />}
    />
  );
}

/** A series' seasons at a glance: what is there, what is left to request (asked 07/10/2026). */
function Seasons({ ctx }: { ctx: TitleContext }) {
  const a = actionsOf(ctx);
  const lines = useMemo(
    () => (ctx.seasons ? seasonLines(ctx.seasons, ctx.mineForTitle, ctx.item.TmdbId, isoDay(new Date())) : null),
    [ctx.seasons, ctx.mineForTitle, ctx.item.TmdbId],
  );
  if (ctx.mediaType !== 'tv') return null;
  return (
    <SeasonsOverview lines={lines} failed={ctx.seasonsFailed} onRetry={ctx.retrySeasons} blocked={a.requestBlocked}
      onRequest={a.request ? (n) => ctx.openRequest(undefined, n) : null} />
  );
}

/** The members' reviews: when the admin turned them on, never for a child account (the page asks them: ctx.reviews). */
function Reviews({ ctx }: { ctx: TitleContext }) {
  if (!ctx.reviews) return null;
  return <ReviewsView reviews={ctx.reviews} mediaType={ctx.mediaType} tmdbId={ctx.item.TmdbId} title={ctx.item.Title} moderate={ctx.isAdmin} />;
}

/** One request of the title: who (and which season or episode), its status, when. */
function RequestLine({ request }: { request: MediaAdminRequestDto }) {
  const scope = requestScopeTag(request);
  const who = [request.UserName || t('explore.adminRequests.unknown'), scope].filter(Boolean).join(' · ');
  const status = statusLabel({ Status: normalizeStatus(request.Status), HeldForQuota: false });
  return (
    <View role="listitem" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.xs,
      paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600', minWidth: 140 }}>{who}</Text>
      <StatusPill status={status} />
      {request.RequestedAt ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('explore.adminRequests.date', { date: formatDate(request.RequestedAt) })}</Text> : null}
    </View>
  );
}

/**
 * For an administrator: every request of this title, newest first, under "Demandé par N
 * membres" (catalog.js, appendAdminMediaInfo; GET Requests/Media/{type}/{tmdbId}; A-71), as
 * a card of the details. Nothing when nobody asked or the server does not answer, as there.
 */
function AdminRequests({ ctx }: { ctx: TitleContext }) {
  // Asked again when this member's own requests of the title change (one just sent).
  const requests = useTitleRequesters(ctx.mediaType, ctx.item.TmdbId, ctx.mineForTitle.length);
  if (!requests.length) return null;
  const title = t('explore.adminRequests.title', { count: requesterCount(requests) });
  return (
    <View role="region" aria-label={title}
      style={{ gap: space.xs, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: `${colors.gold}44`, maxWidth: 820 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space.md }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: colors.gold, fontSize: font.small }}>{t('explore.adminRequests.note')}</Text>
      </View>
      <View role="list" aria-label={t('explore.adminRequests.list')}>
        {requests.map((r, i) => <RequestLine key={`${r.UserName}:${r.Season ?? ''}:${r.Episode ?? ''}:${r.RequestedAt}:${i}`} request={r} />)}
      </View>
    </View>
  );
}

/** "Informations": the credits (filmographies), the date, the runtime, the original title, TMDB and IMDb; the admin's card. */
function Info({ ctx }: { ctx: TitleContext }) {
  const { item, mediaType } = ctx;
  return (
    <InfoGrid entries={catalogInfo(item, mediaType)}
      value={(e) => (e.people ? <PeopleNames ctx={ctx} people={e.people} /> : undefined)}
      after={ctx.isAdmin ? <AdminRequests ctx={ctx} /> : null} />
  );
}

/** A row of other titles (the title itself left out); nothing when there are none. */
function TitleRow({ ctx, title, titles }: { ctx: TitleContext; title: string; titles: readonly CatalogItem[] }) {
  const { poster } = useCardSizes();
  const items = titles.filter((i) => !(i.TmdbId === ctx.item.TmdbId && i.MediaType === ctx.item.MediaType));
  if (!items.length) return null;
  return (
    <Row title={title}>
      {items.map((item) => <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={ctx.stateOf(item)} />)}
    </Row>
  );
}

function Related({ ctx }: { ctx: TitleContext }) {
  return <TitleRow ctx={ctx} title={t('catalog.title.related')} titles={useRelatedTitles(ctx.mediaType, ctx.item.TmdbId)} />;
}

function Collection({ ctx }: { ctx: TitleContext }) {
  const titles = useSagaTitles(ctx.mediaType === 'movie' ? ctx.item.CollectionId : null);
  return <TitleRow ctx={ctx} title={t('catalog.title.collection')} titles={titles} />;
}

export const TITLE_SECTIONS: TitleSection[] = [
  { id: 'hero', Component: Hero },
  { id: 'seasons', Component: Seasons },
  { id: 'cast', Component: Cast },
  { id: 'collection', Component: Collection },
  { id: 'related', Component: Related },
  { id: 'reviews', Component: Reviews },
  { id: 'info', Component: Info },
];
