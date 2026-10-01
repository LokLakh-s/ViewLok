// "Mes médias": the member's requests and what they own in the library, one page since 22/10/2026 (« Mes demandes »
// joined it, asked: "unifier les vues Mes médias et Mes demandes"; its address, /requests, leads here). In this
// order (26/10/2026: « Dans ta bibliothèque » first): one discreet band with the storage quota and the member's settings
// (how long their media are kept, the next season asked for them; opened on demand), « Dans ta bibliothèque » (GET
// Quota/MyMedia: the requests once available, with their size), then « Pas encore arrivées » (the requests on their way:
// ui/jellycrowd/member/InProgress.tsx; the denied ones folded beneath). Each section folds, open by default, the choice
// kept on the member's account (lib/foldedSections.ts). A title is in one place only: it leaves « Pas encore arrivées »
// for the library when it comes. The requests are asked again every few seconds
// while on screen; when they change (one came, one was cancelled), the library and the quota are asked again too.
//
// The library as JellyCrowd's page (Web/mymedia.js), in a music app's look: one row per film or series (its seasons and
// episodes open beneath it), the size, who else owns it, an expiry or a deletion under way; "Conserver (renouveler)"
// before an expiry (not while over the quota; a season or a series too, on ViewLok's server), "Demander la suppression"
// of a film, a season or a series (after a confirmation), "Conserver" while a deletion waits. A filter (Tout / Films /
// Séries) and an order (size, the default, to free space; expiry; title) stay in the address. The bricks' sections
// (bricks/types.ts, MyMediaSection: the audiobooks), last. A brick's media (a brick's videos, added for the member to
// Documentaires or Humoristes, since 15/11/2026, as films: "il devra agir comme un film") are among « Dans ta
// bibliothèque »: the server lists them with the rest, under ids of the brick's (`<brick>:<id>`), acted on through its
// routes (bricks/types.ts, BrickMedia). Its second tab: « J'aime » (/liked, moved here on 21/10/2026). ?focus=<request id>
// (a notification of the bell) puts that request's card or row forward:
// outlined, and scrolled to once the page is there.

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Platform, Text, View, type ScrollView } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { rowTitle } from '@/lib/jellycrowd/labels';
import { buildMediaTree, keepLabel, myMediaApi, quotaOver, type KeepChoiceDto, type KeepDto, type KeepKind, type MediaUsageDto } from '@/lib/jellycrowd/myMedia';
import {
  filterCounts, filterNodes, MEDIA_FILTERS, MEDIA_SORTS, nodeOfRequest, parseMediaFilter, parseMediaSort, quotaSummary, sortNodes, type MediaFilter, type MediaSort,
} from '@/lib/jellycrowd/myMediaView';
import { bulkFailures, claimPayload, requestActionsApi, rowActions } from '@/lib/jellycrowd/requestActions';
import { buildRequestRows, splitRequestRows, type RequestRow } from '@/lib/jellycrowd/requests';
import { discoverHref } from '@/lib/jellycrowd/routes';
import type { CatalogMediaType, DownloadStatusDto, RequestRecord } from '@/lib/jellycrowd/types';
import { useCatalogAccess, useJellyCrowdSettings } from '@/lib/jellycrowd/useAccess';
import { useQuota } from '@/lib/jellycrowd/useQuota';
import { useFolded } from '@/lib/foldedSections';
import { isAbort } from '@/lib/jellyfin/client';
import { Appear } from '@/ui/Appear';
import { Columns } from '@/ui/Columns';
import { ButtonLink } from '@/ui/jellycrowd/ButtonLink';
import { AutoSeasonToggle, useAutoSeason } from '@/ui/jellycrowd/member/AutoSeason';
import { Confirm } from '@/ui/jellycrowd/member/Confirm';
import { InProgress, SectionHead } from '@/ui/jellycrowd/member/InProgress';
import { RowsSkeleton, TitleRow, type MediaAction, type RowContext } from '@/ui/jellycrowd/member/MediaRows';
import { MemberPage } from '@/ui/jellycrowd/member/Page';
import { MyMediaTabs } from '@/ui/jellycrowd/member/MyMediaTabs';
import { QuotaCard, QuotaCardSkeleton } from '@/ui/jellycrowd/member/QuotaViews';
import { ErrorBox, type PressState } from '@/ui/kit';
import { useWide } from '@/ui/layout';
import { Menu, MenuItem, useMenu } from '@/ui/Menu';
import { brickMediaOf, bricks } from '@/bricks/installed';
import { Segmented } from '@/ui/Segmented';
import { Toast, type ToastMessage } from '@/ui/Toast';
import { colors, font, radius, space } from '@/ui/theme';

/** The member's titles; `reload` resolves once the new list shows (a row stays busy until then). */
function useMyMedia() {
  const [media, setMedia] = useState<MediaUsageDto[] | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const inFlight = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const list = await myMediaApi.list(jellycrowd, controller.signal);
      if (controller.signal.aborted) return;
      setMedia(list);
      setError(null);
    } catch (e) {
      if (!controller.signal.aborted && !isAbort(e)) setError(e);
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => inFlight.current?.abort();
  }, [reload]);
  return { media, error, reload };
}

/** How often the requests and their downloads are asked again while the page shows. */
const POLL_MS = 5000;

/** What a change of the requests changes in the library or the quota: one in or out, its status, a deletion asked. */
const listSignature = (requests: readonly RequestRecord[]) =>
  requests.map((r) => `${r.Id}:${r.Status}:${r.DeletionRequestedAt ? 1 : 0}`).join('|');

/**
 * The member's requests and their downloads, again every POLL_MS while focused and visible; `onChanged` when the list
 * changes from one answer to the next (the library and the quota are asked again: Web/requests.js, tick).
 */
function useMyRequests(onChanged: () => void) {
  const [data, setData] = useState<{ requests: RequestRecord[]; statuses: DownloadStatusDto[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const inFlight = useRef<AbortController | null>(null);
  const signature = useRef<string | null>(null);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const [requests, statuses] = await Promise.all([
        jellycrowdApi.mine(jellycrowd, controller.signal),
        jellycrowdApi.downloadStatus(jellycrowd, controller.signal).catch((e: unknown) => { if (isAbort(e)) throw e; return [] as DownloadStatusDto[]; }),
      ]);
      if (controller.signal.aborted) return;
      const next = listSignature(requests);
      if (signature.current !== null && signature.current !== next) changed.current();
      signature.current = next;
      setData({ requests, statuses });
      setError(null);
    } catch (e) {
      if (!controller.signal.aborted && !isAbort(e)) setError(e);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => {
      if (Platform.OS === 'web' && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void load();
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      inFlight.current?.abort();
    };
  }, [load]));

  return { data, error, reload: load };
}

const SORT_ICON = { size: 'server-outline', expiry: 'hourglass-outline', title: 'text-outline' } as const;

/** A medium's deletion asked or taken back: a request's, or a brick's medium's (`<brick>:<id>`, its own routes). */
const askDeletion = (id: string) => brickMediaOf(id)?.requestDeletion(id) ?? requestActionsApi.requestDeletion(jellycrowd, id);
/** The deletion's warning: a brick's own when every medium is its. */
const confirmTextOf = (ids: readonly string[]): Key => {
  const media = brickMediaOf(ids[0] ?? '');
  return (media?.confirmText && ids.every((id) => brickMediaOf(id) === media) ? media.confirmText : 'member.myMedia.confirmText');
};
const keepMedium = (id: string) => brickMediaOf(id)?.cancelDeletion(id) ?? requestActionsApi.cancelDeletion(jellycrowd, id);
/** What the bricks say of their media's time, after « Garder mes films »'s hint. */
const KEEP_HINTS = bricks.flatMap((b) => (b.media?.keepHint ? [b.media.keepHint] : []));

/** A medium's time renewed: a request's, or a brick's medium's. */
const renewMedium = (id: string) => brickMediaOf(id)?.renew(id) ?? requestActionsApi.renew(jellycrowd, id);

/** The order, behind a small button (an icon alone on a phone); its choices in a menu. */
function SortButton({ sort, onChange, compact }: { sort: MediaSort; onChange(s: MediaSort): void; compact: boolean }) {
  const menu = useMenu();
  const label = t('member.myMedia.sortButton', { sort: t(`member.myMedia.sorts.${sort}`) });
  return (
    <>
      <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" aria-expanded={menu.open} onPress={menu.show}
        style={({ hovered, pressed }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: compact ? 0 : space.md, width: compact ? 44 : undefined,
          justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
          backgroundColor: hovered || pressed ? colors.surfaceHigh : colors.surface,
        })}>
        <Ionicons name="swap-vertical" size={16} color={colors.textDim} />
        {compact ? null : (
          <>
            <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{t(`member.myMedia.sorts.${sort}`)}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.textDim} />
          </>
        )}
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={t('member.myMedia.sortBy')} title={t('member.myMedia.sortBy')} onClose={menu.hide}>
        {MEDIA_SORTS.map((s) => (
          <MenuItem key={s} icon={SORT_ICON[s]} label={t(`member.myMedia.sorts.${s}`)} hint={t(`member.myMedia.sortHints.${s}`)} selected={s === sort}
            onPress={() => { menu.hide(); onChange(s); }} />
        ))}
      </Menu>
    </>
  );
}

/** "Garder mes médias": the member's time and its choices; null while unknown, or not theirs to choose. */
function useKeep() {
  const [keep, setKeep] = useState<KeepDto | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    myMediaApi.keep(jellycrowd, controller.signal).then(setKeep, () => undefined);
    return () => controller.abort();
  }, []);
  return { keep: keep?.CanChoose || keep?.Series?.CanChoose ? keep : null, setKeep };
}

/** "Garder mes films : 30 jours" (or the series'): its choices in a menu, the general one marked (11/12/2026: one per kind). */
function KeepControl({ kind, choice, onKeep, onChanged }: {
  kind: KeepKind; choice: KeepChoiceDto; onKeep(next: KeepDto): void; onChanged(text: string): void;
}) {
  const menu = useMenu();
  const [busy, setBusy] = useState(false);
  const choose = async (days: number) => {
    menu.hide();
    setBusy(true);
    try {
      const next = await myMediaApi.setKeep(jellycrowd, days === choice.Default ? null : days, kind);
      onKeep(next);
      const now = kind === 'tv' ? next.Series?.Days ?? days : next.Days;
      onChanged(t(`member.myMedia.keepTime.done.${kind}`, { time: keepLabel(now) }));
    } catch {
      onChanged('');
    }
    setBusy(false);
  };
  const label = t(`member.myMedia.keepTime.button.${kind}`, { time: keepLabel(choice.Days) });
  const title = t(`member.myMedia.keepTime.menu.${kind}`);
  return (
    <>
      <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={label} aria-haspopup="menu" aria-expanded={menu.open} aria-busy={busy}
        disabled={busy} onPress={menu.show}
        style={({ hovered, pressed }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1,
          borderColor: colors.border, backgroundColor: hovered || pressed ? colors.surfaceHigh : colors.bg, opacity: busy ? 0.6 : 1,
        })}>
        <Ionicons name={kind === 'tv' ? 'tv-outline' : 'film-outline'} size={16} color={colors.textDim} />
        <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '600' }}>{label}</Text>
        <Ionicons name="chevron-down" size={14} color={colors.textDim} />
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={title} title={title} onClose={menu.hide}>
        {choice.Choices.map((days) => (
          <MenuItem key={days} icon="time-outline" label={keepLabel(days)} hint={days === choice.Default ? t('member.myMedia.keepTime.general') : undefined} selected={days === choice.Days}
            onPress={() => void choose(days)} />
        ))}
      </Menu>
    </>
  );
}

/** The settings' one line: "Films 30 jours, séries 45 jours" (the films alone from an older gateway). */
function keepSummary(keep: KeepDto): string {
  if (!keep.Series?.CanChoose) return t('member.myMedia.settingsSummary.keepMovie', { time: keepLabel(keep.Days) });
  if (!keep.CanChoose) return t('member.myMedia.settingsSummary.keepTv', { time: keepLabel(keep.Series.Days) });
  return t('member.myMedia.settingsSummary.keep', { movie: keepLabel(keep.Days), tv: keepLabel(keep.Series.Days) });
}

/** « Garder mes médias »: the films' time and the series' side by side (one under the other on a phone), and what they do. */
function KeepControls({ keep, onKeep, onChanged }: { keep: KeepDto; onKeep(next: KeepDto): void; onChanged(text: string): void }) {
  return (
    <View role="group" aria-label={t('member.myMedia.keepTime.label')} style={{ gap: space.xs, alignItems: 'flex-start' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {keep.CanChoose ? <KeepControl kind="movie" choice={keep} onKeep={onKeep} onChanged={onChanged} /> : null}
        {keep.Series?.CanChoose ? <KeepControl kind="tv" choice={keep.Series} onKeep={onKeep} onChanged={onChanged} /> : null}
      </View>
      <Text style={{ color: colors.textDim, fontSize: font.small - 1, lineHeight: 17 }}>{[t('member.myMedia.keepTime.hint'), ...KEEP_HINTS.map((hint) => t(hint))].join(' ')}</Text>
    </View>
  );
}

/** Nothing yet: what will show here, and where to find something; `waiting`: requests on their way, the library empty. */
function EmptyState({ filtered, waiting = false, onShowAll }: { filtered: Exclude<MediaFilter, 'all'> | null; waiting?: boolean; onShowAll(): void }) {
  const text = filtered ? t(`member.myMedia.emptyFiltered.${filtered}`) : t(waiting ? 'member.myMedia.emptyWaiting' : 'member.myMedia.empty');
  return (
    <Appear>
      <View role="group" aria-label={text} style={{ alignItems: 'center', gap: space.md, paddingVertical: waiting ? space.xl : space.xxl, paddingHorizontal: space.lg,
        borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={filtered === 'tv' ? 'tv-outline' : filtered === 'movie' ? 'film-outline' : waiting ? 'hourglass-outline' : 'library-outline'} size={28} color={colors.accent} />
        </View>
        <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22, textAlign: 'center', maxWidth: 420 }}>{text}</Text>
        {filtered ? (
          <Pressable accessibilityRole="button" onPress={onShowAll}
            style={({ hovered }: PressState) => ({ paddingVertical: space.sm, paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: hovered ? colors.border : colors.surfaceHigh })}>
            <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('member.myMedia.showAll')}</Text>
          </Pressable>
        ) : waiting ? null : (
          <View style={{ alignItems: 'center' }}>
            <ButtonLink href={discoverHref()} icon="compass-outline" title={t('catalog.nav.discover')} />
          </View>
        )}
      </View>
    </Appear>
  );
}

/**
 * The top of the page: the quota, and beside it the member's settings when they have any, as tall. On a phone the
 * settings go under it, folded to one line (what they are) so that « En cours » stays near: opened by a touch.
 */
function TopBand({ quota, tree, nowMs, ready, keep, auto, onChanged }: {
  quota: ReturnType<typeof useQuota>['quota'];
  tree: ReturnType<typeof buildMediaTree>;
  nowMs: number;
  ready: boolean;
  keep: ReturnType<typeof useKeep>;
  auto: ReturnType<typeof useAutoSeason>;
  onChanged(text: string): void;
}) {
  // One discreet band (asked 26/10/2026: the quota is already in the sidebar, the settings can be quieter): the quota on
  // one line, and « Réglages » with what they are, opened on demand.
  const [open, setOpen] = useState(false);
  const settings = keep.keep !== null || auto.state !== null;
  const title = t('member.myMedia.sections.settings');
  const summary = [
    keep.keep ? keepSummary(keep.keep) : null,
    auto.state ? t(auto.state.Enabled ? 'member.myMedia.settingsSummary.autoOn' : 'member.myMedia.settingsSummary.autoOff') : null,
  ].filter(Boolean).join(' · ');
  if (quota === undefined || !ready) return <QuotaCardSkeleton />;
  if (!quota && !settings) return null;
  return (
    <Appear>
      <View style={{ gap: space.md, padding: space.md, paddingHorizontal: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.sm }}>
          {quota ? <View style={{ flexGrow: 1, flexBasis: 280, minWidth: 0 }}><QuotaCard quota={quota} nodes={tree} nowMs={nowMs} compact /></View> : <View style={{ flex: 1 }} />}
          {settings ? (
            <Pressable role="button" aria-expanded={open} aria-label={`${title} : ${summary}`} onPress={() => setOpen((o) => !o)}
              style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36, paddingHorizontal: space.sm,
                borderRadius: radius.sm, backgroundColor: hovered || open ? colors.surfaceHigh : 'transparent', flexShrink: 1 })}>
              <Ionicons name="options-outline" size={16} color={colors.textDim} />
              <Text numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small, flexShrink: 1 }}>{summary || title}</Text>
              <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>
        {open && settings ? (
          <Appear>
            <View role="region" aria-label={title} style={{ gap: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
              {keep.keep ? <KeepControls keep={keep.keep} onKeep={keep.setKeep} onChanged={onChanged} /> : null}
              {keep.keep && auto.state ? <View style={{ height: 1, backgroundColor: colors.border }} /> : null}
              <View style={{ marginHorizontal: -space.xs }}><AutoSeasonToggle auto={auto} /></View>
            </View>
          </Appear>
        ) : null}
      </View>
    </Appear>
  );
}

function MediaList({ child, scrollRef, contentRef }: { child: boolean; scrollRef: RefObject<ScrollView | null>; contentRef: RefObject<View | null> }) {
  const wide = useWide();
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string; sort?: string; focus?: string }>();
  const filter = parseMediaFilter(params.type);
  const sort = parseMediaSort(params.sort);
  const { media, error, reload } = useMyMedia();
  // The app's one quota (also the avatar's ring), fresh for this page.
  const { quota, refresh: refreshQuota } = useQuota(true, 5_000);
  // A request came, or left: the library and the quota change too.
  const requests = useMyRequests(() => {
    void reload();
    void refreshQuota();
  });
  const settings = useJellyCrowdSettings();
  const allowRetry = settings?.allowRetry === true;
  const keep = useKeep();
  const auto = useAutoSeason(!child);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Extract<MediaAction, { kind: 'delete' }> | null>(null);
  const [cancelling, setCancelling] = useState<RequestRow | null>(null);
  const [deniedOpen, setDeniedOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const say = useCallback((text: string, tone: ToastMessage['tone']) => setToast({ text, tone, id: ++toastId.current }), []);
  const dismiss = useCallback(() => setToast(null), []);

  // What changed is shown once the list, the requests and the quota are asked again.
  const settle = useCallback(async () => {
    await Promise.all([reload(), requests.reload(), refreshQuota()]);
    setBusyKey(null);
  }, [reload, requests.reload, refreshQuota]);

  const act = useCallback((a: MediaAction) => {
    if (a.kind === 'delete') {
      setConfirm(a);
      return;
    }
    setBusyKey(a.key);
    setToast(null);
    const call = a.kind === 'keep'
      ? Promise.all(a.ids.map(keepMedium))
      : a.item && brickMediaOf(a.item.RequestId)
        ? brickMediaOf(a.item.RequestId)!.renew(a.item.RequestId)
        : a.item
        ? requestActionsApi.claim(jellycrowd, claimPayload({ mediaType: a.item.MediaType as CatalogMediaType, tmdbId: a.item.TmdbId, title: a.item.Title, season: null, posterPath: a.item.PosterPath }))
        // A season or a series: each of its ownerships (ViewLok's server, 22/10/2026).
        : Promise.all(a.ids.map(renewMedium));
    call.then(
      () => say(t(a.kind === 'keep' ? 'member.myMedia.done.kept' : 'member.myMedia.done.renewed', { title: a.title }), 'ok'),
      (e: unknown) => {
        const status = e instanceof JellyCrowdError ? e.status : 0;
        say(a.kind === 'keep' && status === 409 ? t('member.myMedia.tooLate') : a.kind === 'renew' && status === 422 ? t('member.myMedia.renewBlocked') : t('member.common.failed'), 'error');
      },
    ).finally(() => void settle());
  }, [say, settle]);

  const requestDeletion = async () => {
    if (!confirm) return;
    const target = confirm;
    setBusyKey(target.key);
    setToast(null);
    const results = await Promise.all(target.ids.map((id) => askDeletion(id).then(() => true, () => false)));
    setConfirm(null);
    if (results.some((ok) => !ok)) say(t('member.common.failed'), 'error');
    else say(t('member.myMedia.done.deletionRequested', { title: target.title }), 'ok');
    await settle();
  };

  // A request's action on each of its requests (a season's card acts on all of them), then everything again.
  const runRequest = async (row: RequestRow, kind: 'cancel' | 'retry') => {
    const targets = rowActions(row.requests, { allowRetry })[kind];
    setBusyKey(row.key);
    setToast(null);
    const results: boolean[] = [];
    for (const r of targets) {
      const call = kind === 'cancel' ? requestActionsApi.cancel : requestActionsApi.retry;
      results.push(await call(jellycrowd, r.Id).then(() => true, () => false));
    }
    const failures = bulkFailures(results);
    if (!failures) say(t(kind === 'cancel' ? 'member.requests.cancelled' : 'member.requests.retried'), 'ok');
    else if (results.length > 1) say(t('member.requests.bulkFailed', failures), 'error');
    else say(t('member.requests.failed'), 'error');
    setCancelling(null);
    await settle();
  };

  const tree = useMemo(() => (media ? buildMediaTree(media) : []), [media]);
  const counts = useMemo(() => filterCounts(tree), [tree]);
  const shown = useMemo(() => sortNodes(filterNodes(tree, filter), sort), [tree, filter, sort]);
  // "Bloqué" and "scheduled" depend on the time: computed at each refresh.
  const rows = useMemo(() => (requests.data ? buildRequestRows(requests.data.requests, requests.data.statuses, Date.now()) : []), [requests.data]);
  const { progress, denied } = useMemo(() => splitRequestRows(rows), [rows]);
  const summary = quota ? quotaSummary(quota) : null;
  const [libraryFolded, foldLibrary] = useFolded('myMedia:library');
  const ctx: RowContext = {
    nowMs: Date.now(), wide, quota: summary, over: quotaOver(quota), busyKey, locked: busyKey !== null || confirm !== null || cancelling !== null, act,
  };

  // The request a notification led to: its card (« En cours », « Refusées » opened) or its title in the library.
  const focus = params.focus ?? null;
  const focusedRow = focus ? rows.find((row) => row.requests.some((r) => r.Id === focus)) ?? null : null;
  const focusedKey = focusedRow && (progress.includes(focusedRow) || denied.includes(focusedRow)) ? focusedRow.key : nodeOfRequest(tree, focus);
  const focusedRef = useRef<View>(null);
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (focusedRow && denied.includes(focusedRow)) setDeniedOpen(true);
  }, [focusedRow, denied]);
  useEffect(() => {
    if (!focusedKey || scrolledTo.current === focus) return;
    // Once laid out (a fold opened, the rows drawn).
    const timer = setTimeout(() => {
      const row = focusedRef.current;
      if (!row) return;
      scrolledTo.current = focus;
      if (Platform.OS === 'web') {
        (row as unknown as { scrollIntoView?(o: object): void }).scrollIntoView?.({ block: 'center' });
        return;
      }
      if (contentRef.current) {
        row.measureLayout(contentRef.current, (_x, y) => scrollRef.current?.scrollTo({ y: Math.max(0, y - space.xl * 3), animated: true }), () => {});
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [focusedKey, focus, deniedOpen, contentRef, scrollRef]);

  const nothing = media?.length === 0 && requests.data !== null && !progress.length && !denied.length;
  const onSettings = (text: string) => {
    if (!text) return say(t('member.common.failed'), 'error');
    say(text, 'ok');
    void reload();
  };

  if (!media && error) return <ErrorBox message={catalogErrorMessage(error)} onRetry={() => void reload()} />;
  return (
    <View style={{ gap: space.xl }}>
      <TopBand quota={quota} tree={tree} nowMs={ctx.nowMs} ready={!!media} keep={keep} auto={auto} onChanged={onSettings} />
      {requests.error && !requests.data ? <ErrorBox message={catalogErrorMessage(requests.error)} onRetry={() => void requests.reload()} /> : null}
      {nothing ? <EmptyState filtered={null} onShowAll={() => {}} /> : (
        <>
          <View style={{ gap: space.md }}>
            <SectionHead title={t('member.myMedia.sections.library')} count={tree.length || undefined} folded={libraryFolded} onFold={foldLibrary}>
              {tree.length ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexGrow: wide ? 0 : 1 }}>
                  <View style={{ flex: wide ? undefined : 1 }}>
                    <Segmented label={t('member.myMedia.filter')} value={filter} stretch={!wide}
                      options={MEDIA_FILTERS.map((f) => {
                        const label = t(`member.myMedia.filters.${f}`);
                        return { value: f, label, count: counts[f], a11y: t('member.myMedia.filterCount', { label, count: counts[f] }) };
                      })}
                      onChange={(f) => router.setParams({ type: f === 'all' ? undefined : f })} />
                  </View>
                  <SortButton sort={sort} compact={!wide} onChange={(s) => router.setParams({ sort: s === 'size' ? undefined : s })} />
                </View>
              ) : null}
            </SectionHead>
            {libraryFolded ? null : !media ? <RowsSkeleton wide={wide} label={t('member.myMedia.loading')} /> : tree.length === 0 ? (
              <EmptyState filtered={null} waiting onShowAll={() => {}} />
            ) : shown.length ? (
              // Side by side as the room allows (asked 02/10/2026).
              <Columns role="list" label={t('member.myMedia.list')} min={620} max={4} gap={space.xl} rowGap={2} style={{ marginHorizontal: -space.sm }}>
                {shown.map((node, i) => (
                  <TitleRow key={node.key} node={node} ctx={ctx} index={i} focused={node.key === focusedKey} rowRef={node.key === focusedKey ? focusedRef : undefined} />
                ))}
              </Columns>
            ) : (
              <EmptyState filtered={filter === 'all' ? null : filter} onShowAll={() => router.setParams({ type: undefined })} />
            )}
          </View>
          <InProgress progress={progress} denied={denied} actionsOf={(row) => rowActions(row.requests, { allowRetry })} busyKey={busyKey} locked={ctx.locked}
            focusedKey={focusedKey} focusedRef={focusedRef} deniedOpen={deniedOpen} onToggleDenied={() => setDeniedOpen((o) => !o)}
            onCancel={setCancelling} onRetry={(row) => void runRequest(row, 'retry')} />
        </>
      )}
      {bricks.map(({ name, MyMediaSection }) => (MyMediaSection ? (
        <MyMediaSection key={name} onChanged={(text, ok) => {
          say(text, ok ? 'ok' : 'error');
          void refreshQuota();
        }} />
      ) : null))}
      {confirm && (
        <Confirm title={t('member.myMedia.confirmTitle')} confirm={t('member.myMedia.requestDeletion')}
          text={t(confirmTextOf(confirm.ids), { title: confirm.title })}
          busy={busyKey === confirm.key} onConfirm={() => void requestDeletion()} onCancel={() => setConfirm(null)} />
      )}
      {cancelling && (
        <Confirm title={t('member.requests.cancelTitle')} text={t('member.requests.cancelText', { title: rowTitle(cancelling) })}
          confirm={t('member.requests.cancelConfirm')} cancel={t('member.requests.keep')} busy={busyKey === cancelling.key}
          onConfirm={() => void runRequest(cancelling, 'cancel')} onCancel={() => setCancelling(null)} />
      )}
      <Toast message={toast} onDismiss={dismiss} dismissLabel={t('member.myMedia.dismiss')} />
    </View>
  );
}

export default function MyMediaScreen() {
  const { access, retry } = useCatalogAccess();
  const scrollRef = useRef<ScrollView>(null);
  const contentRef = useRef<View>(null);
  return (
    <MemberPage title={t('member.myMedia.title')} tabs={<MyMediaTabs current="owned" />} intro={t('member.myMedia.intro')} access={access} retry={retry}
      links={[{ href: discoverHref(), title: t('catalog.nav.discover'), icon: 'compass-outline' }]} scrollRef={scrollRef} contentRef={contentRef}>
      {access.kind === 'visible' ? <MediaList child={access.isChild === true} scrollRef={scrollRef} contentRef={contentRef} /> : null}
    </MemberPage>
  );
}
