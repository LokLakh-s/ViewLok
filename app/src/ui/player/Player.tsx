// The web player: the video full screen, its controls over it. They hide after a few
// seconds without movement while it plays; a phone taps to show or hide them, a mouse
// click plays or pauses, a double click goes full screen. Escape closes a menu, then
// leaves full screen, then the player.
//
// Asked 02/10/2026, as jellyfin-web 12.1 has them (lib/playback/shortcuts.ts): its keys (Space/K, J/L and ←/→ by
// the member's jump lengths, ↑/↓ and the wheel for the volume, 0–9, Home/End, PageUp/PageDown chapters, "," and "."
// a picture, Shift+"," and Shift+"." the speed, Shift+N/P the next or previous episode, F, M, G/H), its volume
// indicator, the system's media keys (MediaSession), the speed in "Réglages", the chapter and episode buttons.
//
// The playing itself is lib/playback/controller.ts; this screen shows its state and
// sends it the member's commands. Web only (DOM, <video>).
//
// Asked 02/10/2026: the subtitles shifted earlier or later (their menu; G and H, as VLC), the tracks named by their
// language and marked for the deaf (lib/subtitles.ts reads what the file does not say), "Réglages" (quality, how
// the picture fills the screen, repeat), when it ends, and « J'aime » (Jellyfin's favorite).
//
// Asked 12/10/2026: subtitles searched and added from their menu, without leaving the video (useSubtitleSearch.ts).
//
// Asked 20/10/2026, the rest of jellyfin-web's player: the picture of a moment over the position bar (Trickplay.tsx),
// picture in picture where the browser has it (Chrome, Edge, Safari; Firefox shows its own button over videos), and
// « Statistiques de lecture » in "Réglages" (StatsPanel.tsx).
//
// JellyCrowd's additions to jellyfin-web's player (lib/jellycrowd/playback.ts): its end credits, when they are known,
// offer the next episode (a 5 s countdown while playing) or "Passer au bonus". The server's intros play before this
// player (app/player/[id].tsx, IntroStage); Jellyfin's, with the member's cinema mode, here first (not when resuming).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { locale, num, t, type Key } from '@/i18n';
import { refreshLikes } from '@/lib/likes';
import { sessionStore } from '@/lib/auth/store';
import { jellyfinUrl } from '@/lib/config';
import { deviceInfo } from '@/lib/device';
import { formatClock } from '@/lib/format';
import { jellyfin } from '@/lib/jellyfin';
import { INITIAL_SNAPSHOT, MAX_SUBTITLE_OFFSET, PlaybackController, SUBTITLE_OFFSET_STEPS, type PlayerSnapshot } from '@/lib/playback/controller';
import { endsAt, pictureBox, PICTURE_FITS, readPictureFit, writePictureFit, type PictureFit } from '@/lib/playback/display';
import { subtitles } from '@/lib/subtitles';
import { NEXT_EPISODE_COUNTDOWN_SECONDS } from '@/lib/playback/episodes';
import { stillWatching } from '@/lib/playback/stillWatching';
import { commandForKey, commandForWheel, PLAYBACK_RATES, SHORTCUTS, type PlayerCommand } from '@/lib/playback/shortcuts';
import { WEB_TV } from '@/lib/tvMode';
import { PadLegend, QuitAgain } from './PadLegend';
import { VOLUME_LEVEL_STEP, volumeLevel, volumeOfLevel } from '@/lib/playback/volume';
import { handOff, takeHandoff } from '@/lib/playback/handoff';
import { readQueue, type QueueSpot } from '@/lib/playback/queue';
import { hlsEngine, probeCaps } from '@/lib/playback/profile';
import { usePictureSubtitles } from './usePictureSubtitles';
import { toTicks, TICKS_PER_SECOND } from '@/lib/playback/progress';
import { QUALITY_CAPS } from '@/lib/playback/quality';
import {
  DEFAULT_LOOK, readDevicePrefs, subtitleCss, subtitleGlyphCss, subtitleMargin, subtitlePlace, updateDevicePrefs, type SegmentType, type SubtitleLook,
} from '@/lib/playback/devicePrefs';
import { glyphLook, isDefaultLook, lookGroups, lookSliders, lookSummary } from '@/lib/playback/subtitleLookChoices';
import { segmentAt, SKIP_LABELS, skipButtonVisible } from '@/lib/playback/segments';
import { NO_SUBTITLE } from '@/lib/playback/stream';
import { languageName, trackOptions, type TrackHints, type TrackInsight } from '@/lib/playback/tracks';
import { createWebEngine, webMediaQuestions } from '@/lib/playback/webEngine';
import { playbackStats } from '@/lib/playback/stats';
import { trickplayPlan } from '@/lib/playback/trickplay';
import { api } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import {
  inOutro, nextPreroll, outroFromSegments, outroSecondsLeft, outroSkipPlan, OUTRO_AUTO_SKIP_SECONDS, type Preroll,
} from '@/lib/jellycrowd/playback';
import { itemHref, liveHref, playerHref } from '@/lib/routes';
import { progressOf } from '@/lib/liveTv';
import { useNowNext } from './live';
import { cardText } from '../itemText';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { pill, playerColors as colors, radius } from '../theme';
import { Menu, type MenuOption, type MenuSection } from './Menu';
import { NextEpisodeCard } from './NextEpisodeCard';
import { StillWatchingCard } from './StillWatchingCard';
import { BrowserTipCard } from './BrowserTipCard';
import { browserTipSeen, markBrowserTipSeen, needsBrowserTip } from '@/lib/playback/browserTip';
import { TogetherPanel } from './TogetherPanel';
import { useTogether } from './useTogether';
import { Slider } from './Slider';
import { StatsPanel } from './StatsPanel';
import { TrickplayThumb, useTrickplayTiles } from './Trickplay';
import { useSessionStats } from './useSessionStats';
import { installPlayerStyles } from './styles';
import { subtitleFacts, useSubtitleSearch } from './useSubtitleSearch';
import { useSubtitleTranslation } from './useSubtitleTranslation';
import { useViewport } from '@/lib/uiScale';
import { reportPlayback } from '@/lib/report/playback';
import { flash } from '@/lib/flash';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { BadMediaDialog } from '../badMedia/BadMediaDialog';

/** Controls hide after this long without movement, while the video plays. */
const HIDE_AFTER_MS = 3000;
/** The TV mode's B: how long its « press again to leave » waits. */
const QUIT_AGAIN_MS = 3000;
/** The position slider's arrow step, in seconds. */
const SEEK_STEP = 10;
/** A mouse click waits this long for a second one (a double click: full screen, no pause), as jellyfin-web. */
const DOUBLE_CLICK_MS = 300;
/** The volume or speed indicator shows this long after a change (jellyfin-web's volume OSD). */
const INDICATOR_MS = 3000;
/** The jump buttons' icons, where Material has one for the length. */
const REPLAY_ICONS: Partial<Record<number, 'replay-5' | 'replay-10' | 'replay-30'>> = { 5: 'replay-5', 10: 'replay-10', 30: 'replay-30' };
const FORWARD_ICONS: Partial<Record<number, 'forward-5' | 'forward-10' | 'forward-30'>> = { 5: 'forward-5', 10: 'forward-10', 30: 'forward-30' };

type MenuKind = 'audio' | 'subtitles' | 'look' | 'search' | 'searchLanguage' | 'settings';
const MENU_TITLES: Record<MenuKind, Key> = {
  audio: 'player.audio', subtitles: 'player.subtitles', look: 'player.look.title', search: 'player.subSearch.title', searchLanguage: 'player.subSearch.languagesTitle',
  settings: 'player.settings',
};

const noSubscribe = () => () => {};
const initial = () => INITIAL_SNAPSHOT;

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
type PipDocument = Document & { pictureInPictureEnabled?: boolean; pictureInPictureElement?: Element | null; exitPictureInPicture?: () => Promise<void> };
type PipVideo = HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> };

/** Picture in picture, where the browser lets a page ask for it (not Firefox: it has its own button over videos). */
const canPictureInPicture = () => typeof document !== 'undefined' && (document as PipDocument).pictureInPictureEnabled === true
  && typeof HTMLVideoElement !== 'undefined' && typeof (HTMLVideoElement.prototype as PipVideo).requestPictureInPicture === 'function';

const fullscreenElement = () => {
  const d = document as FullscreenDocument;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
};

function exitFullscreen() {
  const d = document as FullscreenDocument;
  if (!fullscreenElement()) return;
  if (d.exitFullscreen) d.exitFullscreen().catch(() => {});
  else d.webkitExitFullscreen?.();
}

function CtlButton({ icon, label, onPress, size = 44, expanded, controls, pressed, shortcut }: {
  icon: ReactNode; label: string; onPress(): void; size?: number; expanded?: boolean; controls?: string; pressed?: boolean;
  /** Its key, shown in the tooltip as jellyfin-web does ("Rembobiner (J)"). */
  shortcut?: string;
}) {
  return (
    <button type="button" aria-label={label} title={shortcut ? `${label} (${shortcut})` : label} onClick={onPress} className="lv-ctl" aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
      aria-haspopup={expanded === undefined ? undefined : 'menu'} aria-expanded={expanded} aria-controls={expanded ? controls : undefined}
      style={{ width: size, height: size, borderRadius: size / 2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        background: expanded ? 'rgba(255,255,255,0.14)' : 'transparent' }}>
      {icon}
    </button>
  );
}

/** The group's name and the invitation's title: a series' episode with its series. */
const groupTitle = (item: BaseItem | null) => (item ? (item.SeriesName ? `${item.SeriesName} · ${item.Name ?? ''}` : item.Name ?? '') : '');

export interface PlayerProps {
  itemId: string;
  startSeconds: number;
  requested: TrackHints;
  userId: string;
  /** A live TV channel (/player/[id]?live=1): no intro before it; back to "TV en direct" when there is no page behind. */
  live?: boolean;
  /** « Regarder ensemble » (useTogether.ts): "new" to make a group with this video, a friend's group id to join it. */
  together?: string | null;
  /** The play queue the video is in, and its place there (lib/playback/queue.ts). */
  queue?: QueueSpot | null;
}

export function Player({ itemId, startSeconds, requested, userId, live: liveTv = false, together: togetherMode = null, queue: queueSpot = null }: PlayerProps) {
  const router = useRouter();
  const { width, height: windowHeight } = useViewport();
  const insets = useSafeAreaInsets();
  const narrow = width < 640;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [controller, setController] = useState<PlaybackController | null>(null);
  const snap: PlayerSnapshot = useSyncExternalStore(controller?.subscribe ?? noSubscribe, controller?.getSnapshot ?? initial);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  /** Set when leaving for the next episode: the page stays in full screen. */
  const keepFullscreen = useRef(false);
  /** Jellyfin's intros playing before the item (the member's cinema mode), or null. The server's own intros come
   * before this player (app/player/[id].tsx, IntroStage). */
  const [preroll, setPreroll] = useState<Preroll | null>(null);
  const prerollRef = useRef(preroll);
  prerollRef.current = preroll;
  const mainStart = useRef<() => void>(() => {});
  /** How subtitles look on this device ("Réglages → Lecture sur cet appareil", or the subtitles' menu here). */
  const [subtitleLook, setSubtitleLook] = useState(() => readDevicePrefs().subtitles);
  /** A change made in the menu: shown at once, kept on this device (not while a slider is dragged: when let go). */
  const changeLook = (patch: Partial<SubtitleLook>, keep = true) => {
    const next = { ...subtitleLook, ...patch };
    setSubtitleLook(next);
    if (keep) updateDevicePrefs({ subtitles: next });
  };
  /** iPhone and iPad: the system shows either track or seek controls (MediaSession), so only the tracks. */
  const appleMobile = useRef(false);

  installPlayerStyles();

  // ------------------------------------------------------------ the controller
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const caps = probeCaps(webMediaQuestions(video));
    appleMobile.current = caps.appleMobile;
    const c = new PlaybackController({
      client: jellyfin, server: jellyfinUrl(), deviceId: deviceInfo().deviceId, token: () => sessionStore.token(),
      userId, caps, engine: createWebEngine(video, hlsEngine(caps), { nativeCues: caps.appleMobile }), onProblem: reportPlayback,
      screenPixels: () => (window.screen?.width ?? 0) * (window.devicePixelRatio || 1),
    });
    setController(c);
    stillWatching.opened();
    const carried = takeHandoff(itemId);
    const queueIds = queueSpot ? readQueue(queueSpot.key) : null;
    let live = true;
    const startMain = () => { if (live) void c.start({ itemId, startSeconds, requested, carried, queue: queueIds ? { ids: queueIds, at: queueSpot!.at } : null }); };
    // Jellyfin's intros before the item, when the member's cinema mode is on, as jellyfin-web asks for them (never
    // when resuming); any failure: the item itself.
    void (async () => {
      // A channel: straight to what is on; together, the group's video at once (no one's intros).
      if (liveTv || togetherMode) {
        startMain();
        return;
      }
      // The member's cinema mode on this device (jellyfin-web's enableCinemaMode); Jellyfin decides which.
      const cinema = readDevicePrefs().cinemaMode && !(startSeconds > 0);
      const intros = cinema ? (await api.intros(jellyfin, itemId).catch(() => null))?.Items ?? [] : [];
      const ids = intros.map((i) => i.Id).filter(Boolean);
      if (!ids.length) {
        startMain();
        return;
      }
      if (!live) return;
      mainStart.current = startMain;
      setPreroll({ ids, index: 0 });
      void c.start({ itemId: ids[0]!, startSeconds: 0 });
    })();
    // The tab closing, or the page left for another site: the server must still hear of it.
    // beforeunload comes first (more time to send; nothing in ViewLok cancels an unload),
    // pagehide also covers mobile browsers and the back-forward cache.
    const onExit = () => c.stop({ keepalive: true, pageExit: true });
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void c.restart(); };
    window.addEventListener('beforeunload', onExit);
    window.addEventListener('pagehide', onExit);
    window.addEventListener('pageshow', onShow);
    return () => {
      live = false;
      window.removeEventListener('beforeunload', onExit);
      window.removeEventListener('pagehide', onExit);
      window.removeEventListener('pageshow', onShow);
      c.dispose();
      if (!keepFullscreen.current) exitFullscreen();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one player per mount (the route keys it)

  // ------------------------------------------------------------ leaving, next episode
  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(liveTv ? '/live-tv' : itemHref(itemId));
  }, [router, itemId, liveTv]);

  /** Another episode of the series, with the tracks playing now, staying in full screen; live, the next channel. */
  const goTo = useCallback((which: 'next' | 'previous') => {
    const episode = snapRef.current[which];
    if (!episode || !controller) return;
    keepFullscreen.current = true;
    if (snapRef.current.live) {
      router.replace(liveHref(episode.Id));
      return;
    }
    handOff(episode.Id, controller.currentTracks());
    // In a play queue: the next or previous place in it.
    const place = snapRef.current.queued?.[which];
    router.replace(playerHref(episode.Id, undefined, queueSpot && place != null ? { key: queueSpot.key, at: place } : undefined));
  }, [controller, router, queueSpot]);
  const goNext = useCallback(() => goTo('next'), [goTo]);
  const goPrevious = useCallback(() => goTo('previous'), [goTo]);
  /** The next episode by itself, at the end of this one (« Tu regardes toujours ? » counts it). */
  const chainNext = useCallback(() => {
    stillWatching.chained();
    goTo('next');
  }, [goTo]);

  const endPreroll = useCallback(() => {
    setPreroll(null);
    mainStart.current();
  }, []);
  useEffect(() => {
    if (!preroll || !controller || (snap.phase !== 'ended' && snap.phase !== 'error')) return;
    const next = nextPreroll(preroll);
    if (next) {
      setPreroll(next);
      void controller.start({ itemId: next.ids[next.index]!, startSeconds: 0 });
    } else endPreroll();
  }, [snap.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The end of a film (or of a series' last episode): back where the member was, as jellyfin-web does.
  useEffect(() => {
    if (!prerollRef.current && snap.phase === 'ended' && snap.nextChecked && !snap.next) leave();
  }, [snap.phase, snap.nextChecked, snap.next, leave]);

  // Together, the group decides what plays: nothing chains by itself.
  // A play queue goes on by itself (the member asked for all of it); episodes as the member set it.
  const autoNext = (!!snap.queued || snap.config.EnableNextEpisodeAutoPlay !== false) && !togetherMode;
  const [cancelled, setCancelled] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  // « Tu regardes toujours ? » (lib/playback/stillWatching.ts): asked where the next episode would start by itself.
  const [asking, setAsking] = useState(false);
  /** Whether the member is asked instead of the next episode starting by itself (then the video pauses). */
  const askFirst = useCallback(() => {
    if (!stillWatching.mustAsk(snapRef.current.stillWatching)) return false;
    setAsking(true);
    if (!snapRef.current.paused) controller?.pause();
    return true;
  }, [controller]);

  // The end credits: the first outro of the merged media segments.
  const playingId = preroll ? null : snap.item?.Id ?? null;
  const current = !!playingId && snap.item?.Id === playingId;
  const outroData = current ? outroFromSegments(snap.segments, snap.item?.RunTimeTicks) : null;
  const outroPlan = outroSkipPlan(outroData);
  const inCredits = !preroll && snap.phase === 'playing' && snap.ready && !!outroPlan && inOutro(outroData, snap.position);
  // The credits run to the end and a next episode follows: its card, with a countdown while playing (if the member plays on by itself).
  const creditsNext = inCredits && outroPlan?.mode === 'next' && !!snap.next && !snap.repeat;
  const [outroCancelled, setOutroCancelled] = useState(false);
  useEffect(() => { setOutroCancelled(false); }, [playingId]);
  const [outroLeft, setOutroLeft] = useState<number | null>(null);
  const outroDeadline = useRef(0);
  useEffect(() => {
    if (!creditsNext || !autoNext || outroCancelled || asking || askFirst()) {
      setOutroLeft(null);
      return undefined;
    }
    // A pause holds the whole countdown (header.js: the deadline moves while paused).
    outroDeadline.current = Date.now() + OUTRO_AUTO_SKIP_SECONDS * 1000;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      const now = Date.now();
      if (snapRef.current.paused) outroDeadline.current = now + OUTRO_AUTO_SKIP_SECONDS * 1000;
      const left = outroSecondsLeft(outroDeadline.current, now);
      setOutroLeft(left);
      if (left <= 0) {
        clearInterval(timer);
        chainNext();
      }
    };
    tick();
    timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [creditsNext, autoNext, outroCancelled, asking, askFirst, chainNext]);

  useEffect(() => {
    if (snap.phase !== 'ended') setCancelled(false);
    if (preroll || snap.phase !== 'ended' || !snap.next || !autoNext || cancelled || outroCancelled || asking || askFirst()) {
      setCountdown(null);
      return;
    }
    let left = NEXT_EPISODE_COUNTDOWN_SECONDS;
    setCountdown(left);
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        chainNext();
      } else setCountdown(left);
    }, 1000);
    return () => clearInterval(timer);
  }, [snap.phase, snap.next, autoNext, cancelled, outroCancelled, preroll, asking, askFirst, chainNext]);

  // The member's gestures: a key, a click or a touch, the wheel, the system's media keys (below); not the mouse moving.
  useEffect(() => {
    const gesture = () => stillWatching.gesture();
    const kinds = ['keydown', 'pointerdown', 'wheel'] as const;
    for (const kind of kinds) window.addEventListener(kind, gesture, { capture: true, passive: true });
    return () => { for (const kind of kinds) window.removeEventListener(kind, gesture, { capture: true }); };
  }, []);

  // ------------------------------------------------------------ controls on screen
  const [shown, setShown] = useState(true);
  const [menu, setMenu] = useState<MenuKind | null>(null);
  // « Cette vidéo est convertie pour Firefox » (lib/playback/browserTip.ts): once per device, the first time.
  const [browserTip, setBrowserTip] = useState(false);
  useEffect(() => {
    // As soon as Jellyfin said so: the conversion starts, the wait may be longer.
    if (snap.phase !== 'playing' || browserTipSeen()) return;
    if (!needsBrowserTip({ userAgent: navigator.userAgent, method: snap.method, transcodingUrl: snap.source?.TranscodingUrl })) return;
    markBrowserTipSeen();
    setBrowserTip(true);
  }, [snap.phase, snap.method, snap.source]);
  // « Regarder ensemble » (useTogether.ts): the group, its panel (open at first for the one who made it), who came or went.
  const group = useTogether(controller, snap, togetherMode, groupTitle(snap.item));
  const [groupOpen, setGroupOpen] = useState(togetherMode === 'new');
  const [groupNotice, setGroupNotice] = useState<string | null>(null);
  const groupChange = group?.state.notice;
  useEffect(() => {
    if (!groupChange || groupChange.kind === 'error') return undefined;
    setGroupNotice(t(groupChange.kind === 'joined' ? 'player.together.joined' : 'player.together.gone', { name: groupChange.name ?? '' }));
    const timer = setTimeout(() => setGroupNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [groupChange]);
  const [overBars, setOverBars] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShown(false), HIDE_AFTER_MS);
  }, []);
  useEffect(() => { poke(); return () => { if (hideTimer.current) clearTimeout(hideTimer.current); }; }, [poke]);
  const playingNow = snap.phase === 'playing' && snap.ready && !snap.paused;
  // The TV mode: the pointer resting on a bar keeps nothing shown (a Steam Deck's, left where it was: the controls
  // stayed up, 06/12/2026).
  const visible = shown || !playingNow || menu !== null || (overBars && !WEB_TV);
  // The TV mode's B (08/12/2026): when it would leave, the first press says « press again », the second (within
  // QUIT_AGAIN_MS) leaves.
  const [quitAgain, setQuitAgain] = useState(false);
  const quitArmed = useRef(0);
  const quitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (quitTimer.current) clearTimeout(quitTimer.current); }, []);

  // Subtitles: the active cues of the (hidden) track, drawn here. getCueAsHTML only makes
  // text, <i>, <b>, <u>, <ruby> and <span>: nothing that runs.
  const cuesRef = useRef<HTMLDivElement | null>(null);
  const readPosition = useCallback(() => videoRef.current?.currentTime ?? 0, []);
  const [hasCues, setHasCues] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const draw = () => {
      const box = cuesRef.current;
      if (!box) return;
      box.replaceChildren();
      let any = false;
      for (const track of Array.from(video.textTracks)) {
        if (track.mode !== 'hidden') continue;
        for (const cue of Array.from(track.activeCues ?? [])) {
          const line = document.createElement('span');
          line.className = 'lv-cue';
          line.appendChild((cue as VTTCue).getCueAsHTML());
          box.appendChild(line);
          any = true;
        }
      }
      setHasCues(any);
    };
    const watched = new Set<TextTrack>();
    const watch = () => {
      for (const track of Array.from(video.textTracks)) {
        if (watched.has(track)) continue;
        watched.add(track);
        track.addEventListener('cuechange', draw);
      }
      draw();
    };
    watch();
    video.textTracks.addEventListener('addtrack', watch);
    video.textTracks.addEventListener('removetrack', draw);
    return () => {
      video.textTracks.removeEventListener('addtrack', watch);
      video.textTracks.removeEventListener('removetrack', draw);
      watched.forEach((track) => track.removeEventListener('cuechange', draw));
    };
  }, []);

  // ------------------------------------------------------------ full screen
  const [fullscreen, setFullscreen] = useState(() => !!fullscreenElement());
  const lastFullscreenExit = useRef(0);
  useEffect(() => {
    const on = () => {
      const now = !!fullscreenElement();
      if (!now) lastFullscreenExit.current = Date.now();
      setFullscreen(now);
    };
    document.addEventListener('fullscreenchange', on);
    document.addEventListener('webkitfullscreenchange', on);
    return () => {
      document.removeEventListener('fullscreenchange', on);
      document.removeEventListener('webkitfullscreenchange', on);
    };
  }, []);
  const canFullscreen = typeof document !== 'undefined'
    && (!!document.fullscreenEnabled || !!(videoRef.current as AppleVideo | null)?.webkitEnterFullscreen || !!(document as FullscreenDocument).webkitExitFullscreen);
  const toggleFullscreen = useCallback(() => {
    if (fullscreenElement()) {
      exitFullscreen();
      return;
    }
    // The whole page, not the player: going to the next episode stays in full screen.
    const root = document.documentElement;
    if (root.requestFullscreen && document.fullscreenEnabled) root.requestFullscreen().catch(() => {});
    else (videoRef.current as AppleVideo | null)?.webkitEnterFullscreen?.();
  }, []);

  // ------------------------------------------------------------ picture in picture
  // The page draws the subtitles, which a picture-in-picture window cannot show: there, the browser draws them (the
  // track "showing"), back to the page's when it ends; a track chosen meanwhile too.
  const canPip = canPictureInPicture();
  const [pip, setPip] = useState(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const lent = new Set<TextTrack>();
    const lend = () => {
      if ((document as PipDocument).pictureInPictureElement !== video) return;
      for (const track of Array.from(video.textTracks)) {
        if (track.mode !== 'hidden') continue;
        track.mode = 'showing';
        lent.add(track);
      }
    };
    const enter = () => { setPip(true); lend(); };
    const leave = () => {
      setPip(false);
      lent.forEach((track) => { if (track.mode === 'showing') track.mode = 'hidden'; });
      lent.clear();
    };
    // The engine sets a new track's mode right after adding it.
    const added = () => { setTimeout(lend, 0); };
    video.addEventListener('enterpictureinpicture', enter);
    video.addEventListener('leavepictureinpicture', leave);
    video.textTracks.addEventListener('addtrack', added);
    return () => {
      video.removeEventListener('enterpictureinpicture', enter);
      video.removeEventListener('leavepictureinpicture', leave);
      video.textTracks.removeEventListener('addtrack', added);
    };
  }, []);
  const togglePip = useCallback(() => {
    const d = document as PipDocument;
    if (d.pictureInPictureElement) d.exitPictureInPicture?.().catch(() => {});
    else (videoRef.current as PipVideo | null)?.requestPictureInPicture?.().catch(() => {});
  }, []);

  // ------------------------------------------------------------ indicator: volume, speed
  // jellyfin-web's volume OSD (components/playback/volumeosd.js): after any change of the volume, top right, 3 s;
  // the same corner says the speed after Shift+"," or Shift+".".
  const [indicator, setIndicator] = useState<'volume' | 'rate' | null>(null);
  const indicatorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showIndicator = useCallback((kind: 'volume' | 'rate') => {
    setIndicator(kind);
    if (indicatorTimer.current) clearTimeout(indicatorTimer.current);
    indicatorTimer.current = setTimeout(() => setIndicator(null), INDICATOR_MS);
  }, []);
  useEffect(() => () => { if (indicatorTimer.current) clearTimeout(indicatorTimer.current); }, []);
  const heard = useRef<{ volume: number; muted: boolean } | null>(null);
  useEffect(() => {
    const before = heard.current;
    heard.current = { volume: snap.volume, muted: snap.muted };
    if (before && (before.volume !== snap.volume || before.muted !== snap.muted)) showIndicator('volume');
  }, [snap.volume, snap.muted, showIndicator]);

  // ------------------------------------------------------------ keyboard, wheel, media keys
  /** Set when Space played or paused on a focused button: its own click (on key up) is then dropped. */
  const dropKeyClick = useRef(false);
  const runRef = useRef<(command: PlayerCommand, e: { preventDefault(): void } | null) => void>(() => {});
  const run = (command: PlayerCommand, e: { preventDefault(): void } | null): void => {
    if (!controller) return;
    const handled = () => { e?.preventDefault(); poke(); };
    switch (command.kind) {
      case 'togglePlay':
        handled();
        controller.togglePlay();
        return;
      case 'showControls':
        // The key goes on: a focused button still presses.
        poke();
        return;
      case 'escape':
        e?.preventDefault();
        if (menu) setMenu(null);
        else if (fullscreenElement()) exitFullscreen();
        // The browser may have left full screen itself on this very key.
        else if (Date.now() - lastFullscreenExit.current > 500) leave();
        return;
      case 'rewind':
        handled();
        controller.rewind();
        return;
      case 'fastForward':
        handled();
        controller.fastForward();
        return;
      case 'volume':
        e?.preventDefault();
        controller.stepVolume(command.steps);
        return;
      case 'mute':
        e?.preventDefault();
        controller.toggleMute();
        return;
      case 'fullscreen':
        handled();
        toggleFullscreen();
        return;
      case 'seekPercent':
        handled();
        controller.seekPercent(command.percent);
        return;
      case 'frame':
        e?.preventDefault();
        controller.seekFrames(command.frames);
        return;
      case 'rate':
        e?.preventDefault();
        controller.stepRate(command.steps);
        showIndicator('rate');
        return;
      case 'previousEpisode':
        e?.preventDefault();
        goPrevious();
        return;
      case 'nextEpisode':
        e?.preventDefault();
        goNext();
        return;
      case 'previousChapter':
        handled();
        // Live: PageDown is the channel before, as PageUp is the one after (no chapter).
        if (snapRef.current.live) goPrevious();
        else controller.previousChapter();
        return;
      case 'nextChapter':
        handled();
        // None after this point: the next episode, as jellyfin-web.
        if (!controller.nextChapter()) goNext();
        return;
      case 'subtitleOffset':
        if (snapRef.current.subtitlePlan?.kind !== 'external' && !snapRef.current.liveSubtitle) return;
        handled();
        controller.setSubtitleOffset(snapRef.current.subtitleOffset + command.seconds);
        return;
    }
  };
  runRef.current = run;
  const badMediaOpenRef = useRef(false);
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    // « Mauvais média »'s window has its keys (Space on its choices, Escape closes it).
    if (e.defaultPrevented || !controller || badMediaOpenRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable=true]')) return;
    // The TV mode (lib/tvMode.ts, a controller; the administrator's choice of 01/12/2026): ⬆ ⬇ show the controls, then
    // move among them; ⬅ ➡ seek, unless a control is chosen (they then move among them; the progress bar seeks with
    // its own keys); A (Enter) plays or pauses, unless a button is chosen; B (Escape) hides the controls while it plays,
    // else asks to be pressed again, then leaves (08/12/2026: a Steam Deck's first test left by mistake).
    // ui/TvRemote.tsx moves the focus and turns the controller's buttons into these keys.
    if (WEB_TV && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !target?.closest('#lv-menu, #lv-still-watching')) {
      const onControl = visible && Boolean(target?.closest('.lv-ctl, [role="slider"]'));
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        poke();
        if (!onControl) {
          e.preventDefault();
          // Once shown (the next frame): play or pause, chosen.
          setTimeout(() => document.querySelector<HTMLElement>(`button.lv-ctl[aria-label="${t('player.pause')}"], button.lv-ctl[aria-label="${t('player.play')}"]`)?.focus(), 50);
        }
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && onControl) {
        poke();
        return;
      }
      if (e.key === 'Enter' && !target?.closest('button, a, [role="button"], [role="link"], [role="slider"]')) {
        run({ kind: 'togglePlay' }, e);
        return;
      }
      if (e.key === 'Escape' && !menu) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        if (shown && playingNow) {
          if (hideTimer.current) clearTimeout(hideTimer.current);
          setShown(false);
          return;
        }
        if (Date.now() - quitArmed.current < QUIT_AGAIN_MS) {
          quitArmed.current = 0;
          setQuitAgain(false);
          leave();
          return;
        }
        quitArmed.current = Date.now();
        setQuitAgain(true);
        if (quitTimer.current) clearTimeout(quitTimer.current);
        quitTimer.current = setTimeout(() => setQuitAgain(false), QUIT_AGAIN_MS);
        return;
      }
    }
    const command = commandForKey(e);
    if (!command) {
      if (e.key === 'Tab') poke();
      return;
    }
    // In an open menu (or « Tu regardes toujours ? ») its keys are its own (arrows, Space and Enter choose); Escape closes it.
    if (target?.closest('#lv-menu, #lv-still-watching') && command.kind !== 'escape') return;
    // Space plays or pauses even on a focused button (as jellyfin-web: the last button clicked keeps the focus).
    if (command.kind === 'togglePlay' && target?.closest('button')) dropKeyClick.current = true;
    run(command, e);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyHandler.current(e);
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' && dropKeyClick.current) setTimeout(() => { dropKeyClick.current = false; }, 0);
    };
    // A click made by the keyboard (detail 0) right after Space played or paused: the button stays as it is.
    const click = (e: MouseEvent) => {
      if (!dropKeyClick.current || e.detail !== 0) return;
      dropKeyClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', on);
    document.addEventListener('keyup', up);
    document.addEventListener('click', click, true);
    return () => {
      document.removeEventListener('keydown', on);
      document.removeEventListener('keyup', up);
      document.removeEventListener('click', click, true);
    };
  }, []);

  // The controller's right stick (ui/TvRemote.tsx, the TV mode): the volume, a step a press.
  useEffect(() => {
    if (!WEB_TV) return undefined;
    const on = (e: Event) => {
      const detail = (e as CustomEvent<{ kind?: string; steps?: number }>).detail;
      if (detail?.kind === 'volume' && typeof detail.steps === 'number') runRef.current({ kind: 'volume', steps: detail.steps > 0 ? 1 : -1 }, null);
    };
    window.addEventListener('lokview:pad', on);
    return () => window.removeEventListener('lokview:pad', on);
  }, []);

  // The wheel: the volume, one step a turn (jellyfin-web's onWheel); not while a menu is open (it scrolls), nor
  // with Ctrl (the browser's zoom).
  const wheelHandler = useRef<(e: WheelEvent) => void>(() => {});
  wheelHandler.current = (e: WheelEvent) => {
    if (!controller || menu || e.ctrlKey) return;
    const command = commandForWheel(e.deltaY);
    if (command) run(command, null);
  };
  useEffect(() => {
    const on = (e: WheelEvent) => wheelHandler.current(e);
    document.addEventListener('wheel', on, { passive: true });
    return () => document.removeEventListener('wheel', on);
  }, []);

  // The system's media keys and controls (MediaSession), as jellyfin-web binds them: play, pause, stop (leaves),
  // a position, the jump lengths (not on iPhone or iPad: the system shows either those or the episode buttons),
  // the previous and next episode when there is one.
  const mediaAction = useRef<(details: MediaSessionActionDetails) => void>(() => {});
  mediaAction.current = (details) => {
    if (!controller) return;
    stillWatching.gesture();
    switch (details.action) {
      case 'play': if (!controller.isPlaying()) run({ kind: 'togglePlay' }, null); return;
      case 'pause': if (controller.isPlaying()) run({ kind: 'togglePlay' }, null); return;
      case 'stop': leave(); return;
      case 'seekbackward': run({ kind: 'rewind' }, null); return;
      case 'seekforward': run({ kind: 'fastForward' }, null); return;
      case 'seekto':
        if (typeof details.seekTime === 'number') controller.seek(details.seekTime);
        return;
      case 'previoustrack': run({ kind: 'previousEpisode' }, null); return;
      case 'nexttrack': run({ kind: 'nextEpisode' }, null); return;
    }
  };
  const hasPrevious = !!snap.previous;
  const hasNext = !!snap.next;
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return undefined;
    const session = navigator.mediaSession;
    const actions: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekto'];
    if (!appleMobile.current) actions.push('seekbackward', 'seekforward');
    if (hasPrevious) actions.push('previoustrack');
    if (hasNext) actions.push('nexttrack');
    for (const action of actions) {
      try {
        session.setActionHandler(action, (details) => mediaAction.current(details));
      } catch {
        // An action this browser does not know.
      }
    }
    return () => {
      for (const action of actions) {
        try { session.setActionHandler(action, null); } catch { /* idem */ }
      }
    };
  }, [hasPrevious, hasNext]);

  // ------------------------------------------------------------ surface: click, tap
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (clickTimer.current) clearTimeout(clickTimer.current); }, []);
  const onSurface = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!controller) return;
    if (menu) {
      setMenu(null);
      return;
    }
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      // A second click in time: a double click (full screen), the video plays on as it was.
      if (clickTimer.current) {
        clearTimeout(clickTimer.current);
        clickTimer.current = null;
        return;
      }
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null;
        controller.togglePlay();
        poke();
      }, DOUBLE_CLICK_MS);
      return;
    }
    // A finger: show or hide the controls, never pause by surprise.
    if (visible && playingNow) {
      setShown(false);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    } else poke();
  };

  // ------------------------------------------------------------ what is shown
  const item = snap.item;
  const title = item ? cardText(item) : null;
  // Live: what the channel shows now and next, under "EN DIRECT" (in place of the position bar).
  const onAir = useNowNext(liveTv ? itemId : null);
  const hourOf = (iso: string | undefined) => (iso ? new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
  const duration = Number.isFinite(snap.duration) && snap.duration > 0 ? snap.duration : (item?.RunTimeTicks ?? 0) / TICKS_PER_SECOND;
  const clock = (s: number) => formatClock(s * TICKS_PER_SECOND);
  const loading = snap.phase === 'loading' || snap.switching || (snap.phase === 'playing' && !snap.blocked && (!snap.ready || snap.waiting));

  // What ViewLok's server read of the text subtitle tracks (their language when the file says none, SDH),
  // asked once per media source; the menu reads better once it comes.
  // Subtitles added from the player number the streams again: asked again then.
  const sourceKey = !preroll && item && snap.source ? `${item.Id}|${snap.source.Id}|${snap.source.MediaStreams?.length ?? 0}` : null;
  const [insights, setInsights] = useState<{ key: string; tracks: Record<number, TrackInsight> } | null>(null);
  useEffect(() => {
    const source = snapRef.current.source;
    const playing = snapRef.current.item;
    if (!sourceKey || !source || !playing) return undefined;
    if (!(source.MediaStreams ?? []).some((s) => s.Type === 'Subtitle' && s.IsTextSubtitleStream)) return undefined;
    const ask = new AbortController();
    subtitles.insights(playing.Id, source.Id, ask.signal).then((tracks) => setInsights({ key: sourceKey, tracks }), () => {});
    return () => ask.abort();
  }, [sourceKey]);

  const audioOptions = trackOptions(snap.source, 'Audio');
  const subtitleOptions = trackOptions(snap.source, 'Subtitle', insights?.key === sourceKey ? insights.tracks : undefined);
  // Subtitles found and added here: for a film or an episode (what the providers know), not during the intros.
  const canSearch = !preroll && (item?.Type === 'Movie' || item?.Type === 'Episode');
  const search = useSubtitleSearch({
    itemId: canSearch && item ? item.Id : null, open: menu === 'search' || menu === 'searchLanguage', controller,
    // Once shown: their menu, the new track checked (unless the member closed the search meanwhile).
    onShown: () => setMenu((m) => (m === 'search' ? 'subtitles' : m)),
  });
  // « Traduire en français (auto) » (asked 17/11/2026): translated by the server while the member watches.
  const translation = useSubtitleTranslation({
    itemId: canSearch && item ? item.Id : null, mediaSourceId: snap.source?.Id ?? null, open: menu === 'subtitles', live: snap.liveSubtitle !== null, controller,
  });
  const subtitlesOff = snap.subtitle === NO_SUBTITLE && !snap.liveSubtitle;
  const badges = (o: { isDefault: boolean; isForced: boolean; isHearingImpaired?: boolean }) =>
    [o.isHearingImpaired ? t('player.tracks.hearingImpaired') : null, o.isDefault ? t('player.tracks.default') : null, o.isForced ? t('player.tracks.forced') : null]
      .filter((b): b is string => !!b);

  // « J'aime »: Jellyfin's favorite, shown at once, put back when the server refuses.
  const [favorite, setFavorite] = useState<{ id: string; on: boolean } | null>(null);
  const isFavorite = item ? (favorite?.id === item.Id ? favorite.on : item.UserData?.IsFavorite === true) : false;
  const toggleFavorite = () => {
    if (!item || preroll) return;
    const on = !isFavorite;
    setFavorite({ id: item.Id, on });
    api.setFavorite(jellyfin, item.Id, on).then(refreshLikes, () => setFavorite({ id: item.Id, on: !on }));
  };

  // « Statistiques de lecture »: this device's session asked while the panel is open.
  const [statsOpen, setStatsOpen] = useState(false);
  // « Mauvais média » (lib/badMedia.ts, 12/11/2026): a movie's or an episode's, from the settings menu; full screen left first
  // (the window would be under it), the playback paused; reported, the player leaves the media, now gone.
  const { access } = useCatalogAccess();
  const badMediaHere = access.kind === 'visible' && access.badMedia === true && !liveTv && (item?.Type === 'Movie' || item?.Type === 'Episode');
  const [badMediaOpen, setBadMediaOpen] = useState(false);
  badMediaOpenRef.current = badMediaOpen;
  const statsSession = useSessionStats(statsOpen, deviceInfo().deviceId, preroll ? null : item?.Id ?? null);

  // The pictures over the position bar: the video's own (not an intro's, not a channel's).
  const trickplay = useMemo(() => (preroll || snap.live ? null : trickplayPlan(snap.item, snap.source?.Id)), [preroll, snap.live, snap.item, snap.source?.Id]);
  const tiles = useTrickplayTiles(trickplay);

  // How the picture fills the screen: this device's choice.
  const [fit, setFit] = useState<PictureFit>(() => readPictureFit());
  const chooseFit = (next: PictureFit) => {
    setFit(next);
    writePictureFit(next);
  };
  const offsetText = (seconds: number) => `${num(seconds, { signDisplay: 'always', maximumFractionDigits: 1 })} s`;
  const rateText = (rate: number) => t('player.rate.value', { value: num(rate, { maximumFractionDigits: 2 }) });

  const menuSections = useMemo((): MenuSection[] => {
    if (!controller) return [];
    const close = () => setMenu(null);
    if (menu === 'audio') {
      return [{ key: 'audio', options: audioOptions.map((o): MenuOption => ({
        key: String(o.index), label: o.label, detail: o.detail, badges: badges(o), selected: o.index === snap.audio,
        onSelect: () => { close(); controller.setAudio(o.index); },
      })) }];
    }
    if (menu === 'subtitles') {
      const tracks: MenuSection = { key: 'tracks', options: [
        { key: 'none', label: t('player.none'), selected: subtitlesOff, onSelect: () => { close(); controller.setSubtitle(NO_SUBTITLE); } },
        ...subtitleOptions.map((o): MenuOption => ({
          key: String(o.index), label: o.label, detail: o.detail, badges: badges(o), selected: o.index === snap.subtitle && !snap.liveSubtitle,
          onSelect: () => { close(); controller.setSubtitle(o.index); },
        })),
        // Translated live, shown now: checked, with how far the translation is.
        ...(snap.liveSubtitle ? [{
          key: 'live', label: snap.liveSubtitle.label, selected: true, onSelect: close,
          detail: translation.progress !== null ? t('player.translate.progress', { percent: Math.round(translation.progress * 100) }) : null,
        } satisfies MenuOption] : []),
        // Real subtitles first (the administrator, 17/11/2026): the search put forward, the translation after it.
        ...(canSearch ? [{
          key: 'search', kind: 'action', icon: 'search', label: t('player.subSearch.open'), emphasis: true, selected: false, onSelect: () => setMenu('search'),
          detail: translation.offered && !snap.liveSubtitle ? t('player.subSearch.first') : null,
        } satisfies MenuOption] : []),
        ...(translation.offered && !snap.liveSubtitle ? [{
          key: 'translate', kind: 'action', icon: 'sparkles-outline', label: t('player.translate.open'), selected: false,
          detail: translation.message ?? (translation.from ? t('player.translate.from', { language: translation.from }) : null),
          onSelect: () => { close(); translation.start(); },
        } satisfies MenuOption] : []),
      ] };
      if (subtitlesOff) return [tracks];
      // Text subtitles drawn here can be shifted; those in the picture (an image format, burned in) cannot.
      if (snap.subtitlePlan?.kind !== 'external' && !snap.liveSubtitle) return [tracks, { key: 'offset', title: t('player.offset.burnedIn'), options: [] }];
      const offset = snap.subtitleOffset;
      // Their look, changed here and seen at once (asked 10/10/2026).
      const appearance: MenuSection = { key: 'look', title: t('player.look.title'), options: [
        { key: 'look', kind: 'action', icon: 'color-palette-outline', label: t('player.look.open'), detail: lookSummary(subtitleLook), selected: false, onSelect: () => setMenu('look') },
      ] };
      // The offset: a slider over ±60 s (asked 11/10/2026), the fine steps beside it.
      return [tracks, appearance, {
        key: 'offset',
        title: offset === 0 ? t('player.offset.none') : t('player.offset.title', { value: offsetText(offset) }),
        sliders: [{
          key: 'offset', label: t('player.offset.slider'), value: offset, min: -MAX_SUBTITLE_OFFSET, max: MAX_SUBTITLE_OFFSET, step: 0.1, bigStep: 1, mark: 0,
          valueText: offset === 0 ? t('player.offset.none') : offsetText(offset),
          onScrub: (v) => controller.setSubtitleOffset(v), onCommit: (v) => controller.setSubtitleOffset(v),
        }],
        layout: 'chips',
        options: [
          ...SUBTITLE_OFFSET_STEPS.map((step): MenuOption => ({
            key: `step${step}`, kind: 'action', selected: false, short: offsetText(step),
            label: t(step < 0 ? 'player.offset.earlier' : 'player.offset.later', { step: offsetText(step) }),
            onSelect: () => controller.setSubtitleOffset(offset + step),
          })),
          { key: 'reset', kind: 'action', selected: false, disabled: offset === 0, label: t('player.offset.reset'), onSelect: () => controller.setSubtitleOffset(0) },
        ],
      }];
    }
    if (menu === 'search') {
      const status = search.error ?? (search.results === null ? t('title.subtitles.searching') : search.results.length ? t('title.subtitles.results') : t('title.subtitles.none'));
      return [
        { key: 'language', options: [{ key: 'language', kind: 'action', icon: 'language-outline', label: t('player.subSearch.language'),
          detail: languageName(search.language) ?? search.language, selected: false, onSelect: () => setMenu('searchLanguage') }] },
        ...(search.message ? [{ key: 'message', title: search.message, options: [] }] : []),
        { key: 'results', title: status, options: (search.error ? [] : search.results ?? []).map((sub): MenuOption => {
          const { detail, badges: marks } = subtitleFacts(sub);
          const busy = search.adding === sub.Id;
          return {
            key: sub.Id, kind: 'action', icon: busy ? 'hourglass-outline' : 'add-circle-outline', label: sub.Name ?? sub.Id, selected: false,
            detail: busy ? t('player.subSearch.adding') : detail, badges: marks, stacked: true, disabled: search.adding !== null && !busy, onSelect: () => search.add(sub),
          };
        }) },
      ];
    }
    if (menu === 'searchLanguage') {
      return [{ key: 'languages', options: search.languages.map((l): MenuOption => ({
        key: l.code, label: l.label, selected: l.code === search.language, onSelect: () => { search.setLanguage(l.code); setMenu('search'); },
      })) }];
    }
    if (menu === 'look') {
      // Compact (asked 11/10/2026): a row per part, samples and dots rather than words, the place as two sliders.
      const bold = subtitleLook.weight === 'bold';
      return [
        ...lookGroups(subtitleLook).map((group): MenuSection => ({
          key: group.key, title: group.title, value: group.value, layout: 'chips',
          options: [
            ...group.choices.map((c): MenuOption => ({
              key: c.key, label: c.label, swatch: c.swatch, selected: c.selected, onSelect: () => changeLook(c.patch),
              glyph: c.glyph ? { text: c.glyph, style: subtitleGlyphCss(glyphLook(c.patch), 17) as CSSProperties } : undefined,
            })),
            // Bold, beside the sizes.
            ...(group.key === 'size' ? [{ key: 'bold', kind: 'check', label: t('player.look.bold'), short: t('player.look.boldShort'), selected: bold,
              onSelect: () => changeLook({ weight: bold ? 'normal' : 'bold' }) } satisfies MenuOption] : []),
          ],
        })),
        { key: 'position', title: t('prefs.device.position'), options: [], sliders: lookSliders(subtitleLook).map((s) => ({
          key: s.key, label: s.label, caption: true, showValue: true, value: s.value, max: 100, step: 1, bigStep: 10, mark: s.mark, valueText: s.valueText,
          onScrub: (v: number) => changeLook(s.patch(v), false), onCommit: (v: number) => changeLook(s.patch(v)),
        })) },
      ];
    }
    if (menu === 'settings') {
      return [
        { key: 'quality', title: snap.network ? t(`player.qualityOn.${snap.network}`) : t('player.quality'), options: [
          { key: 'auto', label: t('player.auto'), detail: t('player.autoDetail'), selected: snap.qualityCap === null, onSelect: () => { close(); controller.setQuality(null); } },
          ...QUALITY_CAPS.map((cap): MenuOption => ({
            key: String(cap), label: t('player.bitrate', { value: num(cap / 1_000_000, { maximumFractionDigits: 1 }) }), selected: snap.qualityCap === cap,
            onSelect: () => { close(); controller.setQuality(cap); },
          })),
        ] },
        { key: 'fit', title: t('player.fit.title'), options: PICTURE_FITS.map((f): MenuOption => ({
          key: f, label: t(`player.fit.${f}`), detail: t(`player.fit.${f}Detail`), selected: fit === f, onSelect: () => chooseFit(f),
        })) },
        { key: 'rate', title: t('player.rate.title'), options: PLAYBACK_RATES.map((r): MenuOption => ({
          key: String(r), label: rateText(r), detail: r === 1 ? t('player.rate.normal') : undefined, selected: snap.rate === r,
          onSelect: () => controller.setRate(r),
        })) },
        { key: 'play', title: t('player.playback'), options: [
          { key: 'repeat', kind: 'check', label: t('player.repeat'), detail: t('player.repeatDetail'), selected: snap.repeat, onSelect: () => controller.setRepeat(!snap.repeat) },
          { key: 'stats', kind: 'check', label: t('player.stats.toggle'), detail: t('player.stats.toggleDetail'), selected: statsOpen,
            onSelect: () => { close(); setStatsOpen(!statsOpen); } },
          // A phone has no room for its button.
          ...(canPip && narrow ? [{ key: 'pip', kind: 'action', icon: 'albums-outline', label: t(pip ? 'player.pipExit' : 'player.pip'), selected: false,
            onSelect: () => { close(); togglePip(); } } satisfies MenuOption] : []),
          ...(badMediaHere ? [{ key: 'bad', kind: 'action', icon: 'trash-bin-outline', label: t('badMedia.menu'), selected: false,
            onSelect: () => { close(); if (fullscreenElement()) exitFullscreen(); controller?.pause(); setBadMediaOpen(true); } } satisfies MenuOption] : []),
        ] },
      ];
    }
    return [];
  }, [menu, controller, snap.source, snap.audio, snap.subtitle, snap.subtitlePlan, snap.liveSubtitle, snap.subtitleOffset, snap.qualityCap, snap.network, snap.repeat, snap.rate, fit, insights, subtitleLook,
    canSearch, search.language, search.results, search.error, search.adding, search.message, translation.offered, translation.from, translation.progress,
    translation.message, statsOpen, pip, narrow, badMediaHere]); // eslint-disable-line react-hooks/exhaustive-deps

  // Skip intro / credits: from the segment's start, for 8 s or while the controls show.
  const enteredSegment = useRef<{ key: string | null; at: number }>({ key: null, at: 0 });
  const segment = snap.phase === 'playing' && snap.ready ? segmentAt(snap.segments, toTicks(snap.position)) : null;
  const segmentKey = segment ? `${segment.Type}:${segment.StartTicks}` : null;
  if (segmentKey !== enteredSegment.current.key) enteredSegment.current = { key: segmentKey, at: Date.now() };
  // JellyCrowd's control replaces Jellyfin's button while it shows (header.js: html.jc-outro-on .skipIntro).
  // A button only for the kinds this device asks about ("Proposer"); "Passer" ones are skipped by the controller.
  const showSkip = !!segment && snap.segmentActions[segment.Type as SegmentType] === 'AskToSkip' && !inCredits && !preroll && skipButtonVisible({ enteredAtMs: enteredSegment.current.at, nowMs: Date.now(), controlsVisible: visible });
  const creditsButton = inCredits && outroPlan && !creditsNext
    ? { label: t(outroPlan.mode === 'bonus' ? 'member.player.skipToBonus' : 'member.player.skipCredits'), seconds: outroPlan.seekSeconds }
    : null;

  const showNextCard = !asking && !preroll && !snap.live && !togetherMode && ((snap.phase === 'ended' && !!snap.next) || creditsNext);
  const pad = narrow ? 12 : 24;
  const togetherTitle = groupTitle(item);
  const barHeight = narrow ? 104 : 112;
  /** The picture over the position bar, in points. */
  const thumbWidth = narrow ? 144 : 208;
  // Where the picture is (object-fit: contain): subtitles sit in it, above the controls when they show.
  const video = videoRef.current;
  const picture = pictureBox(fit, { width: video?.videoWidth || 16, height: video?.videoHeight || 9 }, { width, height: windowHeight });
  // When it ends, played on from here: "Fin à 22:45".
  const endTime = duration > 0 && snap.phase === 'playing'
    ? new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(endsAt(new Date(), duration - snap.position))
    : null;
  const icon = narrow ? 24 : 28;
  const size = narrow ? 40 : 44;
  const cueSize = Math.round(Math.min(44, Math.max(16, picture.height * 0.05)));
  // How subtitles look on this device ("Lecture sur cet appareil"), over ViewLok's size.
  const look = subtitleLook;
  const cueStyle = subtitleCss(look, cueSize);
  // Their room: the picture less a thin margin, and less the controls while they show (the lines go over them).
  const margin = subtitleMargin(picture.height);
  const cueRoom = {
    left: Math.max(0, picture.aside) + margin, right: Math.max(0, picture.aside) + margin,
    top: Math.max(picture.below + margin, visible ? Math.max(insets.top, narrow ? 8 : 16) + (narrow ? 58 : size) + 8 : 0),
    bottom: Math.max(picture.below + margin, visible ? barHeight + insets.bottom + 8 : 0),
  };
  const place = subtitlePlace(look);
  // PGS subtitles (lib/playback/pgs.ts): their pictures where the disc put them, above the controls while they show.
  const pictures = usePictureSubtitles({
    track: snap.pictures, position: readPosition, offset: snap.subtitleOffset, fit,
    video: video?.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : null, screen: { width, height: windowHeight },
    floor: windowHeight - (visible ? barHeight + insets.bottom + 8 : 0),
  });
  // The volume as jellyfin-web shows it: a 0–100 level (lib/playback/volume.ts).
  const level = snap.muted ? 0 : volumeLevel(snap.volume);
  const volumeIcon = level === 0 ? 'volume-mute' : level < 50 ? 'volume-low' : 'volume-high';
  // Chapters and the previous episode where the bar has room for all its buttons, an episode's time and end
  // included (about 980 points); the keys work everywhere.
  const roomy = width >= 1100;
  const chapters = !preroll && (item?.Chapters?.length ?? 0) > 1;
  const { back: skipBack, forward: skipForward } = snap.skips;
  // Hidden controls fade out, then leave the page's focus order and its accessibility tree.
  const fade = {
    opacity: visible ? 1 : 0, visibility: visible ? 'visible' : 'hidden', pointerEvents: visible ? 'auto' : 'none',
    transition: visible ? 'opacity 200ms' : 'opacity 200ms, visibility 0s linear 200ms',
  } as const;

  return (
    <div
      className="lv-player"
      role="region"
      aria-label={t('player.label')}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') poke(); }}
      style={{
        position: 'fixed', inset: 0, background: '#000', overflow: 'hidden', zIndex: 20, cursor: visible ? 'default' : 'none',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', color: colors.text, userSelect: 'none',
      }}
    >
      <video ref={videoRef} className="lv-video" playsInline crossOrigin="anonymous" preload="auto"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, background: '#000' }} />
      <div aria-hidden onPointerUp={onSurface} onDoubleClick={() => toggleFullscreen()} style={{ position: 'absolute', inset: 0 }} />

      {pictures.map((p, i) => (
        <img key={i} data-testid="lv-picture-subtitle" src={p.uri} alt="" aria-hidden draggable={false}
          style={{ position: 'absolute', left: p.rect.x, top: p.rect.y, width: p.rect.width, height: p.rect.height, pointerEvents: 'none', transition: 'top 200ms' }} />
      ))}
      {/* The lines, placed in their room by the space around them (lib/playback/devicePrefs.ts subtitlePlace). */}
      <div className="lv-cue-room" aria-hidden
        style={{ position: 'absolute', ...cueRoom, display: 'flex', flexDirection: 'column', pointerEvents: 'none', transition: 'top 200ms, bottom 200ms' }}>
        <div style={{ flexGrow: place.above }} />
        <div style={{ display: 'flex', minHeight: 0 }}>
          <div style={{ flexGrow: place.left }} />
          <div ref={cuesRef} className="lv-cues"
            style={{ display: hasCues ? 'flex' : 'none', flexDirection: 'column', alignItems: 'center', minWidth: 0,
              gap: 2, ...cueStyle, lineHeight: 1.3, textAlign: 'center', whiteSpace: 'pre-line' } as CSSProperties} />
          {/* Changing their look with no line on screen: a line to see it on the picture. */}
          {menu === 'look' && !hasCues && (
            <div data-testid="lv-cue-sample" style={{ display: 'flex', minWidth: 0, ...cueStyle, lineHeight: 1.3, textAlign: 'center' } as CSSProperties}>
              <span className="lv-cue">{t('player.look.preview')}</span>
            </div>
          )}
          {/* Translated live: until the first lines come. */}
          {menu !== 'look' && !hasCues && translation.waiting && (
            <div data-testid="lv-cue-waiting" style={{ display: 'flex', minWidth: 0, ...cueStyle, lineHeight: 1.3, textAlign: 'center', opacity: 0.8 } as CSSProperties}>
              <span className="lv-cue">{t('player.translate.waiting')}</span>
            </div>
          )}
          <div style={{ flexGrow: place.right }} />
        </div>
        <div style={{ flexGrow: place.below }} />
      </div>

      {loading && snap.phase !== 'error' && (
        <div role="progressbar" aria-label={t('player.loading')} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <ActivityIndicator size="large" color={colors.accent} />
        </div>
      )}

      {snap.blocked && snap.phase === 'playing' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <button type="button" aria-label={t('player.play')} onClick={() => controller?.localPlay()}
            style={{ pointerEvents: 'auto', width: 84, height: 84, borderRadius: 42, background: colors.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
            <Ionicons name="play" size={40} color={colors.accentText} style={{ marginLeft: 4 }} />
          </button>
        </div>
      )}

      {/* Top: back, title */}
      <div onPointerEnter={() => setOverBars(true)} onPointerLeave={() => setOverBars(false)}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, display: 'flex', alignItems: 'center', gap: 8,
          padding: `${Math.max(insets.top, narrow ? 8 : 16)}px ${pad}px 32px`, background: 'linear-gradient(to bottom, rgba(0,0,0,0.75), rgba(0,0,0,0))', ...fade }}>
        <CtlButton label={t('player.back')} onPress={leave} size={size} icon={<Ionicons name="arrow-back" size={icon} color={colors.text} />} />
        {preroll && (
          <span role="heading" aria-level={1} style={{ fontSize: narrow ? 16 : 20, fontWeight: 800 }}>{t('member.player.preroll')}</span>
        )}
        {title && !preroll && (
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <span role="heading" aria-level={1} style={{ fontSize: narrow ? 16 : 20, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title.title}</span>
            {item?.Type === 'Episode' && title.subtitle && (
              <span style={{ fontSize: narrow ? 13 : 15, color: colors.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title.subtitle}</span>
            )}
            {snap.live && onAir.now?.Name && (
              <span style={{ fontSize: narrow ? 13 : 15, color: colors.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{onAir.now.Name}</span>
            )}
            {narrow && endTime && (
              <span style={{ fontSize: 13, color: colors.textDim, fontVariantNumeric: 'tabular-nums' }}>{t('player.endsAt', { time: endTime })}</span>
            )}
          </div>
        )}
        <span style={{ flex: 1 }} />
        {/* The TV mode: the controller's buttons and what they do (PadLegend.tsx). */}
        {WEB_TV && !preroll ? (
          <div style={{ flexShrink: 1, minWidth: 0, maxWidth: '62%' }}>
            <PadLegend episodes={hasPrevious || hasNext} leaving={!(shown && playingNow)} />
          </div>
        ) : null}
        {group ? (
          <CtlButton size={size} label={t('player.together.buttonCount', { count: Math.max(1, group.state.participants.length) })} onPress={() => setGroupOpen((o) => !o)}
            pressed={groupOpen} icon={<Ionicons name="people" size={icon - 2} color={group.state.phase === 'error' ? colors.danger : colors.accent} />} />
        ) : null}
        {item && !preroll && (
          <CtlButton size={size} label={isFavorite ? t('player.unfavorite') : t('player.favorite')} onPress={toggleFavorite} pressed={isFavorite}
            icon={<Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={icon - 2} color={isFavorite ? colors.accent : colors.text} />} />
        )}
      </div>

      {WEB_TV && quitAgain ? <QuitAgain /> : null}

      {showSkip && segment && (
        <button type="button" onClick={() => { controller?.seek(segment.EndTicks / TICKS_PER_SECOND); poke(); }}
          style={{ position: 'absolute', right: pad, bottom: (visible ? barHeight : 0) + insets.bottom + 24, zIndex: 3, display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '10px 18px', borderRadius: pill(999), background: 'rgba(7,13,10,0.85)', border: `1.5px solid ${colors.text}`, fontSize: 15, fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)', transition: 'bottom 200ms' }}>
          {t(SKIP_LABELS[segment.Type]!)}
          <Ionicons name="play-skip-forward" size={18} color={colors.text} />
        </button>
      )}

      {creditsButton && (
        <button type="button" onClick={() => { controller?.seek(creditsButton.seconds); poke(); }}
          style={{ position: 'absolute', right: pad, bottom: (visible ? barHeight : 0) + insets.bottom + 24, zIndex: 3, display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '10px 18px', borderRadius: pill(999), background: 'rgba(7,13,10,0.85)', border: `1.5px solid ${colors.text}`, fontSize: 15, fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)', transition: 'bottom 200ms' }}>
          {creditsButton.label}
          <Ionicons name="play-skip-forward" size={18} color={colors.text} />
        </button>
      )}

      {preroll && (
        <button type="button" onClick={endPreroll}
          style={{ position: 'absolute', right: pad, bottom: (visible ? barHeight : 0) + insets.bottom + 24, zIndex: 3, display: 'inline-flex', alignItems: 'center', gap: 8,
            padding: '10px 18px', borderRadius: pill(999), background: 'rgba(7,13,10,0.85)', border: `1.5px solid ${colors.text}`, fontSize: 15, fontWeight: 700 }}>
          {t('member.player.skipPreroll')}
          <Ionicons name="play-skip-forward" size={18} color={colors.text} />
        </button>
      )}

      {group && groupOpen ? (
        <TogetherPanel together={group} title={togetherTitle} top={insets.top + size + 20} right={pad} onClose={() => setGroupOpen(false)} />
      ) : null}
      {groupNotice ? (
        <div role="status" style={{ position: 'absolute', top: insets.top + size + 24, left: '50%', transform: 'translateX(-50%)', zIndex: 5, padding: '8px 16px',
          borderRadius: 999, background: 'rgba(12,18,15,0.9)', border: '1px solid rgba(255,255,255,0.14)', fontSize: 14, fontWeight: 600 }}>{groupNotice}</div>
      ) : null}

      {badMediaOpen && item ? (
        <BadMediaDialog itemId={item.Id} onClose={() => setBadMediaOpen(false)}
          title={item.Type === 'Episode' && item.SeriesName && item.ParentIndexNumber != null && item.IndexNumber != null
            ? `${item.SeriesName} · S${item.ParentIndexNumber}E${item.IndexNumber}` : item.Name ?? ''}
          onDone={(text) => {
            setBadMediaOpen(false);
            flash(text);
            router.replace(item.Type === 'Episode' && item.SeriesId ? itemHref(item.SeriesId) : '/');
          }} />
      ) : null}

      {browserTip && (
        <BrowserTipCard narrow={narrow} top={Math.max(insets.top, narrow ? 8 : 16) + (narrow ? 58 : size) + 12} onClose={() => setBrowserTip(false)} />
      )}

      {asking && snap.next && (
        <StillWatchingCard next={snap.next} episodes={snap.stillWatching ?? 0} narrow={narrow}
          onContinue={() => { setAsking(false); goNext(); }} onStop={leave} />
      )}

      {showNextCard && snap.next && (
        <NextEpisodeCard next={snap.next} queued={!!snap.queued}
          countdown={creditsNext ? outroLeft : countdown} total={creditsNext ? OUTRO_AUTO_SKIP_SECONDS : NEXT_EPISODE_COUNTDOWN_SECONDS} narrow={narrow}
          bottom={barHeight + insets.bottom + 12} onPlay={goNext} onCancel={() => (creditsNext ? setOutroCancelled(true) : setCancelled(true))} />
      )}

      {/* Bottom: position, then the buttons */}
      {snap.phase !== 'error' && (
        <div onPointerEnter={() => setOverBars(true)} onPointerLeave={() => setOverBars(false)}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: `40px ${pad}px ${Math.max(insets.bottom, narrow ? 6 : 12)}px`,
            background: 'linear-gradient(to top, rgba(0,0,0,0.8), rgba(0,0,0,0))', ...fade }}>
          {snap.live ? (
            // Live: no position to move to, what is on instead - its times and how far it is.
            <div data-testid="lv-live-line" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 32, minWidth: 0 }}>
              <span style={{ flex: 'none', fontSize: 12, fontWeight: 800, letterSpacing: 0.8, padding: '3px 8px', borderRadius: 4, background: colors.danger, color: '#fff' }}>
                {t('player.live.badge')}
              </span>
              {onAir.now && (
                <>
                  <span style={{ minWidth: 0, fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{onAir.now.Name}</span>
                  <span style={{ flex: 'none', fontSize: 14, color: colors.textDim, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {t('player.live.times', { start: hourOf(onAir.now.StartDate), end: hourOf(onAir.now.EndDate) })}
                  </span>
                  <span aria-hidden style={{ flex: 'none', width: narrow ? 48 : 96, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.25)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', height: '100%', width: `${Math.round(progressOf(onAir.now, onAir.at) * 100)}%`, background: colors.accent }} />
                  </span>
                </>
              )}
              {!narrow && onAir.next && (
                <span style={{ minWidth: 0, fontSize: 14, color: colors.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t('player.live.next', { time: hourOf(onAir.next.StartDate), title: onAir.next.Name ?? '' })}
                </span>
              )}
            </div>
          ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {narrow && <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{clock(snap.position)}</span>}
            <Slider
              label={t('player.seek')}
              value={snap.position}
              max={duration}
              step={SEEK_STEP}
              bigStep={60}
              valueText={t('player.seekValue', { time: clock(snap.position), total: clock(duration) })}
              buffered={snap.buffered}
              hoverText={clock}
              preview={trickplay ? { width: thumbWidth, render: (v) => <TrickplayThumb plan={trickplay} seconds={v} tiles={tiles} width={thumbWidth} /> } : undefined}
              onCommit={(v) => { controller?.seek(v); poke(); }}
              onActivity={poke}
              style={{ flex: 1 }}
            />
            {narrow && <span style={{ fontSize: 13, color: colors.textDim, fontVariantNumeric: 'tabular-nums' }}>{clock(duration)}</span>}
          </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: narrow ? 0 : 4, marginTop: 4 }}>
            <CtlButton size={size} label={snap.paused || snap.phase !== 'playing' ? t('player.play') : t('player.pause')} onPress={() => controller?.togglePlay()}
              shortcut={SHORTCUTS.playPause} icon={<Ionicons name={snap.paused || snap.phase !== 'playing' ? 'play' : 'pause'} size={icon} color={colors.text} />} />
            {roomy && chapters && (
              <CtlButton size={size} label={t('player.previousChapter')} onPress={() => run({ kind: 'previousChapter' }, null)} shortcut={SHORTCUTS.previousChapter}
                icon={<MaterialIcons name="undo" size={icon - 2} color={colors.text} />} />
            )}
            {!snap.live && (
              <CtlButton size={size} label={t('player.rewind', { seconds: num(skipBack) })} onPress={() => run({ kind: 'rewind' }, null)} shortcut={SHORTCUTS.rewind}
                icon={<MaterialIcons name={REPLAY_ICONS[skipBack] ?? 'fast-rewind'} size={icon} color={colors.text} />} />
            )}
            {!snap.live && (
              <CtlButton size={size} label={t('player.forward', { seconds: num(skipForward) })} onPress={() => run({ kind: 'fastForward' }, null)} shortcut={SHORTCUTS.fastForward}
                icon={<MaterialIcons name={FORWARD_ICONS[skipForward] ?? 'fast-forward'} size={icon} color={colors.text} />} />
            )}
            {roomy && chapters && (
              <CtlButton size={size} label={t('player.nextChapter')} onPress={() => run({ kind: 'nextChapter' }, null)} shortcut={SHORTCUTS.nextChapter}
                icon={<MaterialIcons name="redo" size={icon - 2} color={colors.text} />} />
            )}
            <CtlButton size={size} label={snap.muted ? t('player.unmute') : t('player.mute')} onPress={() => controller?.toggleMute()} shortcut={SHORTCUTS.mute}
              icon={<Ionicons name={volumeIcon} size={icon - 2} color={colors.text} />} />
            {!narrow && (
              <Slider label={t('player.volume')} value={level} max={100} step={VOLUME_LEVEL_STEP} valueText={`${level} %`}
                onCommit={(v) => controller?.setVolume(volumeOfLevel(v))} onScrub={(v) => controller?.setVolume(volumeOfLevel(v))} style={{ width: 96, marginRight: 12 }} />
            )}
            {!narrow && !snap.live && (
              <span style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {clock(snap.position)} <span style={{ color: colors.textDim }}>/ {clock(duration)}</span>
                {endTime ? <span style={{ color: colors.textDim }}> · {t('player.endsAt', { time: endTime })}</span> : null}
              </span>
            )}
            <span style={{ flex: 1 }} />
            {/* Live: channel down and up (PageDown, PageUp; a remote's channel keys), whatever the phase (a channel that failed too). */}
            {snap.live && snap.previous && (
              <CtlButton size={size} label={t('player.live.previousChannel')} onPress={goPrevious} shortcut={SHORTCUTS.previousChapter}
                icon={<Ionicons name="chevron-down" size={icon} color={colors.text} />} />
            )}
            {snap.live && snap.next && (
              <CtlButton size={size} label={t('player.live.nextChannel')} onPress={goNext} shortcut={SHORTCUTS.nextChapter}
                icon={<Ionicons name="chevron-up" size={icon} color={colors.text} />} />
            )}
            {!snap.live && roomy && snap.previous && snap.phase === 'playing' && !preroll && (
              <CtlButton size={size} label={t(snap.queued ? 'player.previousItem' : 'player.previousEpisode')} onPress={goPrevious} shortcut={SHORTCUTS.previousEpisode}
                icon={<Ionicons name="play-skip-back" size={icon - 2} color={colors.text} />} />
            )}
            {!snap.live && snap.next && snap.phase === 'playing' && (
              <CtlButton size={size} label={t(snap.queued ? 'player.nextItem' : 'player.nextEpisode')} onPress={goNext} shortcut={SHORTCUTS.nextEpisode}
                icon={<Ionicons name="play-skip-forward" size={icon - 2} color={colors.text} />} />
            )}
            {(subtitleOptions.length > 0 || canSearch) && (
              <CtlButton size={size} label={t('player.subtitles')} onPress={() => setMenu(menu === 'subtitles' ? null : 'subtitles')} expanded={menu === 'subtitles'} controls="lv-menu"
                icon={<MaterialIcons name={subtitlesOff ? 'subtitles-off' : 'subtitles'} size={icon} color={colors.text} />} />
            )}
            {audioOptions.length > 1 && (
              <CtlButton size={size} label={t('player.audio')} onPress={() => setMenu(menu === 'audio' ? null : 'audio')} expanded={menu === 'audio'} controls="lv-menu"
                icon={<MaterialIcons name="audiotrack" size={icon - 2} color={colors.text} />} />
            )}
            {canPip && !narrow && (
              <CtlButton size={size} label={t(pip ? 'player.pipExit' : 'player.pip')} onPress={togglePip} pressed={pip}
                icon={<MaterialIcons name="picture-in-picture-alt" size={icon - 2} color={pip ? colors.accent : colors.text} />} />
            )}
            <CtlButton size={size} label={t('player.settings')} onPress={() => setMenu(menu === 'settings' ? null : 'settings')} expanded={menu === 'settings'} controls="lv-menu"
              icon={<Ionicons name="settings-outline" size={icon - 2} color={colors.text} />} />
            {canFullscreen && (
              <CtlButton size={size} label={fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')} onPress={toggleFullscreen} shortcut={SHORTCUTS.fullscreen}
                icon={<Ionicons name={fullscreen ? 'contract' : 'expand'} size={icon - 2} color={colors.text} />} />
            )}
          </div>
        </div>
      )}

      {statsOpen && snap.phase !== 'error' && (() => {
        // What the <video> says, read as the player draws (its state changes several times a second).
        const quality = video?.getVideoPlaybackQuality?.();
        const loaded = snap.buffered.find((r) => r.start <= snap.position + 0.5 && r.end >= snap.position);
        const top = Math.max(insets.top, narrow ? 8 : 16) + (narrow ? 58 : size) + 12;
        return (
          <StatsPanel top={top} left={pad} maxHeight={Math.max(160, windowHeight - top - barHeight - insets.bottom - 16)} onClose={() => setStatsOpen(false)}
            sections={playbackStats({
              method: snap.method, delivery: snap.delivery, source: snap.source, audio: snap.audio, subtitle: snap.subtitle, session: statsSession,
              player: { width: Math.round(width), height: Math.round(windowHeight) },
              picture: video?.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : null,
              frames: quality ? { dropped: quality.droppedVideoFrames, total: quality.totalVideoFrames } : null,
              ahead: loaded ? loaded.end - snap.position : null,
            })} />
        );
      })()}

      {indicator && snap.phase !== 'error' && (
        <div aria-hidden data-indicator={indicator}
          style={{ position: 'absolute', top: Math.max(insets.top, narrow ? 8 : 16) + size + 16, right: pad, zIndex: 4, minWidth: 120, padding: '14px 18px',
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, borderRadius: radius.md, background: 'rgba(0,0,0,0.8)',
            backdropFilter: 'blur(5px)', pointerEvents: 'none' }}>
          {indicator === 'volume' ? (
            <>
              <Ionicons name={volumeIcon} size={40} color={colors.text} />
              <div style={{ width: 96, height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
                <div style={{ width: `${level}%`, height: '100%', borderRadius: 3, background: colors.accent }} />
              </div>
            </>
          ) : (
            <>
              <Ionicons name="speedometer-outline" size={40} color={colors.text} />
              <span style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{rateText(snap.rate)}</span>
            </>
          )}
        </div>
      )}

      {menu && (
        <Menu key={menu} id="lv-menu" title={t(MENU_TITLES[menu])}
          back={menu === 'look' || menu === 'search' ? { label: t(menu === 'look' ? 'player.look.back' : 'player.subSearch.back'), icon: 'chevron-back', onPress: () => setMenu('subtitles') }
            : menu === 'searchLanguage' ? { label: t('player.subSearch.languagesBack'), icon: 'chevron-back', onPress: () => setMenu('search') } : undefined}
          tool={menu === 'look' ? { label: t('player.look.reset'), icon: 'refresh', disabled: isDefaultLook(subtitleLook), onPress: () => changeLook(DEFAULT_LOOK) } : undefined}
          header={menu === 'look' && narrow ? (
            // On a phone the menu covers the lines: they are shown in it too, on a small picture, at their place.
            <div aria-hidden className="lv-player-look" style={{ margin: '0 12px 6px', height: 112, padding: 6, borderRadius: 8, display: 'flex', flexDirection: 'column',
              background: 'linear-gradient(160deg, #3a4f63 0%, #14202b 60%, #0a0f14 100%)' }}>
              <div style={{ flexGrow: place.above }} />
              <div style={{ display: 'flex', minHeight: 0 }}>
                <div style={{ flexGrow: place.left }} />
                <div style={{ minWidth: 0, textAlign: 'center', ...subtitleCss(subtitleLook, 15), lineHeight: 1.3 } as CSSProperties}>
                  <span className="lv-cue">{t('player.look.preview')}</span>
                </div>
                <div style={{ flexGrow: place.right }} />
              </div>
              <div style={{ flexGrow: place.below }} />
            </div>
          ) : undefined}
          width={menu === 'look' ? 372 : menu === 'search' ? 420 : undefined}
          sections={menuSections} onClose={() => setMenu(null)} sheet={narrow} bottom={barHeight + insets.bottom} right={pad} />
      )}

      {snap.phase === 'error' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,0.6)' }}>
          <div role="alert" style={{ maxWidth: 440, width: '100%', background: colors.surface, border: `1px solid ${colors.border}`, borderRadius: radius.lg, padding: 24,
            display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span style={{ fontSize: 20, fontWeight: 800 }}>{t('player.errors.title')}</span>
            <span style={{ fontSize: 15, lineHeight: '22px', color: colors.textDim }}>{snap.error}</span>
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => controller?.retry()}
                style={{ background: colors.accent, color: colors.accentText, fontWeight: 700, fontSize: 15, padding: '10px 18px', borderRadius: radius.md }}>
                {t('common.retry')}
              </button>
              <button type="button" onClick={leave}
                style={{ background: colors.surfaceHigh, color: colors.text, fontWeight: 600, fontSize: 15, padding: '10px 18px', borderRadius: radius.md }}>
                {t('player.back')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
