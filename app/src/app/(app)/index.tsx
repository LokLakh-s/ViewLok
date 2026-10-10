// Home: the member's sections, in the member's order, without those they hid
// ("Personnaliser l'accueil", /home-layout; lib/homeLayout.ts). By default, as always:
//   Reprendre       GET /UserItems/Resume  (stopped midway)
//   À suivre        GET /Shows/NextUp      (next episode of the series being watched)
//   Ajouts récents  GET /Items/Latest      (one row per video library)
//   Bibliothèques   GET /UserViews
// "J'aime" when the member turns it on (their liked films and series, a different handful each visit, "Tout voir"
// leading to the page; asked 15/10/2026), and the JellyCrowd rows a member turned on (À voir, Tendances, Les plus demandés, Pour
// toi, Mes demandes en cours, Sorties de la semaine), while the catalogue is visible to
// them (ui/home/JellyCrowdRows.tsx). A hidden section is not asked for. One failing call
// leaves its row out; only a home with nothing at all says so.
//
// "Reprendre" and "À suivre" leave out what the
// member removed, and each of their cards has "Retirer…" (lib/jellycrowd/continueWatching.ts).

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { GuideBanner } from '@/ui/guide/GuideBanner';
import { normalize, homeSections, sectionAvailable, shownSections, type HomeLayout, type HomeSection } from '@/lib/homeLayout';
import { friendsApi } from '@/lib/friends';
import { jellycrowd } from '@/lib/jellycrowd';
import { continueWatchingApi, MAX_EXTRA, withoutHidden, type HiddenResumeEntry } from '@/lib/jellycrowd/continueWatching';
import { cardState } from '@/lib/jellycrowd/status';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useNav } from '@/ui/nav/NavState';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { api, errorMessage, jellyfin } from '@/lib/jellyfin';
import { isVideoLibrary, likedQuery, NEXT_UP_WINDOW_DAYS } from '@/lib/jellyfin/api';
import type { BaseItem } from '@/lib/jellyfin/types';
import { homeNextUp } from '@/lib/lastWatched';
import { landscapeImage, libraryImage, posterImage } from '@/lib/jellyfin/urls';
import { itemHref, libraryHref } from '@/lib/routes';
import { useAsync } from '@/lib/useAsync';
import { useHomeLayout } from '@/lib/useHomeLayout';
import { useOnReturn } from '@/lib/useOnReturn';
import { PosterCard, WideCard, type CardAction } from '@/ui/Cards';
import { FadeAway } from '@/ui/FadeAway';
import { HomeEditor } from '@/ui/home/HomeEditor';
import { JellyCrowdHomeRow } from '@/ui/home/JellyCrowdRows';
import { SaveFailedNote } from '@/ui/home/SaveFailedNote';
import { sectionTitle } from '@/ui/home/sections';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { cardText } from '@/ui/itemText';
import { latestWithSagas, partCardsQuery } from '@/lib/sagaGrid';
import { idKey, loadSagas, sagaOf, sagasNow } from '@/lib/sagas';
import { Body, ErrorBox, IconButton, Loading } from '@/ui/kit';
import { useCardSizes, useGutter, useNavFrame } from '@/ui/layout';
import { LinkBox } from '@/ui/LinkBox';
import { Row, type RowAction } from '@/ui/Row';
import { colors, font, radius, space } from '@/ui/theme';
import { Toast, type ToastMessage } from '@/ui/Toast';

const ROW_LIMIT = 16;
const HOME_LAYOUT_HREF = '/home-layout' as Href;
/** The home in edit mode (the pencil, 26/10/2026: ui/home/HomeEditor.tsx). */
export const HOME_EDIT_HREF = '/?edit=1' as Href;
const LIKED_HREF = '/liked' as Href;

interface Home {
  resume: BaseItem[];
  nextUp: BaseItem[];
  libraries: BaseItem[];
  /** Every section the member can arrange (their video libraries known). */
  sections: HomeSection[];
  /** "J'aime" (asked only when shown). */
  liked: BaseItem[];
  /** « Tes amis regardent » (ViewLok's server, asked only when shown): each card and who watched it. */
  friends: { item: BaseItem; names: string[] }[];
  /** "Ajouts récents" of the libraries shown, by library id. */
  latest: Map<string, BaseItem[]>;
  /** What the member removed from "Reprendre" and "À suivre". */
  hidden: HiddenResumeEntry[] | null;
}

async function loadHome(signal: AbortSignal, saved: HomeLayout | null): Promise<Home> {
  const hidden = new Set(saved?.hidden ?? []);
  const failures: unknown[] = [];
  let asked = 0;
  const settle = <T,>(p: Promise<T>, fallback: T) => {
    asked++;
    return p.catch((e: unknown) => { failures.push(e); return fallback; });
  };
  const empty = { Items: [] as BaseItem[] };
  // The rows ask for more, as JellyCrowd's filter did, to stay full once the removed titles are left out.
  const rowLimit = ROW_LIMIT + MAX_EXTRA;
  const [resume, nextUp, views, me, removed] = await Promise.all([
    hidden.has('resume') ? empty : settle(api.resume(jellyfin, rowLimit, signal), empty),
    // « À suivre »: after the episode last watched of each series (lib/lastWatched.ts).
    hidden.has('nextUp') ? empty : settle(homeNextUp(jellyfin, rowLimit, Date.now(), NEXT_UP_WINDOW_DAYS, signal).then((Items) => ({ Items })), empty),
    settle(api.views(jellyfin, signal), empty),
    settle(api.me(jellyfin, signal), null),
    continueWatchingApi.hidden(jellycrowd, signal).catch(() => [] as HiddenResumeEntry[]),
    // The sagas of films (lib/sagas.ts): known before the rows are made.
    loadSagas(),
  ]);
  if (failures.length === asked) throw failures[0];
  const libraries = views.Items.filter(isVideoLibrary);
  // Libraries the member left out of "latest" in their Jellyfin settings stay out, until shown here.
  const excluded = new Set(me?.Configuration?.LatestItemsExcludes ?? []);
  const sections = homeSections(libraries.map((l) => ({ id: l.Id, name: l.Name ?? '', excluded: excluded.has(l.Id) })));
  const shownNow = shownSections(normalize(saved, sections), sections);
  const latestShown = shownNow.flatMap((s) => (s.kind === 'latest' ? [s.library.id] : []));
  // A saga's parts are films (lib/sagaGrid.ts): its series leaves the rows, its parts join the films' newest.
  const sagas = sagasNow();
  const sagaParts = sagas.filmsLibraryId && latestShown.some((id) => idKey(id) === sagas.filmsLibraryId) && sagas.byPart.size
    ? settle(api.items(jellyfin, partCardsQuery(sagas), signal), empty).then((r) => r.Items)
    : Promise.resolve([] as BaseItem[]);
  const [latest, liked, friends, parts] = await Promise.all([
    Promise.all(latestShown.map(async (id) => [id, await settle(api.latest(jellyfin, id, ROW_LIMIT, signal), [])] as const)).then((rows) => new Map(rows)),
    shownNow.some((s) => s.kind === 'liked') ? settle(api.items(jellyfin, likedQuery(['Movie', 'Series'], ROW_LIMIT, 'random'), signal), empty).then((r) => r.Items) : [],
    shownNow.some((s) => s.kind === 'friends') ? friendsWatching(signal) : [],
    sagaParts,
  ]);
  for (const [id, items] of latest) latest.set(id, latestWithSagas(items, id, parts, sagas, ROW_LIMIT));
  return {
    resume: resume.Items, nextUp: nextUp.Items, libraries, sections, latest, liked: liked.filter((i) => !sagaOf(i, sagas)), friends, hidden: removed,
  };
}

/** « Tes amis regardent »: the titles from ViewLok's server, their cards from Jellyfin (those the member may see). */
async function friendsWatching(signal: AbortSignal): Promise<Home['friends']> {
  try {
    const watched = await friendsApi.watching(jellycrowd, signal);
    if (!watched.length) return [];
    const cards = new Map((await api.cardsByIds(jellyfin, watched.map((w) => w.ItemId), signal)).Items.map((i) => [i.Id, i]));
    return watched.flatMap((w) => {
      const item = cards.get(w.ItemId);
      return item ? [{ item, names: w.Friends }] : [];
    });
  } catch {
    // A row that fails is left out, as every row of the home.
    return [];
  }
}

function WideRow({ title, items, actionsFor, leaveWhenPlayed = false }: {
  title: string;
  items: BaseItem[];
  actionsFor?: (item: BaseItem) => CardAction[];
  /** Reprendre: a card marked seen fades away and leaves the row (ui/FadeAway.tsx). */
  leaveWhenPlayed?: boolean;
}) {
  const { wide } = useCardSizes();
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const shown = items.filter((item) => !gone.has(item.Id));
  if (!shown.length) return null;
  const mark = (id: string, played: boolean) => setLeaving((s) => {
    const next = new Set(s);
    if (played) next.add(id);
    else next.delete(id);
    return next;
  });
  return (
    <Row title={title}>
      {shown.map((item) => {
        const text = cardText(item);
        const card = (
          <WideCard key={item.Id} item={item} href={itemHref(item.Id)} width={wide} image={landscapeImage(item)} title={text.title} subtitle={text.subtitle}
            actions={actionsFor?.(item)} onPlayed={leaveWhenPlayed ? (played) => mark(item.Id, played) : undefined} />
        );
        if (!leaveWhenPlayed) return card;
        return (
          <FadeAway key={item.Id} leaving={leaving.has(item.Id)} onGone={() => setGone((s) => new Set(s).add(item.Id))}>{card}</FadeAway>
        );
      })}
    </Row>
  );
}

/** The entry ViewLok's server keeps for a removal (ContinueWatchingController.Hide): an episode removes its show. */
function removalOf(item: BaseItem): HiddenResumeEntry {
  const seriesId = item.Type === 'Episode' ? item.SeriesId ?? null : item.Type === 'Series' ? item.Id : null;
  const title = item.Type === 'Episode' && item.SeriesName ? item.SeriesName : item.Name ?? '';
  return { ItemId: item.Id, SeriesId: seriesId, Title: title, HiddenAtUtc: new Date().toISOString() };
}

function PosterRow({ title, items, action }: { title: string; items: BaseItem[]; action?: RowAction }) {
  const { poster } = useCardSizes();
  if (!items.length) return null;
  return (
    <Row title={title} action={action}>
      {items.map((item) => {
        const text = cardText(item);
        return <PosterCard key={item.Id} item={item} href={itemHref(item.Id)} width={poster} image={posterImage(item)} title={text.title} subtitle={text.subtitle} />;
      })}
    </Row>
  );
}

/** « Tes amis regardent »: the poster, then who watched it. */
function FriendsRow({ title, entries }: { title: string; entries: Home['friends'] }) {
  const { poster } = useCardSizes();
  if (!entries.length) return null;
  return (
    <Row title={title}>
      {entries.map(({ item, names }) => (
        <PosterCard key={item.Id} item={item} href={itemHref(item.Id)} width={poster} image={posterImage(item)} title={cardText(item).title}
          subtitle={t('browse.home.friendsWho', { names: names.join(', ') })} />
      ))}
    </Row>
  );
}

function LibrariesRow({ title, libraries }: { title: string; libraries: BaseItem[] }) {
  const { wide } = useCardSizes();
  if (!libraries.length) return null;
  return (
    <Row title={title}>
      {libraries.map((library) => (
        <WideCard key={library.Id} item={library} href={libraryHref(library.Id)} width={wide} image={libraryImage(library)} title={library.Name ?? ''} />
      ))}
    </Row>
  );
}

/** The discreet way to the editor, at the bottom (as a music app's home). */
function CustomizeLink() {
  return (
    <LinkBox href={HOME_LAYOUT_HREF} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start',
      paddingVertical: space.xs, paddingHorizontal: space.sm, marginLeft: -space.sm, borderRadius: radius.sm }}
      hoverStyle={{ backgroundColor: colors.surface }}>
      {({ hovered }) => (
        <>
          <Ionicons name="options-outline" size={18} color={hovered ? colors.text : colors.textDim} />
          <Text style={{ color: hovered ? colors.text : colors.textDim, fontSize: font.small }}>{t('homeLayout.open')}</Text>
        </>
      )}
    </LinkBox>
  );
}

/** Every section hidden: say so, and lead to the editor. */
function EmptyHome() {
  return (
    <View style={{ padding: space.xl, gap: space.md, alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.lg,
      borderWidth: 1, borderColor: colors.border, maxWidth: 560 }}>
      <Ionicons name="grid-outline" size={28} color={colors.accent} />
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '700' }}>{t('homeLayout.empty.title')}</Text>
      <Body dim>{t('homeLayout.empty.body')}</Body>
      <ButtonLink href={HOME_LAYOUT_HREF} icon="options-outline" title={t('homeLayout.empty.action')} label={t('homeLayout.empty.action')} />
    </View>
  );
}

export default function HomeScreen() {
  const gutter = useGutter();
  const router = useRouter();
  const editing = useLocalSearchParams<{ edit?: string }>().edit === '1';
  // With the sidebar, the pencil is the home's own (on a phone it is in the header: ui/nav/PhoneBars.tsx).
  const sidebar = useNavFrame().left > 0;
  const layout = useHomeLayout();
  const { access } = useCatalogAccess();
  // « Tes amis regardent » shows with friends only.
  const rowsAccess = { ...access, friends: useNav().rights.viewing === true };
  // Asked again when the hidden sections change (a hidden one is not asked for).
  const hiddenKey = layout.ready ? JSON.stringify([...(layout.saved?.hidden ?? [])].sort()) : null;
  const home = useAsync((signal) => (layout.ready ? loadHome(signal, layout.saved) : Promise.resolve(null)), [hiddenKey]);

  const data = home.data ?? null;
  // The removals as the member changed them since the home was loaded.
  const [removed, setRemoved] = useState<HiddenResumeEntry[] | null>(null);
  useEffect(() => setRemoved(null), [data]);
  const hidden = removed ?? data?.hidden ?? null;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const dismissToast = useCallback(() => setToast(null), []);
  const say = useCallback((text: string, tone: ToastMessage['tone'], action?: ToastMessage['action']) =>
    setToast({ text, tone, id: ++toastId.current, action }), []);
  const hide = useCallback(async (item: BaseItem) => {
    if (!data?.hidden) return;
    const entry = removalOf(item);
    const before = removed ?? data.hidden;
    setRemoved([entry, ...before]);
    try {
      await continueWatchingApi.hide(jellycrowd, item.Id);
      say(t('browse.home.hidden', { title: entry.Title }), 'ok', {
        label: t('browse.home.undo'),
        onPress: () => {
          setRemoved(before);
          void continueWatchingApi.unhide(jellycrowd, item.Id).then(() => home.reload(), () => say(t('browse.home.hideFailed'), 'error'));
        },
      });
    } catch {
      setRemoved(before);
      say(t('browse.home.hideFailed'), 'error');
    }
  }, [data, removed, say, home]);
  const actionsFor = useCallback((item: BaseItem): CardAction[] =>
    (hidden ? [{ icon: 'eye-off-outline', label: t('browse.home.hide'), onPress: () => void hide(item) }] : []), [hidden, hide]);
  const fitted = data ? normalize(layout.saved, data.sections) : null;
  const shown = data && fitted ? shownSections(fitted, data.sections).filter((s) => sectionAvailable(s, rowsAccess)) : [];
  const jellycrowdShown = shown.some((s) => s.kind === 'jellycrowd');
  // The member's requests: what the catalogue cards say, and "Mes demandes en cours".
  const mine = useMyRequests(access.kind === 'visible' && shown.some((s) => s.kind === 'jellycrowd' && s.row !== 'releases'));
  const stateOf = useCallback(
    (item: CatalogItem) => (access.kind === 'visible' ? cardState(item, mine.index, access.scope) : ({ kind: 'none' } as const)),
    [access, mine.index],
  );
  // Back from the player or another page: "Reprendre", "À suivre", the requests have changed.
  const [refresh, setRefresh] = useState(0);
  useOnReturn(() => {
    home.reload();
    mine.reload();
    setRefresh((n) => n + 1);
  });

  if (!data || !fitted) {
    return home.error
      ? <View style={{ padding: gutter }}><ErrorBox message={errorMessage(home.error)} onRetry={home.reload} /></View>
      : <Loading />;
  }
  const { latest, libraries, liked } = data;
  const resume = hidden ? withoutHidden(data.resume, hidden, ROW_LIMIT) : data.resume;
  const nextUp = hidden ? withoutHidden(data.nextUp, hidden, ROW_LIMIT) : data.nextUp;

  const block = (s: HomeSection) => {
    const title = sectionTitle(s);
    switch (s.kind) {
      case 'resume': return <WideRow key={s.id} title={title} items={resume} actionsFor={actionsFor} leaveWhenPlayed />;
      case 'nextUp': return <WideRow key={s.id} title={title} items={nextUp} actionsFor={actionsFor} />;
      case 'latest': return <PosterRow key={s.id} title={title} items={latest.get(s.library.id) ?? []} />;
      case 'libraries': return <LibrariesRow key={s.id} title={title} libraries={libraries} />;
      case 'friends': return <FriendsRow key={s.id} title={title} entries={data.friends} />;
      case 'liked':
        return <PosterRow key={s.id} title={title} items={liked}
          action={{ title: t('homeLayout.rows.seeAll'), label: t('homeLayout.rows.seeAllOf', { title }), onPress: () => router.push(LIKED_HREF) }} />;
      case 'jellycrowd':
        return <JellyCrowdHomeRow key={s.id} row={s.row} title={title} stateOf={stateOf} mine={{ requests: mine.requests, loaded: mine.loaded }} refresh={refresh} />;
    }
  };

  // Something to draw in the sections shown? (The JellyCrowd rows decide for themselves.)
  const filled = (s: HomeSection) => {
    switch (s.kind) {
      case 'resume': return resume.length > 0;
      case 'nextUp': return nextUp.length > 0;
      case 'latest': return (latest.get(s.library.id)?.length ?? 0) > 0;
      case 'libraries': return libraries.length > 0;
      case 'friends': return data.friends.length > 0;
      case 'liked': return liked.length > 0;
      case 'jellycrowd': return true;
    }
  };
  const allHidden = shown.length === 0;
  const nothing = !allHidden && !jellycrowdShown && !shown.some(filled);

  if (editing) {
    return (
      <ScrollView contentContainerStyle={{ paddingVertical: space.xl }}>
        <HomeEditor sections={data.sections} layout={fitted} access={rowsAccess} gutter={gutter} onSave={layout.save}
          onDone={() => router.replace('/' as Href)} />
      </ScrollView>
    );
  }
  return (
    <>
      <ScrollView contentContainerStyle={{ paddingVertical: space.xl, gap: space.xxl }}>
        {sidebar ? (
          <View style={{ position: 'absolute', top: space.sm, right: gutter - space.sm, zIndex: 1 }}>
            <IconButton icon="pencil" label={t('homeLayout.edit.pencil')} onPress={() => router.push(HOME_EDIT_HREF)} />
          </View>
        ) : null}
        <GuideBanner gutter={gutter} />
        {allHidden ? <View style={{ paddingHorizontal: gutter }}><EmptyHome /></View> : shown.map(block)}
        {nothing && <View style={{ paddingHorizontal: gutter }}><Body dim>{t('browse.home.empty')}</Body></View>}
        {!allHidden && (
          <View style={{ paddingHorizontal: gutter, gap: space.sm }}>
            <SaveFailedNote />
            <CustomizeLink />
          </View>
        )}
      </ScrollView>
      <Toast message={toast} onDismiss={dismissToast} dismissLabel={t('browse.home.dismiss')} />
    </>
  );
}
