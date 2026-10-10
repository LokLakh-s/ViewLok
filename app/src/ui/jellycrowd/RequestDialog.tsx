// The request dialog of a catalogue title, as JellyCrowd's own detail popup does it
// (Web/catalog.js, openModal): the member's storage first, then
//   a film      "Demander ce film" ("ce documentaire", "ce spectacle" and the library it arrives in, for a film
//               filed in Documentaires or Humoristes: gateway/src/catalog/shelves.ts, 15/11/2026);
//   a series    "Demander la série entière" (whole-series requests allowed, not in the
//               library yet), then each season but the specials, still listed when the
//               series is in the library: "Demander la saison <n>" (season requests allowed;
//               a season still airing goes episode by episode) and its episodes, each
//               requestable (episode requests allowed).
// What the member already asked for (not denied) reads "Déjà demandé". A full quota
// disables every request, with the reason. Every answer of the server is said in words.
// Once something is sent, the navigation's quota is asked again (a request pre-charges it:
// Web/catalog.js, submitRequest).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import type { RequestScope } from '@/lib/jellycrowd/access';
import { batchFeedback, singleFeedback, type Feedback, type SendResult, type SendState } from '@/lib/jellycrowd/errors';
import { isoDay } from '@/lib/jellycrowd/calendar';
import { forUserPayload, requestActionsApi, sagaPlan } from '@/lib/jellycrowd/requestActions';
import { formatDate } from '@/lib/jellycrowd/format';
import { quotaFull } from '@/lib/jellycrowd/quota';
import { desiredAtValue, episodePayload, seasonRequestPlan, titlePayload } from '@/lib/jellycrowd/requests';
import { myMediaHref, titleHref } from '@/lib/jellycrowd/routes';
import { seasonLines } from '@/lib/jellycrowd/seasons';
import { movieRequest, requestedParts, statusLabel } from '@/lib/jellycrowd/status';
import type { CatalogItem, CreateRequestDto, Episode, RequestRecord, Season } from '@/lib/jellycrowd/types';
import { requestsChanged } from '@/lib/jellycrowd/useMine';
import { refreshQuota } from '@/lib/jellycrowd/useQuota';
import { jellyfin } from '@/lib/jellyfin';
import type { User } from '@/lib/jellyfin/types';
import { useSession } from '@/lib/session';
import { useAsync } from '@/lib/useAsync';
import { Button, IconButton, type IconName, type PressState } from '../kit';
import { useWide } from '../layout';
import { LinkBox } from '../LinkBox';
import { colors, font, radius, space } from '../theme';
import { statusText } from './Badges';
import { yearOf } from './CatalogCard';
import { DateField, SelectField } from './member/Fields';
import { kids } from '@/lib/kids';
import { useKidsProfile } from '@/lib/useKidsProfile';
import { QuotaMeter } from './Quota';
import { TmdbImage } from './TmdbImage';
import { useViewport } from '@/lib/uiScale';

type Phase = { phase: 'sending' } | { phase: 'done'; state: SendState };

/**
 * One request: the member's own; for an administrator acting on behalf of a member, through ForUser;
 * for a parent, their child's, through ForChild.
 */
const submit = (payload: CreateRequestDto, actAs: string | null = null, childId: string | null = null): Promise<SendResult> =>
  (childId ? requestActionsApi.forChild(jellycrowd, { ...payload, ChildId: childId })
    : actAs ? requestActionsApi.forUser(jellycrowd, forUserPayload(payload, actAs)) : jellycrowdApi.create(jellycrowd, payload))
    .then((record) => ({ ok: true as const, record }), (error: unknown) => ({ ok: false as const, error }));

const DONE_LOOK: Record<SendState, { label: () => string; icon: IconName; color: string }> = {
  requested: { label: () => t('catalog.dialog.requested'), icon: 'checkmark-circle', color: colors.accent },
  held: { label: () => t('catalog.dialog.held'), icon: 'pause-circle-outline', color: colors.gold },
  already: { label: () => t('catalog.dialog.alreadyRequested'), icon: 'checkmark-done', color: colors.textDim },
  failed: { label: () => t('catalog.dialog.failed'), icon: 'close-circle-outline', color: colors.danger },
};

/**
 * A request button: its action, "Envoi…" while it goes, then what came of it. Already
 * requested: a mark, no button. A failure leaves the button to try again.
 */
/**
 * How a button stands out: "primary", a film's (large, the accent); "accent", a season's (the accent, compact: asked
 * 20/10/2026, the seasons more visible than the whole series); "normal", an episode's; "quiet", the whole series'
 * (an outline: asked 20/10/2026, « pas aussi voyant »).
 */
type SendLook = 'primary' | 'accent' | 'normal' | 'quiet';

function SendButton({ title, label, phase, already, disabled, look = 'normal', onPress }: {
  title: string;
  /** Accessible name, when the title alone is ambiguous ("Demander" an episode). */
  label?: string;
  phase: Phase | undefined;
  already: boolean;
  disabled: boolean;
  look?: SendLook;
  onPress(): void;
}) {
  const primary = look === 'primary';
  const filled = primary || look === 'accent';
  // What this dialog sent wins over what the member's requests (reloaded meanwhile) say.
  const done = phase?.phase === 'done' && phase.state !== 'failed' ? phase.state : phase?.phase !== 'sending' && already ? 'already' : null;
  if (done) {
    const look = DONE_LOOK[done];
    return (
      <View role="status" accessibilityLabel={label ? `${label} : ${look.label()}` : undefined}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: space.sm }}>
        <Ionicons name={look.icon} size={16} color={look.color} />
        <Text style={{ color: look.color, fontSize: font.small, fontWeight: '700' }}>{look.label()}</Text>
      </View>
    );
  }
  const sending = phase?.phase === 'sending';
  const off = disabled || sending;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={off} aria-busy={sending}
      style={({ pressed, hovered }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start',
        paddingVertical: primary ? space.md : space.sm, paddingHorizontal: primary ? space.xl : space.md, borderRadius: radius.md,
        backgroundColor: filled ? colors.accent : look === 'quiet' ? (hovered && !off ? colors.surfaceHigh : 'transparent') : hovered && !off ? colors.border : colors.surfaceHigh,
        ...(look === 'quiet' ? { borderWidth: 1, borderColor: colors.border } : null),
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}>
      {sending ? <ActivityIndicator size="small" color={filled ? colors.accentText : colors.text} /> : null}
      <Text style={{ color: filled ? colors.accentText : look === 'quiet' ? colors.textDim : colors.text, fontSize: primary ? font.body : font.small,
        fontWeight: look === 'quiet' ? '600' : '700' }}>
        {sending ? t('catalog.dialog.sending') : title}
      </Text>
    </Pressable>
  );
}

function FeedbackBox({ feedback }: { feedback: Feedback | null }) {
  // Always there, so that a screen reader hears each new message (a live region).
  const tone = feedback?.tone ?? 'ok';
  const color = tone === 'error' ? colors.danger : tone === 'warn' ? colors.gold : colors.accent;
  return (
    <View aria-live="polite" role={tone === 'error' ? 'alert' : 'status'}>
      {feedback ? (
        <View style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: `${color}66`, backgroundColor: `${color}14` }}>
          <Ionicons name={tone === 'error' ? 'alert-circle' : tone === 'warn' ? 'information-circle' : 'checkmark-circle'} size={20} color={color} />
          <Text style={{ flex: 1, color: colors.text, fontSize: font.body, lineHeight: 21 }}>{feedback.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** "Disponible", small and green: what is in the library already (no button). */
function AvailableNote({ label }: { label?: string }) {
  return (
    <View role="status" accessibilityLabel={label ? `${label} : ${t('catalog.dialog.episodeAvailable')}` : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: space.sm }}>
      <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
      <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '700' }}>{t('catalog.dialog.episodeAvailable')}</Text>
    </View>
  );
}

function SeasonBlock({ item, season, scope, covered, coveredEpisode, full, phases, episodes, open, focused, onToggle, onSeason, onEpisode }: {
  item: CatalogItem;
  season: Season;
  /** Opened on this season (its tile's "Demander"): set apart. */
  focused: boolean;
  scope: RequestScope;
  covered: boolean;
  coveredEpisode(e: number): boolean;
  full: boolean;
  phases: Record<string, Phase>;
  episodes: Episode[] | 'loading' | 'error' | undefined;
  open: boolean;
  onToggle(): void;
  onSeason(): void;
  onEpisode(e: Episode): void;
}) {
  const n = season.SeasonNumber;
  const name = season.Name || t('catalog.dialog.season', { n });
  // What of it is in the library (ViewLok's server), as its tile on the page says (lib/jellycrowd/seasons.ts).
  const line = seasonLines([season], [], item.TmdbId, isoDay(new Date()))[0];
  const complete = line?.state === 'available';
  const there = line && line.present > 0 && !complete
    ? t('catalog.dialog.seasonPresent', { count: line.present, out: line.out ?? line.total ?? line.present })
    : null;
  const upcoming = line?.state === 'upcoming' && season.AirDate ? t('catalog.dialog.seasonAirsOn', { date: formatDate(season.AirDate) }) : null;
  // The season it opened on, brought into view (a browser; the dialog scrolls).
  const box = useRef<View>(null);
  useEffect(() => {
    if (focused) (box.current as unknown as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);
  return (
    <View ref={box} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: space.md, gap: space.sm,
      ...(focused ? { paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: `${colors.accent}77`, backgroundColor: `${colors.accent}0d` } : null) }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 140 }}>
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
          {season.EpisodeCount ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('catalog.dialog.episodeCount', { count: season.EpisodeCount })}</Text> : null}
          {there ? <Text style={{ color: colors.gold, fontSize: font.small }}>{there}</Text> : null}
          {upcoming ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{upcoming}</Text> : null}
        </View>
        {scope.allowEpisode && (
          <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={`${t(open ? 'catalog.dialog.hideEpisodes' : 'catalog.dialog.episodes')} · ${name}`}
            onPress={onToggle}
            style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: space.sm, paddingHorizontal: space.md,
              borderRadius: radius.md, backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
            <Text style={{ color: colors.textDim, fontSize: font.small, fontWeight: '600' }}>{t('catalog.dialog.episodes')}</Text>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textDim} />
          </Pressable>
        )}
        {complete ? <AvailableNote label={name} /> : scope.allowSeason && (
          <SendButton look="accent" title={t('catalog.dialog.requestSeason', { n })} label={t('catalog.dialog.requestSeason', { n })}
            phase={phases[`s:${n}`]} already={covered} disabled={full} onPress={onSeason} />
        )}
      </View>
      {open && (
        <View style={{ gap: space.xs, paddingLeft: space.md }}>
          {episodes === 'loading' || episodes === undefined ? <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start' }} /> : null}
          {episodes === 'error' ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('catalog.errors.unavailable')}</Text> : null}
          {Array.isArray(episodes) && !episodes.length ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('catalog.dialog.noEpisodes')}</Text> : null}
          {Array.isArray(episodes) && episodes.filter((e) => e.EpisodeNumber > 0).map((e) => {
            const label = [t('catalog.dialog.episodeLabel', { n: e.EpisodeNumber }), e.Name].filter(Boolean).join(' · ');
            return (
              <View key={e.EpisodeNumber} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 140 }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small }}>{label}</Text>
                  {e.AirDate ? <Text style={{ color: colors.textDim, fontSize: 12 }}>{formatDate(e.AirDate)}</Text> : null}
                </View>
                {e.Available ? <AvailableNote label={`${name} · ${label}`} /> : (
                  <SendButton title={t('catalog.dialog.requestEpisode')} label={`${t('catalog.dialog.requestEpisode')} · ${name} · ${label}`}
                    phase={phases[`e:${n}:${e.EpisodeNumber}`]} already={covered || coveredEpisode(e.EpisodeNumber)} disabled={full}
                    onPress={() => onEpisode(e)} />
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

/**
 * "Demander toute la saga" (a film of a TMDB collection, not in the library): first the
 * saga's films and what will be requested, then a confirmation, as JellyCrowd's popup
 * does (Web/catalog.js, renderSagaPreview). Refusals (already asked…) are skipped.
 */
function SagaRequest({ collectionId, current, actAs, onSent, onOpen }: {
  collectionId: number;
  /** The film whose page this is (not a link to itself). */
  current: number;
  actAs: string | null;
  onSent(): void;
  /** Another film of the saga is opened: the dialog closes first. */
  onOpen(): void;
}) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [result, setResult] = useState<string | null>(null);
  const parts = useAsync((signal) => (open ? jellycrowdApi.collection(jellycrowd, collectionId, catalogLocale(), signal) : Promise.resolve(null)), [open, collectionId]);
  const plan = parts.data ? sagaPlan(parts.data) : [];
  const send = async () => {
    setPhase('sending');
    let sent = 0;
    // One after the other, as the server takes a member's requests one at a time anyway.
    for (const payload of plan) if ((await submit(payload, actAs)).ok) sent++;
    setPhase('done');
    setResult(sent === plan.length ? t('member.requests.sagaDone', { count: sent }) : t('member.requests.sagaPartial', { sent, total: plan.length }));
    if (sent) onSent();
  };
  if (!open) {
    return <Button kind="secondary" icon="albums-outline" title={t('member.requests.saga')} onPress={() => setOpen(true)} />;
  }
  return (
    <View role="group" aria-label={t('member.requests.sagaTitle')} style={{ gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t('member.requests.sagaTitle')}</Text>
      {!parts.data && !parts.error ? <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start' }} /> : null}
      {parts.error ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('catalog.errors.unavailable')}</Text> : null}
      {(parts.data ?? []).map((p) => {
        const name = [p.Title, yearOf(p) ? `(${yearOf(p)})` : null].filter(Boolean).join(' ');
        return (
          <View key={p.TmdbId} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            {/* Each other film opens its own page (catalog.js, renderSagaPreview: N16; A-86). */}
            {p.TmdbId && p.TmdbId !== current ? (
              <LinkBox href={titleHref(p.MediaType || 'movie', p.TmdbId)} label={t('explore.saga.open', { title: p.Title })} onPress={onOpen} style={{ flex: 1, minWidth: 0 }}>
                {({ hovered }) => (
                  <Text numberOfLines={1} style={{ color: hovered ? colors.accent : colors.text, fontSize: font.small, textDecorationLine: 'underline',
                    textDecorationColor: hovered ? colors.accent : colors.textDim } as object}>{name}</Text>
                )}
              </LinkBox>
            ) : (
              <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.small }}>{name}</Text>
            )}
            <Text style={{ color: p.Available ? colors.accent : colors.textDim, fontSize: 12, fontWeight: '700' }}>
              {t(p.Available ? 'member.requests.sagaAvailable' : 'member.requests.sagaToRequest')}
            </Text>
          </View>
        );
      })}
      {parts.data && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.xs }}>
          {phase !== 'done' && <Button kind="secondary" title={t('member.common.cancel')} onPress={() => setOpen(false)} />}
          {phase !== 'done' && (
            <Button icon="albums-outline" busy={phase === 'sending'} disabled={!plan.length}
              title={plan.length ? t('member.requests.sagaConfirm', { count: plan.length }) : t('member.requests.sagaNothing')} onPress={() => void send()} />
          )}
        </View>
      )}
      {result ? <Text role="status" style={{ color: colors.accent, fontSize: font.body }}>{result}</Text> : null}
    </View>
  );
}

/** Jellyfin's accounts, for "Demander au nom de" (administrators only: GET /Users). */
function useMembers(enabled: boolean) {
  return useAsync((signal) => (enabled ? jellyfin.request<User[]>('GET', '/Users', { signal }).catch(() => [] as User[]) : Promise.resolve([] as User[])), [enabled]);
}

export function RequestDialog({ item, scope, mine, onClose, onRequested: onSent, isAdmin = false, initialFor, focusSeason }: {
  item: CatalogItem;
  scope: RequestScope;
  /** This member's requests: what is already asked for. */
  mine: readonly RequestRecord[];
  onClose(): void;
  /** Something was sent: the caller reloads what depends on it. */
  onRequested(): void;
  /** An administrator may request on behalf of a member (Requests/ForUser). */
  isAdmin?: boolean;
  /** A parent's child the request is for, chosen already ("Demander pour …" of "Mes enfants"). */
  initialFor?: string;
  /** A series: the season to open on, its episodes shown (its tile's "Demander", SeasonsOverview). */
  focusSeason?: number;
}) {
  const wide = useWide();
  const router = useRouter();
  const { height } = useViewport();
  const insets = useSafeAreaInsets();
  const edge = wide ? space.xl : 0;
  const { session } = useSession();
  const isTv = item.MediaType === 'tv';
  const quota = useAsync((signal) => jellycrowdApi.quota(jellycrowd, signal), []);
  const seasons = useAsync((signal) => (isTv ? jellycrowdApi.seasons(jellycrowd, item.TmdbId, catalogLocale(), signal) : Promise.resolve([] as Season[])), [isTv, item.TmdbId]);
  const members = useMembers(isAdmin);
  const [phases, setPhases] = useState<Record<string, Phase>>({});
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [openSeasons, setOpenSeasons] = useState<Set<number>>(() => new Set(focusSeason === undefined ? [] : [focusSeason]));
  const [episodes, setEpisodes] = useState<Record<number, Episode[] | 'loading' | 'error'>>({});
  const today = isoDay(new Date());
  const [desired, setDesired] = useState(today);
  const [actAs, setActAs] = useState('');
  // A parent requests for a child (Requests/ForChild): the children this title suits (lib/kids.ts).
  const kidsProfile = useKidsProfile();
  const eligibility = useAsync(
    () => (kidsProfile?.Children.length ? kids.eligibility(isTv ? 'tv' : 'movie', item.TmdbId).catch(() => null) : Promise.resolve(null)),
    [kidsProfile?.Children.length, item.TmdbId, isTv],
  );
  const suited = (eligibility.data?.Children ?? []).filter((c) => c.Eligible);
  const unsuited = (eligibility.data?.Children ?? []).filter((c) => !c.Eligible);
  const [forChild, setForChild] = useState(initialFor ?? '');
  const child = suited.find((c) => c.UserId === forChild) ?? null;

  const full = quotaFull(quota.data);
  // Something was sent: the caller reloads what depends on it, the navigation its quota, every card its state.
  const onRequested = () => {
    void refreshQuota();
    requestsChanged();
    onSent();
  };
  // What is already asked for: the member's own, not a child's (the server says so for the child: 409).
  const parts = requestedParts(child ? [] : mine, item.TmdbId);
  // A film asked for before this dialog opened (not the one it just sent).
  const film = isTv || phases.title || child ? null : movieRequest(mine, item.TmdbId);
  const setPhase = (key: string, p: Phase) => setPhases((all) => ({ ...all, [key]: p }));
  // On behalf of a member: no desired date (the server schedules it, Requests/ForUser).
  const onBehalf = child ? null : actAs || null;
  const childId = child?.UserId ?? null;
  const desiredAt = onBehalf ? null : desiredAtValue(desired, today);

  /** One request; a season's answer names it (two seasons' buttons sit close: Beforeigners, 15/11/2026). */
  const sendOne = async (key: string, payload: CreateRequestDto, season?: number) => {
    setPhase(key, { phase: 'sending' });
    setFeedback(null);
    const answer = singleFeedback(await submit(payload, onBehalf, childId));
    const fb = season === undefined ? answer : { ...answer, text: t('catalog.dialog.seasonSent', { n: season, message: answer.text }) };
    setPhase(key, { phase: 'done', state: fb.state });
    setFeedback(fb);
    if (fb.state !== 'failed') onRequested();
  };

  const loadEpisodes = async (n: number): Promise<Episode[] | null> => {
    const known = episodes[n];
    if (Array.isArray(known)) return known;
    setEpisodes((all) => ({ ...all, [n]: 'loading' }));
    try {
      const list = await jellycrowdApi.episodes(jellycrowd, item.TmdbId, n, catalogLocale());
      setEpisodes((all) => ({ ...all, [n]: list }));
      return list;
    } catch {
      setEpisodes((all) => ({ ...all, [n]: 'error' }));
      return null;
    }
  };

  // Opened on a season: its episodes at once.
  useEffect(() => {
    if (isTv && focusSeason !== undefined) void loadEpisodes(focusSeason);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSeason = (n: number) => {
    const open = !openSeasons.has(n);
    setOpenSeasons((s) => {
      const next = new Set(s);
      if (open) next.add(n); else next.delete(n);
      return next;
    });
    if (open) void loadEpisodes(n);
  };

  const sendSeason = async (n: number) => {
    const key = `s:${n}`;
    setPhase(key, { phase: 'sending' });
    setFeedback(null);
    // A season still airing goes episode by episode: its episodes (and their air dates) decide.
    const list = await loadEpisodes(n);
    const plan = seasonRequestPlan(item, n, list, { allowEpisode: scope.allowEpisode, nowMs: Date.now(), desiredAt });
    if (plan.length === 1) {
      await sendOne(key, plan[0]!, n);
      return;
    }
    const results: SendResult[] = [];
    // One after the other: the server takes them one at a time per member anyway.
    for (const payload of plan) {
      const r = await submit(payload, onBehalf, childId);
      results.push(r);
      setPhase(`e:${n}:${payload.Episode}`, { phase: 'done', state: singleFeedback(r).state });
    }
    const fb = batchFeedback(n, results);
    setPhase(key, { phase: 'done', state: fb.state });
    setFeedback(fb);
    if (fb.state !== 'failed') onRequested();
  };

  const listed = (seasons.data ?? []).filter((s) => s.SeasonNumber !== 0);
  const cardWidth = wide ? 640 : undefined;

  let body: ReactNode;
  if (!isTv) {
    body = film
      ? (
        <View style={{ gap: space.md }}>
          <Text style={{ color: colors.text, fontSize: font.body }}>{t('catalog.title.alreadyRequested', { status: statusText(statusLabel(film)).toLowerCase() })}</Text>
        </View>
      )
      : (
        <View style={{ gap: space.md }}>
          <SendButton look="primary" title={t(item.Shelf === 'documentary' ? 'catalog.dialog.requestDocumentary' : item.Shelf === 'standup' ? 'catalog.dialog.requestStandUp'
            : item.Shelf === 'short' ? 'catalog.dialog.requestShortFilm' : 'catalog.dialog.requestMovie')}
            phase={phases.title} already={false} disabled={full} onPress={() => sendOne('title', titlePayload(item, desiredAt))} />
          {/* Where it arrives (15/11/2026): a child's goes to the Enfants folder instead (gateway: rootFolderFor). */}
          {item.Shelf && !child ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(`catalog.dialog.arrivesIn.${item.Shelf}`)}</Text> : null}
          {item.CollectionId && !item.Available && !full && !child ? <SagaRequest collectionId={item.CollectionId} current={item.TmdbId} actAs={onBehalf} onSent={onRequested} onOpen={onClose} /> : null}
        </View>
      );
  } else {
    body = (
      <View style={{ gap: space.md }}>
        {scope.allowSeries && !item.Available && (
          <SendButton look="quiet" title={t('catalog.dialog.requestSeries')} phase={phases.title} already={parts.whole} disabled={full}
            onPress={() => sendOne('title', titlePayload(item, desiredAt))} />
        )}
        {(scope.allowSeason || scope.allowEpisode) && (
          <View role="group" aria-label={t('catalog.dialog.seasonsTitle')} style={{ gap: 0 }}>
            <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 2, fontWeight: '700', paddingBottom: space.sm }}>
              {t('catalog.dialog.seasonsTitle')}
            </Text>
            {seasons.error ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('catalog.dialog.loadFailed')}</Text> : null}
            {!seasons.data && !seasons.error ? <ActivityIndicator color={colors.accent} style={{ alignSelf: 'flex-start' }} /> : null}
            {seasons.data && !listed.length ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('catalog.dialog.noSeasons')}</Text> : null}
            {listed.map((season) => (
              <SeasonBlock key={season.SeasonNumber} item={item} season={season} scope={scope} full={full} phases={phases}
                covered={parts.whole || parts.seasons.has(season.SeasonNumber)}
                coveredEpisode={(e) => parts.episodes.has(`${season.SeasonNumber}:${e}`)}
                episodes={episodes[season.SeasonNumber]} open={openSeasons.has(season.SeasonNumber)} focused={season.SeasonNumber === focusSeason}
                onToggle={() => toggleSeason(season.SeasonNumber)} onSeason={() => void sendSeason(season.SeasonNumber)}
                onEpisode={(e) => void sendOne(`e:${season.SeasonNumber}:${e.EpisodeNumber}`, episodePayload(item, { ...e, SeasonNumber: season.SeasonNumber }))} />
            ))}
          </View>
        )}
      </View>
    );
  }

  const year = yearOf(item);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}
      {...({ 'aria-label': t('catalog.dialog.title', { title: item.Title }) } as object)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: wide ? 'center' : 'flex-end',
        paddingTop: edge + insets.top, paddingLeft: edge + insets.left, paddingRight: edge + insets.right, paddingBottom: wide ? edge + insets.bottom : 0 }}>
        {/* A click on the backdrop closes, as on any dialog. */}
        <Pressable accessible={false} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, cursor: 'default' } as object} />
        {/* Clear of the system's bars, as ui/jellycrowd/member/Modal.tsx. */}
        <View style={{ width: cardWidth ?? '100%', maxWidth: '100%', backgroundColor: colors.surface,
          maxHeight: wide ? height - 2 * edge - insets.top - insets.bottom : Math.min(height * 0.92, height - insets.top), paddingBottom: wide ? 0 : insets.bottom,
          borderRadius: radius.lg, borderBottomLeftRadius: wide ? radius.lg : 0, borderBottomRightRadius: wide ? radius.lg : 0,
          borderWidth: 1, borderColor: colors.border, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,0.6)' } as object}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <TmdbImage path={item.PosterPath} kind="poster" width={48} height={72} title={item.Title} rounded={6} jellyfinItemId={item.JellyfinItemId} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" numberOfLines={2} style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '800' }}>
                {t('catalog.dialog.title', { title: item.Title })}
              </Text>
              {year ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{year}</Text> : null}
            </View>
            <IconButton icon="close" label={t('catalog.dialog.close')} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
            {quota.data ? <QuotaMeter quota={quota.data} note={t('catalog.dialog.quotaNote')} /> : null}
            {full ? <Text role="alert" style={{ color: colors.danger, fontSize: font.body, lineHeight: 21 }}>{t('catalog.title.quotaFull')}</Text> : null}
            {suited.length > 0 ? (
              <SelectField label={t('kids.request.for')} hint={child ? t('kids.request.forHint', { name: child.Name }) : null} value={child ? child.UserId : ''}
                onChange={(v) => { setForChild(v); setActAs(''); }}
                options={[{ value: '', label: t('kids.request.forMe') }, ...suited.map((c) => ({ value: c.UserId, label: c.Name }))]} />
            ) : null}
            {unsuited.length > 0 ? (
              <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('kids.request.notSuitable', { names: unsuited.map((c) => c.Name).join(', ') })}</Text>
            ) : null}
            {isAdmin && !child && members.data && members.data.length > 0 ? (
              <SelectField label={t('member.requests.actAs')} hint={actAs ? t('member.requests.actAsHint') : null} value={actAs} onChange={setActAs}
                options={[{ value: '', label: t('member.requests.actAsSelf') }, ...members.data
                  .filter((u) => u.Id !== session?.user.id)
                  .map((u) => ({ value: u.Id, label: u.Name ?? u.Id }))
                  .sort((a, b) => a.label.localeCompare(b.label))]} />
            ) : null}
            {!full && !onBehalf ? (
              <DateField label={t('member.requests.desiredDate')} hint={t('member.requests.desiredDateHint')} value={desired} min={today} onChange={setDesired} />
            ) : null}
            {body}
            <FeedbackBox feedback={feedback} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'flex-end' }}>
              {/* Closes first: the dialog sits above every screen, the next one included. */}
              <Button kind="secondary" icon="list-outline" title={t('catalog.title.seeMyRequests')} onPress={() => { onClose(); router.push(myMediaHref); }} />
              <Button kind="secondary" title={t('catalog.dialog.close')} onPress={onClose} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
