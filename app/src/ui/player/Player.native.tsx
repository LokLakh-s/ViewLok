// The native app's player (Android): the video full screen in landscape, the system's bars hidden, the screen kept
// on; its controls over it, shown by a tap and hidden after a few seconds while it plays. The playing itself is the
// web's (lib/playback/controller.ts: PlaybackInfo, the reports to Jellyfin, the tracks, the segments, the next
// episode), with ExoPlayer as its engine (lib/playback/nativeEngine.ts) and a profile from the device's decoders
// (lib/playback/nativeProfile.ts). The web's player is Player.tsx (Metro picks this file on Android).
//
// Here: play and pause, the member's jump lengths back and forward, the seek bar, the audio and subtitle tracks and
// the subtitles' shift, "Réglages" as on the web (quality, the picture's fit, the speed, repeat), "Passer l'intro"
// (and the other segments), the next episode (its button, and at the end its card with a countdown when the member
// lets episodes follow), the subtitles drawn over the picture, Android's back button, the picture in a small window
// over other apps (« Image dans l'image », by its button only, as jellyfin-web), subtitles searched and added from
// their sheet (asked 12/10/2026, useSubtitleSearch.ts), the picture of a moment over the seek bar while a finger moves
// it, « Statistiques de lecture » in "Réglages" (asked 20/10/2026: Trickplay.native.tsx, StatsPanel.native.tsx). Not
// yet: local intros (which JellyCrowd keeps to the web by default).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, Dimensions, Image, Modal, ScrollView, StatusBar, Text, useWindowDimensions, View, type GestureResponderEvent,
  type LayoutChangeEvent, type TextStyle,
} from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { VideoView } from 'expo-video';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as NavigationBar from 'expo-navigation-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { locale, num, t, type Key } from '@/i18n';
import { decoders } from '../../../modules/lokview-media';
import { sessionStore } from '@/lib/auth/store';
import { jellyfinUrl } from '@/lib/config';
import { deviceInfo } from '@/lib/device';
import { formatClock, TICKS_PER_SECOND } from '@/lib/format';
import { jellyfin } from '@/lib/jellyfin';
import { INITIAL_SNAPSHOT, MAX_SUBTITLE_OFFSET, PlaybackController, SUBTITLE_OFFSET_STEPS, type PlayerSnapshot } from '@/lib/playback/controller';
import { PICTURE_FITS, readPictureFit, writePictureFit, type PictureFit } from '@/lib/playback/display';
import { NEXT_EPISODE_COUNTDOWN_SECONDS } from '@/lib/playback/episodes';
import { stillWatching } from '@/lib/playback/stillWatching';
import { handOff, takeHandoff } from '@/lib/playback/handoff';
import { readQueue, type QueueSpot } from '@/lib/playback/queue';
import { createNativeEngine, type NativeEngine } from '@/lib/playback/nativeEngine';
import { offline } from '@/lib/offline/store';
import { buildNativeProfile, nativeCaps } from '@/lib/playback/nativeProfile';
import { probeCaps } from '@/lib/playback/profile';
import { toTicks } from '@/lib/playback/progress';
import { QUALITY_CAPS } from '@/lib/playback/quality';
import { DEFAULT_LOOK, readDevicePrefs, subtitlePlace, subtitleTextStyle, updateDevicePrefs, type SegmentType, type SubtitleLook } from '@/lib/playback/devicePrefs';
import { glyphLook, isDefaultLook, lookGroups, lookSliders, lookSummary } from '@/lib/playback/subtitleLookChoices';
import { segmentAt, SKIP_LABELS } from '@/lib/playback/segments';
import { PLAYBACK_RATES } from '@/lib/playback/shortcuts';
import { NO_SUBTITLE } from '@/lib/playback/stream';
import { languageName, trackOptions, type TrackHints, type TrackInsight } from '@/lib/playback/tracks';
import { subtitles as subtitleCalls } from '@/lib/subtitles';
import { cueTextAt } from '@/lib/playback/vtt';
import { playbackStats } from '@/lib/playback/stats';
import { trickplayPlan, type TrickplayPlan } from '@/lib/playback/trickplay';
import { itemHref, liveHref, playerHref } from '@/lib/routes';
import { progressOf } from '@/lib/liveTv';
import { useNowNext } from './live';
import { usePictureSubtitles } from './usePictureSubtitles';
// The player stays dark whatever the theme (ui/theme.ts playerColors).
import { playerColors as colors, font, radius, space } from '../theme';
import { LevelSlider } from '../LevelSlider';
import { reportPlayback } from '@/lib/report/playback';
import { subtitleFacts, useSubtitleSearch } from './useSubtitleSearch';
import { useSubtitleTranslation } from './useSubtitleTranslation';
import { StatsPanel } from './StatsPanel';
import { TrickplayThumb, useTrickplayTiles } from './Trickplay';
import { useSessionStats } from './useSessionStats';
import { TogetherPanel } from './TogetherPanel';
import { useTogether } from './useTogether';
import { flash } from '@/lib/flash';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { BadMediaDialog } from '../badMedia/BadMediaDialog';

const HIDE_AFTER_MS = 4000;
/** "1:02:03" for a time in seconds (formatClock takes Jellyfin's ticks). */
const clock = (seconds: number) => formatClock(seconds * TICKS_PER_SECOND);
const noSubscribe = () => () => {};
const initial = () => INITIAL_SNAPSHOT;
/** No browser to ask: the native profile answers instead (deps.profile); these only fill the type. */
const NO_BROWSER = probeCaps({ canPlayType: () => '', appleMobile: false });

export interface PlayerProps {
  itemId: string;
  startSeconds: number;
  requested: TrackHints;
  userId: string;
  /** A live TV channel (/player/[id]?live=1): back to "TV en direct" when there is no page behind. */
  live?: boolean;
  /** « Regarder ensemble » (useTogether.ts): "new" to make a group with this video, a friend's group id to join it. */
  together?: string | null;
  /** The play queue the video is in, and its place there (lib/playback/queue.ts). */
  queue?: QueueSpot | null;
}

type Sheet = 'audio' | 'subtitles' | 'look' | 'search' | 'searchLanguage' | 'settings';
const SHEET_TITLES: Record<Sheet, Key> = {
  audio: 'player.audio', subtitles: 'player.subtitles', look: 'player.look.title', search: 'player.subSearch.title', searchLanguage: 'player.subSearch.languagesTitle',
  settings: 'player.settings',
};

function RoundButton({ icon, label, onPress, size = 52 }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress(): void; size?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.35)' })}>
      <Ionicons name={icon} size={Math.round(size * 0.55)} color="#fff" />
    </Pressable>
  );
}

function TextButton({ label, icon, material, onPress }: {
  label: string; icon?: keyof typeof Ionicons.glyphMap; material?: keyof typeof MaterialIcons.glyphMap; onPress(): void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: radius.md,
        backgroundColor: pressed ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.45)' })}>
      {icon ? <Ionicons name={icon} size={18} color="#fff" /> : null}
      {material ? <MaterialIcons name={material} size={18} color="#fff" /> : null}
      <Text style={{ color: '#fff', fontSize: font.body, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** The picture over the seek bar while a finger moves it, in points. */
const THUMB_WIDTH = 176;

/**
 * The seek bar: a finger presses or slides along it; the time follows under it until it lifts, and the picture of that
 * moment above it when Jellyfin made them (`trickplay`).
 */
function SeekBar({ position, duration, buffered, trickplay, onScrub, onCommit }: {
  position: number; duration: number; buffered: number; trickplay: TrickplayPlan | null; onScrub(s: number | null): void; onCommit(s: number): void;
}) {
  const width = useRef(1);
  const tiles = useTrickplayTiles(trickplay);
  const [drag, setDrag] = useState<number | null>(null);
  const at = (e: GestureResponderEvent) => Math.min(1, Math.max(0, e.nativeEvent.locationX / width.current)) * duration;
  const shown = drag ?? position;
  const ratio = duration > 0 ? Math.min(1, shown / duration) : 0;
  const loaded = duration > 0 ? Math.min(1, buffered / duration) : 0;
  return (
    <View accessibilityRole="adjustable" accessibilityLabel={t('player.seek')} accessibilityValue={{ text: t('player.seekValue', { time: clock(shown), total: clock(duration) }) }}
      onLayout={(e: LayoutChangeEvent) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}
      onStartShouldSetResponder={() => duration > 0} onMoveShouldSetResponder={() => duration > 0}
      onResponderGrant={(e) => { const s = at(e); setDrag(s); onScrub(s); }}
      onResponderMove={(e) => { const s = at(e); setDrag(s); onScrub(s); }}
      onResponderRelease={(e) => { const s = at(e); setDrag(null); onScrub(null); onCommit(s); }}
      onResponderTerminate={() => { setDrag(null); onScrub(null); }}
      style={{ height: 36, justifyContent: 'center' }}>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' }}>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${loaded * 100}%`, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${ratio * 100}%`, borderRadius: 2, backgroundColor: colors.accent }} />
      </View>
      <View style={{ position: 'absolute', left: `${ratio * 100}%`, marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.accent }} />
      {drag !== null && trickplay ? (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 40,
          left: Math.min(Math.max(0, width.current - THUMB_WIDTH), Math.max(0, ratio * width.current - THUMB_WIDTH / 2)) }}>
          <TrickplayThumb plan={trickplay} seconds={drag} tiles={tiles} width={THUMB_WIDTH} />
        </View>
      ) : null}
    </View>
  );
}

interface SheetOption {
  key: string;
  label: string;
  detail?: string | null;
  /** A choice among others (default), a box to tick, or an action. */
  kind?: 'radio' | 'check' | 'action';
  selected: boolean;
  disabled?: boolean;
  /** The sheet stays open after it (the web's menus do the same: a shift, a speed, a fit). */
  stays?: boolean;
  /** An action's icon, where a choice has its circle. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** The action to prefer, put forward: its label and icon in the accent colour, bold ("Rechercher des sous-titres"). */
  emphasis?: boolean;
  /** In a section of chips: a colour shown instead of the label (said to a screen reader); "transparent": none. */
  swatch?: string;
  /** In a section of chips: this text in this style instead of the label (a size, a shadow, a font). */
  glyph?: { text: string; style: TextStyle };
  /** In a section of chips: shorter words to show ("+1 s"), the label staying what a screen reader says. */
  short?: string;
  onPick(): void;
}

interface SheetSlider {
  key: string;
  label: string;
  /** The label shown on its left ("Hauteur"). */
  caption?: boolean;
  value: number;
  min?: number;
  max: number;
  step: number;
  bigStep?: number;
  mark?: number;
  valueText: string;
  showValue?: boolean;
  onScrub(value: number): void;
  onCommit(value: number): void;
}

interface SheetSection {
  key: string;
  title?: string;
  /** Shown after the title: the current choice of chips that say no words. */
  value?: string;
  /** Before the options. */
  sliders?: SheetSlider[];
  options: SheetOption[];
  /** 'chips': side by side, as words, colours or samples (the subtitles' appearance, the offset's steps). */
  layout?: 'list' | 'chips';
}

/** A button of the title row (back, a tool). */
interface SheetButton {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  onPress(): void;
}

/** A colour light enough for a dark check over it. */
function light(color: string): boolean {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!hex) return false;
  const [r, g, b] = hex.slice(1).map((h) => parseInt(h, 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 150;
}

/** A section's choices side by side: words in pills, colours in dots, or samples of a style in tiles. */
function Chips({ options }: { options: SheetOption[] }) {
  return (
    // Dots and samples shrink to stay on one row; words wrap.
    <View style={{ flexDirection: 'row', flexWrap: options.every((o) => o.swatch || o.glyph || o.short) ? 'nowrap' : 'wrap', alignItems: 'center', gap: 6,
      paddingHorizontal: space.lg, paddingBottom: space.sm }}>
      {options.map((o) => {
        const kind = o.kind ?? 'radio';
        const role = kind === 'action' ? 'button' : kind === 'check' ? 'checkbox' : 'radio';
        const state = { checked: kind === 'action' ? undefined : o.selected, disabled: o.disabled };
        if (o.swatch) {
          const none = o.swatch === 'transparent';
          // ViewLok's see-through box: as it looks over a grey picture, apart from black.
          const fill = o.swatch.startsWith('rgba(') ? '#4d4d4d' : o.swatch;
          return (
            <Pressable key={o.key} accessibilityRole={role} accessibilityState={state} accessibilityLabel={o.label} onPress={o.onPick} hitSlop={3}
              style={{ flexGrow: 0, flexShrink: 1, flexBasis: 28, minWidth: 18, aspectRatio: 1, borderRadius: 14, backgroundColor: fill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                borderWidth: o.selected ? 3 : 1, borderColor: o.selected ? colors.accent : 'rgba(255,255,255,0.35)' }}>
              {/* None: the dot crossed out. */}
              {none ? <View style={{ position: 'absolute', width: 36, height: 2, backgroundColor: '#e5484d', transform: [{ rotate: '-45deg' }] }} /> : null}
              {o.selected ? <Ionicons name="checkmark" size={15} color={none ? colors.text : light(fill) ? '#000' : '#fff'} /> : null}
            </Pressable>
          );
        }
        if (o.glyph) {
          return (
            <Pressable key={o.key} accessibilityRole={role} accessibilityState={state} accessibilityLabel={o.label} onPress={o.onPick}
              style={({ pressed }) => ({ flexGrow: 0, flexShrink: 1, flexBasis: 40, minWidth: 30, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                borderWidth: o.selected ? 2 : 1, borderColor: o.selected ? colors.accent : colors.border,
                backgroundColor: pressed || o.selected ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)' })}>
              <Text numberOfLines={1} style={o.glyph.style}>{o.glyph.text}</Text>
            </Pressable>
          );
        }
        const on = o.selected && kind !== 'action';
        return (
          <Pressable key={o.key} accessibilityRole={role} accessibilityState={state} accessibilityLabel={o.label} onPress={o.onPick} disabled={o.disabled}
            style={({ pressed }) => ({ paddingHorizontal: space.md, paddingVertical: 6, borderRadius: 16, borderWidth: 1, opacity: o.disabled ? 0.45 : 1,
              borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accent : pressed ? colors.surfaceHigh : 'rgba(255,255,255,0.06)' })}>
            <Text style={{ color: on ? colors.accentText : colors.text, fontSize: font.small + 1, fontWeight: on ? '700' : '500', fontVariant: ['tabular-nums'] }}>{o.short ?? o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SheetTitleButton({ button }: { button: SheetButton }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={button.label} accessibilityState={{ disabled: button.disabled }} disabled={button.disabled} onPress={button.onPress} hitSlop={6}
      style={({ pressed }) => ({ width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', opacity: button.disabled ? 0.4 : 1,
        backgroundColor: pressed ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name={button.icon} size={22} color={colors.text} />
    </Pressable>
  );
}

/**
 * Choices from the bottom of the screen, in sections as the web's menus (tracks, the subtitles' shift, Réglages); or,
 * for the subtitles' look, a panel on the right that leaves the picture undimmed, its lines seen as they change.
 */
function OptionsSheet({ title, back, tool, side, header, sections, onClose }: {
  title: string; back?: SheetButton; tool?: SheetButton; side?: boolean; header?: ReactNode; sections: SheetSection[]; onClose(): void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose} supportedOrientations={['landscape', 'landscape-left', 'landscape-right', 'portrait']}>
      <Pressable accessible={false} onPress={onClose}
        style={{ flex: 1, backgroundColor: side ? 'transparent' : 'rgba(0,0,0,0.6)', justifyContent: side ? 'center' : 'flex-end', alignItems: side ? 'flex-end' : 'center' }}>
        <Pressable accessible={false} onPress={() => {}} style={side
          ? { width: '44%', minWidth: 300, maxWidth: 420, height: '100%', backgroundColor: 'rgba(16,26,21,0.96)', borderTopLeftRadius: radius.lg, borderBottomLeftRadius: radius.lg,
            paddingTop: Math.max(insets.top, space.sm), paddingBottom: Math.max(insets.bottom, space.sm), paddingRight: insets.right }
          : { width: '100%', maxWidth: 560, maxHeight: '85%', backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingVertical: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: back || tool ? space.sm : space.lg, paddingBottom: space.sm }}>
            {back ? <SheetTitleButton button={back} /> : null}
            <Text accessibilityRole="header" numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: font.body + 2, fontWeight: '800' }}>{title}</Text>
            {tool ? <SheetTitleButton button={tool} /> : null}
          </View>
          {header}
          <ScrollView>
            {sections.map((section) => (
              <View key={section.key}>
                {section.title ? (
                  <Text accessibilityRole="header" numberOfLines={1} style={{ color: colors.textDim, fontSize: font.small, fontWeight: '700', paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xs }}>
                    {section.title}{section.value ? <Text style={{ color: colors.text, fontWeight: '500' }}>{`  ${section.value}`}</Text> : null}
                  </Text>
                ) : null}
                {section.sliders?.map((sl) => (
                  <View key={sl.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg }}>
                    {sl.caption ? <Text style={{ width: 84, color: colors.text, fontSize: font.small }}>{sl.label}</Text> : null}
                    <View style={{ flex: 1 }}>
                      <LevelSlider player label={sl.label} value={sl.value} min={sl.min} max={sl.max} step={sl.step} bigStep={sl.bigStep} mark={sl.mark}
                        valueText={sl.valueText} onScrub={sl.onScrub} onCommit={sl.onCommit} />
                    </View>
                    {sl.showValue ? <Text style={{ width: 76, textAlign: 'right', color: colors.textDim, fontSize: font.small }}>{sl.valueText}</Text> : null}
                  </View>
                ))}
                {section.layout === 'chips' ? <Chips options={section.options} /> : section.options.map((o) => {
                  const kind = o.kind ?? 'radio';
                  const icon = kind === 'action' ? o.icon ?? null : kind === 'check' ? (o.selected ? 'checkbox' : 'square-outline') : o.selected ? 'radio-button-on' : 'radio-button-off';
                  return (
                    <Pressable key={o.key} accessibilityRole={kind === 'action' ? 'button' : kind === 'check' ? 'checkbox' : 'radio'}
                      accessibilityState={{ checked: kind === 'action' ? undefined : o.selected, disabled: o.disabled }}
                      accessibilityLabel={o.detail ? `${o.label}, ${o.detail}` : o.label} disabled={o.disabled}
                      onPress={() => { o.onPick(); if (!o.stays) onClose(); }}
                      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg,
                        opacity: o.disabled ? 0.45 : 1, backgroundColor: pressed ? colors.surfaceHigh : 'transparent' })}>
                      {icon ? <Ionicons name={icon} size={20} color={o.selected || o.emphasis ? colors.accent : colors.textDim} /> : null}
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: o.emphasis ? colors.accent : colors.text, fontSize: font.body,
                          fontWeight: (o.selected && kind !== 'action') || o.emphasis ? '700' : '500' }}>{o.label}</Text>
                        {o.detail ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{o.detail}</Text> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function Player({ itemId, startSeconds, requested, userId, live: liveTv = false, together: togetherMode = null, queue: queueSpot = null }: PlayerProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  useKeepAwake();
  const engine = useMemo<NativeEngine>(() => createNativeEngine(), []);
  const controller = useMemo(() => new PlaybackController({
    client: jellyfin, server: jellyfinUrl(), deviceId: deviceInfo().deviceId, token: () => sessionStore.token(), userId,
    caps: NO_BROWSER, profile: ({ maxBitrate }) => buildNativeProfile(nativeCaps(decoders()), { maxBitrate }), engine,
    onProblem: reportPlayback,
    screenPixels: () => { const s = Dimensions.get('screen'); return Math.max(s.width, s.height) * s.scale; },
    // A copy kept on the phone plays from there (lib/offline/).
    offline: offline.available ? offline : undefined,
  }), [engine, userId]);
  /** How subtitles look on this device ("Réglages → Lecture sur cet appareil", or the subtitles' sheet here). */
  const [subtitleLook, setSubtitleLook] = useState(() => readDevicePrefs().subtitles);
  /** A change made in the sheet: shown at once, kept on this device (not while a slider is dragged: when let go). */
  const changeLook = (patch: Partial<SubtitleLook>, keep = true) => {
    const next = { ...subtitleLook, ...patch };
    setSubtitleLook(next);
    if (keep) updateDevicePrefs({ subtitles: next });
  };
  const snap: PlayerSnapshot = useSyncExternalStore(controller?.subscribe ?? noSubscribe, controller?.getSnapshot ?? initial);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  // The engine's own changes the snapshot does not carry (the subtitles' cues).
  const [, setTick] = useState(0);
  useEffect(() => engine.subscribe((e) => { if (e.type === 'state') setTick((n) => n + 1); }), [engine]);

  // Full screen: landscape, the system's bars hidden (a swipe shows them for a moment); all back on leaving.
  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    void NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    return () => {
      void ScreenOrientation.unlockAsync().catch(() => {});
      void NavigationBar.setVisibilityAsync('visible').catch(() => {});
    };
  }, []);

  useEffect(() => {
    stillWatching.opened();
    const carried = takeHandoff(itemId);
    const queueIds = queueSpot ? readQueue(queueSpot.key) : null;
    // The copies on the phone read first: one of this video plays without the network.
    void offline.load().then(() => controller.start({ itemId, startSeconds, requested, carried, queue: queueIds ? { ids: queueIds, at: queueSpot!.at } : null }));
    return () => {
      controller.dispose(); // the engine with it
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one player per mount (the route keys it)

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(liveTv ? '/live-tv' : itemHref(itemId));
  }, [router, itemId, liveTv]);
  /** The next episode with the tracks playing now; live, the channel after or before. */
  const goTo = useCallback((which: 'next' | 'previous') => {
    const target = snapRef.current[which];
    if (!target) return;
    if (snapRef.current.live) {
      router.replace(liveHref(target.Id));
      return;
    }
    handOff(target.Id, controller.currentTracks());
    // In a play queue: the next or previous place in it.
    const place = snapRef.current.queued?.[which];
    router.replace(playerHref(target.Id, undefined, queueSpot && place != null ? { key: queueSpot.key, at: place } : undefined));
  }, [controller, router, queueSpot]);
  const goNext = useCallback(() => goTo('next'), [goTo]);
  const goPrevious = useCallback(() => goTo('previous'), [goTo]);
  /** The next episode by itself, at the end of this one (« Tu regardes toujours ? » counts it). */
  const chainNext = useCallback(() => {
    stillWatching.chained();
    goTo('next');
  }, [goTo]);

  // ------------------------------------------------------------ picture in picture
  const view = useRef<VideoView>(null);
  const [pip, setPip] = useState(false);

  // ------------------------------------------------------------ the seek bar's pictures, « Statistiques de lecture »
  const trickplay = useMemo(() => (snap.live ? null : trickplayPlan(snap.item, snap.source?.Id)), [snap.live, snap.item, snap.source?.Id]);
  const [statsOpen, setStatsOpen] = useState(false);
  // « Mauvais média » (lib/badMedia.ts, 12/11/2026): a movie's or an episode's, from « Réglages », the playback paused;
  // reported, the player leaves the media, now gone.
  const { access } = useCatalogAccess();
  const badMediaHere = access.kind === 'visible' && access.badMedia === true && !liveTv && (snap.item?.Type === 'Movie' || snap.item?.Type === 'Episode');
  const [badMediaOpen, setBadMediaOpen] = useState(false);
  const statsSession = useSessionStats(statsOpen, deviceInfo().deviceId, snap.item?.Id ?? null);

  // ------------------------------------------------------------ controls
  const [shown, setShown] = useState(true);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShown(false), HIDE_AFTER_MS);
  }, []);
  useEffect(() => { poke(); return () => { if (hideTimer.current) clearTimeout(hideTimer.current); }; }, [poke]);
  const playingNow = snap.phase === 'playing' && snap.ready && !snap.paused;
  const visible = shown || !playingNow || sheet !== null || scrub !== null;

  // Android's back button: a sheet first, then the player.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheet) setSheet(null);
      else leave();
      return true;
    });
    return () => sub.remove();
  }, [sheet, leave]);

  // ------------------------------------------------------------ the end: the next episode, or back
  // Together, the group decides what plays: nothing chains by itself.
  // A play queue goes on by itself (the member asked for all of it); episodes as the member set it.
  const autoNext = (!!snap.queued || snap.config.EnableNextEpisodeAutoPlay !== false) && !togetherMode;
  const [cancelled, setCancelled] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  // « Tu regardes toujours ? » (lib/playback/stillWatching.ts): asked where the next episode would start by itself.
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (snap.phase === 'ended' && snap.nextChecked && !snap.next) leave();
  }, [snap.phase, snap.nextChecked, snap.next, leave]);
  useEffect(() => {
    if (snap.phase !== 'ended') setCancelled(false);
    if (snap.phase !== 'ended' || snap.live || !snap.next || !autoNext || cancelled || asking) {
      setCountdown(null);
      return undefined;
    }
    if (stillWatching.mustAsk(snapRef.current.stillWatching)) {
      setCountdown(null);
      setAsking(true);
      return undefined;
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
  }, [snap.phase, snap.next, autoNext, cancelled, asking, chainNext]);

  // ------------------------------------------------------------ segments ("Passer l'intro"…)
  const segment = snap.ready ? segmentAt(snap.segments, toTicks(snap.position)) : null;
  // A button only for the kinds this device asks about ("Proposer"); "Passer" ones are skipped by the controller.
  const skipKey = segment && snap.segmentActions[segment.Type as SegmentType] === 'AskToSkip' ? SKIP_LABELS[segment.Type] : undefined;

  // ------------------------------------------------------------ what is drawn
  // Live: what the channel shows now and next (in place of the seek bar).
  const onAir = useNowNext(liveTv ? itemId : null);
  const hourOf = (iso: string | undefined) => (iso ? new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
  const title = snap.item?.Type === 'Episode' && snap.item.SeriesName ? `${snap.item.SeriesName} · ${snap.item.Name ?? ''}`
    : snap.live && onAir.now?.Name ? `${snap.item?.Name ?? ''} · ${onAir.now.Name}` : snap.item?.Name ?? '';
  // « Regarder ensemble » (useTogether.ts): the group, its panel (open at first for the one who made it).
  const group = useTogether(controller, snap, togetherMode, title);
  const [groupOpen, setGroupOpen] = useState(togetherMode === 'new');
  const { cues, offset } = engine.subtitles();
  const subtitlesOff = snap.subtitle === NO_SUBTITLE && !snap.liveSubtitle;
  const subtitleText = !subtitlesOff && cues.length ? cueTextAt(cues, snap.position, offset) : '';
  const bufferedEnd = snap.buffered.reduce((end, r) => Math.max(end, r.end), 0);
  const audioOptions = trackOptions(snap.source, 'Audio');
  // What ViewLok's server read of the text tracks, as on the web: their language when the file says none, SDH, and
  // those it translated ("Français (auto)"); asked again when tracks are added.
  const sourceKey = snap.item && snap.source ? `${snap.item.Id}|${snap.source.Id}|${snap.source.MediaStreams?.length ?? 0}` : null;
  const [insights, setInsights] = useState<{ key: string; tracks: Record<number, TrackInsight> } | null>(null);
  useEffect(() => {
    const source = snap.source;
    const playing = snap.item;
    if (!sourceKey || !source || !playing || liveTv) return undefined;
    if (!(source.MediaStreams ?? []).some((m) => m.Type === 'Subtitle' && m.IsTextSubtitleStream)) return undefined;
    const ask = new AbortController();
    subtitleCalls.insights(playing.Id, source.Id, ask.signal).then((tracks) => setInsights({ key: sourceKey, tracks }), () => {});
    return () => ask.abort();
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const subtitleOptions = trackOptions(snap.source, 'Subtitle', insights?.key === sourceKey ? insights.tracks : undefined);
  // Subtitles found and added here: for a film or an episode (what the providers know).
  const canSearch = snap.item?.Type === 'Movie' || snap.item?.Type === 'Episode';
  const search = useSubtitleSearch({
    itemId: canSearch && snap.item ? snap.item.Id : null, open: sheet === 'search' || sheet === 'searchLanguage', controller,
    // Once shown: their sheet, the new track chosen (unless the member closed the search meanwhile).
    onShown: () => setSheet((s) => (s === 'search' ? 'subtitles' : s)),
  });
  // « Traduire en français (auto) » (asked 17/11/2026): translated by the server while the member watches.
  const translation = useSubtitleTranslation({
    itemId: canSearch && snap.item ? snap.item.Id : null, mediaSourceId: snap.source?.Id ?? null, open: sheet === 'subtitles', live: snap.liveSubtitle !== null, controller,
  });
  const loading = snap.phase === 'loading' || snap.switching || (snap.phase === 'playing' && (!snap.ready || snap.waiting));

  // How the picture fills the screen: this device's choice, as on the web.
  const [fit, setFit] = useState<PictureFit>(() => readPictureFit());
  const chooseFit = (next: PictureFit) => {
    setFit(next);
    writePictureFit(next);
  };
  // PGS subtitles (lib/playback/pgs.ts): their pictures where the disc put them, above the controls while they show.
  const readPosition = useCallback(() => engine.player.currentTime, [engine]);
  const screen = useWindowDimensions();
  const videoStream = snap.source?.MediaStreams?.find((m) => m.Type === 'Video');
  const pictures = usePictureSubtitles({
    track: snap.pictures, position: readPosition, offset: snap.subtitleOffset, fit,
    video: videoStream?.Width && videoStream.Height ? { width: videoStream.Width, height: videoStream.Height } : null,
    screen, floor: screen.height - (visible && !pip ? 110 : 0),
  });
  const offsetText = (seconds: number) => `${num(seconds, { signDisplay: 'always', maximumFractionDigits: 1 })} s`;
  const rateText = (rate: number) => t('player.rate.value', { value: num(rate, { maximumFractionDigits: 2 }) });

  const sheetSections = ((): SheetSection[] => {
    if (sheet === 'audio') {
      return [{ key: 'audio', options: audioOptions.map((o) => ({ key: String(o.index), label: o.label, detail: o.detail, selected: snap.audio === o.index, onPick: () => controller.setAudio(o.index) })) }];
    }
    if (sheet === 'subtitles') {
      const tracks: SheetSection = { key: 'tracks', options: [
        { key: 'none', label: t('player.none'), selected: subtitlesOff, onPick: () => controller.setSubtitle(NO_SUBTITLE) },
        ...subtitleOptions.map((o) => ({
          key: String(o.index), label: o.label, detail: o.detail, selected: snap.subtitle === o.index && !snap.liveSubtitle, onPick: () => controller.setSubtitle(o.index),
        })),
        // Translated live, shown now: chosen, with how far the translation is.
        ...(snap.liveSubtitle ? [{
          key: 'live', label: snap.liveSubtitle.label, selected: true, onPick: () => {},
          detail: translation.progress !== null ? t('player.translate.progress', { percent: Math.round(translation.progress * 100) }) : null,
        } satisfies SheetOption] : []),
        // Real subtitles first (the administrator, 17/11/2026): the search put forward, the translation after it.
        ...(canSearch ? [{
          key: 'search', kind: 'action', icon: 'search', label: t('player.subSearch.open'), emphasis: true, selected: false, stays: true, onPick: () => setSheet('search'),
          detail: translation.offered && !snap.liveSubtitle ? t('player.subSearch.first') : null,
        } satisfies SheetOption] : []),
        ...(translation.offered && !snap.liveSubtitle ? [{
          key: 'translate', kind: 'action', icon: 'sparkles-outline', label: t('player.translate.open'), selected: false,
          detail: translation.message ?? (translation.from ? t('player.translate.from', { language: translation.from }) : null),
          onPick: () => translation.start(),
        } satisfies SheetOption] : []),
      ] };
      if (subtitlesOff) return [tracks];
      // Text subtitles drawn here can be shifted; those in the picture (burned in) cannot.
      if (snap.subtitlePlan?.kind !== 'external' && !snap.liveSubtitle) return [tracks, { key: 'offset', title: t('player.offset.burnedIn'), options: [] }];
      const offset = snap.subtitleOffset;
      // Their look, changed here and seen at once (asked 10/10/2026).
      const appearance: SheetSection = { key: 'look', title: t('player.look.title'), options: [
        { key: 'look', kind: 'action', icon: 'color-palette-outline', label: t('player.look.open'), detail: lookSummary(subtitleLook), selected: false, stays: true, onPick: () => setSheet('look') },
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
          ...SUBTITLE_OFFSET_STEPS.map((step): SheetOption => ({
            key: `step${step}`, kind: 'action', selected: false, stays: true, short: offsetText(step),
            label: t(step < 0 ? 'player.offset.earlier' : 'player.offset.later', { step: offsetText(step) }),
            onPick: () => controller.setSubtitleOffset(offset + step),
          })),
          { key: 'reset', kind: 'action', selected: false, stays: true, disabled: offset === 0, label: t('player.offset.reset'), onPick: () => controller.setSubtitleOffset(0) },
        ],
      }];
    }
    if (sheet === 'search') {
      const status = search.error ?? (search.results === null ? t('title.subtitles.searching') : search.results.length ? t('title.subtitles.results') : t('title.subtitles.none'));
      return [
        { key: 'language', options: [{ key: 'language', kind: 'action', icon: 'language-outline', label: t('player.subSearch.language'),
          detail: languageName(search.language) ?? search.language, selected: false, stays: true, onPick: () => setSheet('searchLanguage') }] },
        ...(search.message ? [{ key: 'message', title: search.message, options: [] }] : []),
        { key: 'results', title: status, options: (search.error ? [] : search.results ?? []).map((sub): SheetOption => {
          const { detail, badges } = subtitleFacts(sub);
          const busy = search.adding === sub.Id;
          return {
            key: sub.Id, kind: 'action', icon: busy ? 'hourglass-outline' : 'add-circle-outline', label: sub.Name ?? sub.Id, selected: false, stays: true,
            detail: busy ? t('player.subSearch.adding') : [detail, ...badges].filter(Boolean).join(' · '), disabled: search.adding !== null && !busy, onPick: () => search.add(sub),
          };
        }) },
      ];
    }
    if (sheet === 'searchLanguage') {
      return [{ key: 'languages', options: search.languages.map((l): SheetOption => ({
        key: l.code, label: l.label, selected: l.code === search.language, stays: true, onPick: () => { search.setLanguage(l.code); setSheet('search'); },
      })) }];
    }
    if (sheet === 'look') {
      // Compact, as the web's (asked 11/10/2026): a row per part, samples and dots rather than words, the place as two sliders.
      const bold = subtitleLook.weight === 'bold';
      return [
        ...lookGroups(subtitleLook).map((group): SheetSection => ({
          key: group.key, title: group.title, value: group.value, layout: 'chips',
          options: [
            ...group.choices.map((c): SheetOption => ({
              key: c.key, label: c.label, swatch: c.swatch, selected: c.selected, stays: true, onPick: () => changeLook(c.patch),
              glyph: c.glyph ? { text: c.glyph, style: subtitleTextStyle(glyphLook(c.patch), 16) } : undefined,
            })),
            // Bold, beside the sizes.
            ...(group.key === 'size' ? [{ key: 'bold', kind: 'check', label: t('player.look.bold'), short: t('player.look.boldShort'), selected: bold, stays: true,
              onPick: () => changeLook({ weight: bold ? 'normal' : 'bold' }) } satisfies SheetOption] : []),
          ],
        })),
        { key: 'position', title: t('prefs.device.position'), options: [], sliders: lookSliders(subtitleLook).map((sl): SheetSlider => ({
          key: sl.key, label: sl.label, caption: true, showValue: true, value: sl.value, max: 100, step: 1, bigStep: 10, mark: sl.mark, valueText: sl.valueText,
          onScrub: (v) => changeLook(sl.patch(v), false), onCommit: (v) => changeLook(sl.patch(v)),
        })) },
      ];
    }
    if (sheet === 'settings') {
      return [
        { key: 'quality', title: snap.network ? t(`player.qualityOn.${snap.network}`) : t('player.quality'), options: [
          { key: 'auto', label: t('player.auto'), detail: t('player.autoDetail'), selected: snap.qualityCap === null, onPick: () => controller.setQuality(null) },
          ...QUALITY_CAPS.map((cap): SheetOption => ({
            key: String(cap), label: t('player.bitrate', { value: num(cap / 1_000_000, { maximumFractionDigits: 1 }) }), selected: snap.qualityCap === cap,
            onPick: () => controller.setQuality(cap),
          })),
        ] },
        { key: 'fit', title: t('player.fit.title'), options: PICTURE_FITS.map((f): SheetOption => ({
          key: f, label: t(`player.fit.${f}`), detail: t(`player.fit.${f}Detail`), selected: fit === f, stays: true, onPick: () => chooseFit(f),
        })) },
        { key: 'rate', title: t('player.rate.title'), options: PLAYBACK_RATES.map((r): SheetOption => ({
          key: String(r), label: rateText(r), detail: r === 1 ? t('player.rate.normal') : undefined, selected: snap.rate === r, stays: true,
          onPick: () => controller.setRate(r),
        })) },
        { key: 'play', title: t('player.playback'), options: [
          { key: 'repeat', kind: 'check', label: t('player.repeat'), detail: t('player.repeatDetail'), selected: snap.repeat, stays: true, onPick: () => controller.setRepeat(!snap.repeat) },
          { key: 'stats', kind: 'check', label: t('player.stats.toggle'), detail: t('player.stats.toggleDetail'), selected: statsOpen, onPick: () => setStatsOpen(!statsOpen) },
          ...(badMediaHere ? [{ key: 'bad', kind: 'action', icon: 'trash-bin-outline', label: t('badMedia.menu'), selected: false,
            onPick: () => { controller.pause(); setBadMediaOpen(true); } } satisfies SheetOption] : []),
        ] },
      ];
    }
    return [];
  })();
  const sheetTitle = t(SHEET_TITLES[sheet ?? 'settings']);
  const sheetBack: SheetButton | undefined = sheet === 'look' || sheet === 'search'
    ? { label: t(sheet === 'look' ? 'player.look.back' : 'player.subSearch.back'), icon: 'chevron-back', onPress: () => setSheet('subtitles') }
    : sheet === 'searchLanguage' ? { label: t('player.subSearch.languagesBack'), icon: 'chevron-back', onPress: () => setSheet('search') } : undefined;
  // How the lines look and where they sit (lib/playback/devicePrefs.ts subtitlePlace).
  const place = subtitlePlace(subtitleLook);
  const lineStyle = (base: number) => ({ ...subtitleTextStyle(subtitleLook, base), lineHeight: Math.round(subtitleTextStyle(subtitleLook, base).fontSize * 1.35) });
  // The panel hides part of the picture: the look is shown in it too, on a small picture, at its place.
  const lookPreview = sheet === 'look' ? (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={{ marginHorizontal: space.lg, marginBottom: space.xs, height: 84, padding: 4, borderRadius: radius.sm, backgroundColor: '#1b2733' }}>
      <View style={{ flexGrow: place.above }} />
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flexGrow: place.left }} />
        <Text style={{ ...lineStyle(13), flexShrink: 1, textAlign: 'center', paddingHorizontal: 6, borderRadius: 3 }}>{t('player.look.preview')}</Text>
        <View style={{ flexGrow: place.right }} />
      </View>
      <View style={{ flexGrow: place.below }} />
    </View>
  ) : undefined;
  const sheetView = sheet ? (
    <OptionsSheet key={sheet} title={sheetTitle} header={lookPreview} sections={sheetSections} onClose={() => setSheet(null)} side={sheet === 'look'}
      back={sheetBack}
      tool={sheet === 'look' ? { label: t('player.look.reset'), icon: 'refresh', disabled: isDefaultLook(subtitleLook), onPress: () => changeLook(DEFAULT_LOOK) } : undefined} />
  ) : null;
  // Changing the look with no line on screen: a line to see it on the picture.
  const shownText = subtitleText || (sheet === 'look' ? t('player.look.preview') : translation.waiting ? t('player.translate.waiting') : '');

  return (
    // Any touch is the member's gesture (« Tu regardes toujours ? »).
    <View onTouchStart={() => stillWatching.gesture()} style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar hidden />
      <VideoView ref={view} player={engine.player} nativeControls={false} contentFit={fit} allowsPictureInPicture
        // Leaving the app while it plays puts the video in a small window (a device without it simply ignores this).
        startsPictureInPictureAutomatically
        onPictureInPictureStart={() => { setPip(true); setSheet(null); }} onPictureInPictureStop={() => setPip(false)}
        onFirstFrameRender={() => engine.firstFrame()} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* A tap anywhere shows the controls, or hides them. */}
      {pip ? null : <Pressable accessible={false} onPress={() => (visible && playingNow ? setShown(false) : poke())} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />}

      {pictures.length ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {pictures.map((p, i) => (
            <Image key={i} source={{ uri: p.uri }} fadeDuration={0} accessible={false}
              style={{ position: 'absolute', left: p.rect.x, top: p.rect.y, width: p.rect.width, height: p.rect.height }} />
          ))}
        </View>
      ) : null}
      {/* In the small window, ViewLok's own small line at the bottom. */}
      {pip && subtitleText ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 6, alignItems: 'center', paddingHorizontal: 8 }}>
          <Text style={{ textAlign: 'center', paddingHorizontal: 4, borderRadius: 4, color: '#fff', fontSize: 11, lineHeight: 14, fontWeight: '600',
            backgroundColor: 'rgba(0,0,0,0.55)', textShadowColor: '#000', textShadowRadius: 3 }}>{subtitleText}</Text>
        </View>
      ) : null}
      {/* Else this device's look and place ("Lecture sur cet appareil"), in the screen less a thin margin and the controls while they show. */}
      {!pip && shownText ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: insets.left + 8, right: insets.right + 8,
          top: visible ? Math.max(insets.top, 12) + 52 : 8, bottom: visible ? 110 : 8 }}>
          <View style={{ flexGrow: place.above }} />
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flexGrow: place.left }} />
            <Text style={{ ...lineStyle(20), flexShrink: 1, textAlign: 'center', paddingHorizontal: 8, borderRadius: 4 }}>{shownText}</Text>
            <View style={{ flexGrow: place.right }} />
          </View>
          <View style={{ flexGrow: place.below }} />
        </View>
      ) : null}

      {/* In the small window: the picture and its subtitles only (Android draws its own buttons there). */}
      {pip ? null : (<>
      {loading && snap.phase !== 'error' ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.accent} accessibilityLabel={t('player.loading')} />
        </View>
      ) : null}

      {snap.phase === 'error' ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl, backgroundColor: 'rgba(0,0,0,0.75)' }}>
          <Text accessibilityRole="alert" style={{ color: '#fff', fontSize: font.body + 2, textAlign: 'center', maxWidth: 520 }}>{snap.error ?? t('player.errors.title')}</Text>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <TextButton label={t('common.retry')} icon="refresh" onPress={() => controller.retry()} />
            <TextButton label={t('player.back')} icon="arrow-back" onPress={leave} />
          </View>
        </View>
      ) : null}

      {skipKey && segment && snap.phase === 'playing' ? (
        <View style={{ position: 'absolute', right: insets.right + 24, bottom: visible ? 110 : 32 }}>
          <TextButton label={t(skipKey)} icon="play-skip-forward" onPress={() => controller.seek(segment.EndTicks / 10_000_000)} />
        </View>
      ) : null}

      {asking && snap.next ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: space.xl, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View accessibilityRole="alert" style={{ width: '100%', maxWidth: 460, padding: space.lg, gap: space.sm, borderRadius: radius.lg, backgroundColor: 'rgba(16,26,21,0.97)', borderWidth: 1, borderColor: colors.border }}>
            <Text accessibilityRole="header" style={{ color: '#fff', fontSize: font.body + 6, fontWeight: '800' }}>{t('player.stillWatching.title')}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.body }}>{t('player.stillWatching.text', { count: snap.stillWatching ?? 0 })}</Text>
            <Text numberOfLines={1} style={{ color: '#fff', fontSize: font.body, fontWeight: '700' }}>{t('player.stillWatching.next', { title: snap.next.Name ?? '' })}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
              <TextButton label={t('player.stillWatching.continue')} icon="play" onPress={() => { setAsking(false); goNext(); }} />
              <TextButton label={t('player.stillWatching.stop')} icon="stop" onPress={leave} />
            </View>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('player.stillWatching.hint')}</Text>
          </View>
        </View>
      ) : null}

      {group && groupOpen ? (
        <TogetherPanel together={group} title={title} top={Math.max(insets.top, 12) + 64} right={insets.right + 16} onClose={() => setGroupOpen(false)} />
      ) : null}

      {badMediaOpen && snap.item ? (() => {
        const item = snap.item;
        return (
          <BadMediaDialog itemId={item.Id} onClose={() => setBadMediaOpen(false)}
            title={item.Type === 'Episode' && item.SeriesName && item.ParentIndexNumber != null && item.IndexNumber != null
              ? `${item.SeriesName} · S${item.ParentIndexNumber}E${item.IndexNumber}` : item.Name ?? ''}
            onDone={(text) => {
              setBadMediaOpen(false);
              flash(text);
              router.replace(item.Type === 'Episode' && item.SeriesId ? itemHref(item.SeriesId) : '/');
            }} />
        );
      })() : null}

      {statsOpen && snap.phase !== 'error' ? (
        <StatsPanel top={Math.max(insets.top, 12) + 64} left={insets.left + 16} maxHeight={Math.max(160, Dimensions.get('window').height - Math.max(insets.top, 12) - 64 - 120)}
          onClose={() => setStatsOpen(false)}
          sections={playbackStats({
            method: snap.method, delivery: snap.delivery, source: snap.source, audio: snap.audio, subtitle: snap.subtitle, session: statsSession,
            player: (() => { const w = Dimensions.get('window'); return { width: Math.round(w.width * w.scale), height: Math.round(w.height * w.scale) }; })(),
            ahead: bufferedEnd > snap.position ? bufferedEnd - snap.position : null,
          })} />
      ) : null}

      {countdown !== null && snap.next ? (
        <View style={{ position: 'absolute', right: insets.right + 24, bottom: 32, padding: space.md, gap: space.sm, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.8)', maxWidth: 360 }}>
          {snap.queued ? <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 }}>{t('player.next.upNext').toUpperCase()}</Text> : null}
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('player.next.countdown', { count: countdown })}</Text>
          <Text numberOfLines={2} style={{ color: '#fff', fontSize: font.body, fontWeight: '700' }}>{snap.next.Name ?? ''}</Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <TextButton label={t('player.next.playNow')} icon="play" onPress={goNext} />
            <TextButton label={t('player.next.cancel')} onPress={() => setCancelled(true)} />
          </View>
        </View>
      ) : null}

      {visible && snap.phase !== 'error' ? (
        <>
          {/* Top: back, the title. */}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: Math.max(insets.top, 12), paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: 24,
            flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: 'rgba(0,0,0,0.35)' }}>
            <RoundButton icon="arrow-back" label={t('player.back')} onPress={leave} size={44} />
            <Text numberOfLines={1} style={{ flex: 1, color: '#fff', fontSize: font.body + 2, fontWeight: '700' }}>{title}</Text>
            {group ? (
              <RoundButton icon="people" label={t('player.together.buttonCount', { count: Math.max(1, group.state.participants.length) })}
                onPress={() => { setGroupOpen((o) => !o); poke(); }} size={44} />
            ) : null}
          </View>
          {/* Middle: back, play or pause, forward. */}
          <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 48 }}>
            {/* Live: channel down and up in place of the jumps. */}
            {snap.live
              ? <RoundButton icon="chevron-down" label={t('player.live.previousChannel')} onPress={goPrevious} />
              : <RoundButton icon="play-back" label={t('player.rewind', { seconds: snap.skips.back })} onPress={() => { controller.rewind(); poke(); }} />}
            <RoundButton icon={snap.paused || snap.phase === 'ended' ? 'play' : 'pause'} label={t(snap.paused ? 'player.play' : 'player.pause')} size={72}
              onPress={() => { controller.togglePlay(); poke(); }} />
            {snap.live
              ? <RoundButton icon="chevron-up" label={t('player.live.nextChannel')} onPress={goNext} />
              : <RoundButton icon="play-forward" label={t('player.forward', { seconds: snap.skips.forward })} onPress={() => { controller.fastForward(); poke(); }} />}
          </View>
          {/* Bottom: the times, the seek bar, the menus. */}
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: Math.max(insets.bottom, 12), paddingLeft: insets.left + 24, paddingRight: insets.right + 24, paddingTop: 16,
            gap: 4, backgroundColor: 'rgba(0,0,0,0.45)' }}>
            {snap.live ? (
              // Live: no position to move to, what is on instead - its times and how far it is.
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 32 }}>
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 0.8, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 4, backgroundColor: colors.danger }}>
                  {t('player.live.badge')}
                </Text>
                {onAir.now ? (
                  <>
                    <Text numberOfLines={1} style={{ flexShrink: 1, color: '#fff', fontSize: font.body, fontWeight: '700' }}>{onAir.now.Name}</Text>
                    <Text style={{ color: colors.textDim, fontSize: font.small, fontVariant: ['tabular-nums'] }}>
                      {t('player.live.times', { start: hourOf(onAir.now.StartDate), end: hourOf(onAir.now.EndDate) })}
                    </Text>
                    <View style={{ width: 72, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' }}>
                      <View style={{ height: 4, width: `${Math.round(progressOf(onAir.now, onAir.at) * 100)}%`, backgroundColor: colors.accent }} />
                    </View>
                  </>
                ) : null}
                {onAir.next ? (
                  <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.textDim, fontSize: font.small }}>
                    {t('player.live.next', { time: hourOf(onAir.next.StartDate), title: onAir.next.Name ?? '' })}
                  </Text>
                ) : null}
              </View>
            ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text style={{ color: '#fff', fontSize: font.small, fontVariant: ['tabular-nums'] }}>{clock(scrub ?? snap.position)}</Text>
              <View style={{ flex: 1 }}>
                <SeekBar position={snap.position} duration={Number.isFinite(snap.duration) ? snap.duration : 0} buffered={bufferedEnd} trickplay={trickplay}
                  onScrub={(s) => { setScrub(s); poke(); }} onCommit={(s) => { controller.seek(s); poke(); }} />
              </View>
              <Text style={{ color: '#fff', fontSize: font.small, fontVariant: ['tabular-nums'] }}>{Number.isFinite(snap.duration) ? clock(snap.duration) : '--:--'}</Text>
            </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
              {audioOptions.length > 1 ? <TextButton label={t('player.audio')} icon="musical-notes-outline" onPress={() => setSheet('audio')} /> : null}
              {subtitleOptions.length || canSearch ? <TextButton label={t('player.subtitles')} icon="chatbox-ellipses-outline" onPress={() => setSheet('subtitles')} /> : null}
              <TextButton label={t('player.settings')} icon="settings-outline" onPress={() => setSheet('settings')} />
              <TextButton label={t('player.pip')} material="picture-in-picture-alt" onPress={() => { void view.current?.startPictureInPicture().catch(() => {}); }} />
              <View style={{ flex: 1 }} />
              {snap.next && !snap.live ? <TextButton label={t(snap.queued ? 'player.nextItem' : 'player.nextEpisode')} icon="play-skip-forward-outline" onPress={goNext} /> : null}
            </View>
          </View>
        </>
      ) : null}
      </>)}
      {sheetView}
    </View>
  );
}
