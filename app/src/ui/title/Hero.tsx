// The top of a title's page (a music app's artist page, for films): the backdrop across the
// content's width, fading into the page from the bottom and from the left, the title block
// in its lower left. On a phone: the picture in 16:9 at the top, fading out, the title block
// under it. The title block: a small line above (the kind, an episode's series), the logo
// (else the name, large), one line of facts, the genres, the summary (a few lines, "Plus"),
// then the actions. Without a backdrop, the poster beside the title on a soft wash; without
// either, the wash alone.

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, Platform, Text, View, type LayoutChangeEvent } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { shapeBox, type PosterShape } from '@/lib/jellyfin/urls';
import { MOTION, NATIVE_DRIVER, reduceMotion } from '@/lib/motion';
import { heroArt, heroHeight, logoBox, titleSize, type MetaFact } from '@/lib/title';
import { Appear } from '../Appear';
import { Mark } from '../Brand';
import type { PressState } from '../kit';
import { useContentWidth, useGutter, useWide } from '../layout';
import { colors, font, isLight, overlay, pill, radius, space } from '../theme';
import { useViewport } from '@/lib/uiScale';

/** The page's background at an opacity (for the fades). */
export function bgAlpha(a: number): string {
  const hex = colors.bg.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Text over a picture: the text's colour, a little softer (nearly white on a dark theme). */
const softText = () => overlay(0.86);

export interface HeroProps {
  name: string;
  /** The backdrop's address (sized for this width), or null. */
  backdrop: string | null;
  /** The poster's addresses, tried in order (the fallback when there is no backdrop). */
  posters: readonly string[];
  /** The poster's own shape (posterShape): a wide or square picture is shown whole. */
  posterShape?: PosterShape;
  /** The logo's address, or null: then the name, in large letters. */
  logo: string | null;
  /** Above the title: the kind ("Film"), or an episode's series (a link). */
  eyebrow?: ReactNode;
  facts: readonly MetaFact[];
  genres?: readonly string[];
  /** The summary; empty: `noOverview` when given, else nothing. */
  overview?: string | null;
  noOverview?: string;
  /** Under the summary: the trailer, TMDB, IMDb (asked 02/10/2026). */
  links?: ReactNode;
  /** The action row (./Actions.tsx). */
  actions?: ReactNode;
  /** Under the actions: a request's state, a quota full, why something is not offered. */
  notes?: ReactNode;
}

/** A picture that fades in once loaded (at once when the reader asks for less motion). */
function FadeImage({ uri, style, onError }: { uri: string; style: object; onError(): void }) {
  const opacity = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  return (
    <Animated.Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors aria-hidden
      onLoad={() => { if (!reduceMotion()) Animated.timing(opacity, { toValue: 1, duration: MOTION.fade * 2, useNativeDriver: NATIVE_DRIVER }).start(); }}
      onError={onError} style={[style, { opacity }]} />
  );
}

/** A logo at its own proportions within `max` (measured first: nothing shows until then). */
export function LogoImage({ uri, max, onFailed }: { uri: string; max: { width: number; height: number }; onFailed(): void }) {
  const [box, setBox] = useState<{ uri: string; width: number; height: number } | null>(null);
  useEffect(() => {
    let live = true;
    Image.getSize(uri, (w, h) => {
      if (!live) return;
      const size = logoBox({ width: w, height: h }, max);
      if (size) setBox({ uri, ...size });
      else onFailed();
    }, () => { if (live) onFailed(); });
    return () => { live = false; };
  }, [uri, max.width, max.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = box?.uri === uri ? box : null;
  if (!ready) return null;
  return (
    <Image source={{ uri: ready.uri }} resizeMode="contain" accessibilityIgnoresInvertColors aria-hidden onError={onFailed}
      // Logos are mostly white: on a light theme, a dark edge keeps them readable over the page's pale fade.
      style={{ width: ready.width, height: ready.height,
        filter: isLight() ? 'drop-shadow(0 0 1px rgba(0,0,0,0.9)) drop-shadow(0 1px 6px rgba(0,0,0,0.6))' : 'drop-shadow(0 2px 12px rgba(0,0,0,0.55))' } as object} />
  );
}

/** The title as its logo (sized to its own proportions), or its name. */
function Title({ name, logo, wide, maxWidth, onLogoFailed }: { name: string; logo: string | null; wide: boolean; maxWidth: number; onLogoFailed(): void }) {
  const heading = { accessibilityRole: 'header' as const, ...({ 'aria-level': 1 } as object) };
  if (logo) {
    return (
      <View {...heading} aria-label={name} style={{ minHeight: wide ? 72 : 48, justifyContent: 'flex-end', alignItems: 'flex-start' }}>
        <LogoImage uri={logo} max={{ width: Math.min(wide ? 460 : 280, maxWidth), height: wide ? 150 : 96 }} onFailed={onLogoFailed} />
      </View>
    );
  }
  const size = titleSize(name, wide);
  return (
    <Text {...heading} style={{ color: colors.text, fontSize: size, lineHeight: Math.round(size * 1.08), fontWeight: '800', letterSpacing: wide ? -1 : -0.5,
      textShadowColor: isLight() ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.45)', textShadowRadius: 18 } as object}>
      {name}
    </Text>
  );
}

function Fact({ fact }: { fact: MetaFact }) {
  switch (fact.kind) {
    case 'text':
      return (
        <Text accessibilityLabel={fact.label} style={{ color: fact.strong ? colors.text : softText(), fontSize: font.body, fontWeight: fact.strong ? '700' : '500' }}>
          {fact.text}
        </Text>
      );
    case 'badge':
      return (
        <View accessibilityLabel={fact.label} style={{ borderWidth: 1, borderColor: overlay(0.55), borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 }}>
          <Text style={{ color: softText(), fontSize: 12, fontWeight: '700', letterSpacing: 0.3 }}>{fact.text}</Text>
        </View>
      );
    case 'rating':
      return (
        <View accessibilityLabel={fact.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name="star" size={14} color={colors.gold} />
          <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{fact.text}</Text>
        </View>
      );
    case 'members':
      return (
        <View accessibilityLabel={fact.label}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 2, paddingHorizontal: space.sm, borderRadius: pill(999),
            borderWidth: 1, borderColor: `${colors.accent}77`, backgroundColor: `${colors.accent}1f` }}>
          <Ionicons name="people" size={13} color={colors.accent} />
          <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{t('explore.title.membersRating', { average: fact.average })}</Text>
          <Text style={{ color: colors.textDim, fontSize: 12 }}>· {t('explore.title.membersCount', { count: fact.count })}</Text>
        </View>
      );
  }
}

/** One line of facts: a quiet dot between words; the framed and starred ones stand on their own. */
export function MetaLine({ facts }: { facts: readonly MetaFact[] }) {
  if (!facts.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6 }}>
      {facts.map((f, i) => (
        <Fragment key={f.key}>
          {i > 0 && f.kind === 'text' && facts[i - 1]!.kind === 'text'
            ? <Text aria-hidden style={{ color: colors.textDim, opacity: 0.7, fontSize: font.body, marginHorizontal: -4 }}>·</Text>
            : null}
          <Fact fact={f} />
        </Fragment>
      ))}
    </View>
  );
}

/**
 * The summary, a few lines with "Plus" when it says more. Measured: on the web by the text's own scroll height; in the
 * Android app, which has none, against an unseen copy of the whole text (« Plus » never showed there until 29/12/2026).
 */
export function Overview({ text, lines, empty }: { text: string | null | undefined; lines: number; empty?: string }) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  // The Android app: the height shown (folded) and the whole text's.
  const [heights, setHeights] = useState({ shown: 0, whole: 0 });
  const ref = useRef<Text>(null);
  const measure = (e: LayoutChangeEvent) => {
    if (open) return;
    if (Platform.OS !== 'web') {
      const shown = e.nativeEvent.layout.height;
      setHeights((h) => ({ ...h, shown }));
      return;
    }
    const el = ref.current as unknown as HTMLElement | null;
    if (el && typeof el.scrollHeight === 'number') setClamped(el.scrollHeight > el.clientHeight + 2);
  };
  useEffect(() => { setOpen(false); }, [text]);
  if (!text) return empty ? <Text style={{ color: colors.textDim, fontSize: font.body, lineHeight: 22 }}>{empty}</Text> : null;
  const style = { color: softText(), fontSize: wide ? 16 : font.body, lineHeight: wide ? 25 : 22 };
  const more = Platform.OS === 'web' ? clamped : heights.shown > 0 && heights.whole > heights.shown + 2;
  return (
    <View style={{ gap: 2, alignItems: 'flex-start' }}>
      {Platform.OS !== 'web' ? (
        <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 }}>
          <Text onLayout={(e) => { const whole = e.nativeEvent.layout.height; setHeights((h) => ({ ...h, whole })); }} style={style}>{text}</Text>
        </View>
      ) : null}
      <Text ref={ref} onLayout={measure} numberOfLines={open ? undefined : lines} style={style}>
        {text}
      </Text>
      {more || open ? (
        <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={t(open ? 'title.overview.lessLabel' : 'title.overview.moreLabel')}
          onPress={() => setOpen((o) => !o)} hitSlop={8}
          style={({ hovered }: PressState) => ({ paddingVertical: 2, opacity: hovered ? 0.8 : 1 })}>
          <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '800', letterSpacing: 0.2, textDecorationLine: 'underline' }}>
            {t(open ? 'title.overview.less' : 'title.overview.more')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The small line above the title: the kind, in capitals. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{children}</Text>;
}

/** The poster beside the title (no backdrop): framed, lifted, in its own shape (`width`: a poster's). */
function Poster({ uri, width: posterWidth, shape, name, onError }: { uri: string | null; width: number; shape: PosterShape; name: string; onError(): void }) {
  const { width, height } = shapeBox(shape, posterWidth);
  return (
    <View style={{ width, height, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceHigh,
      boxShadow: '0 18px 48px rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' } as object}>
      {uri ? (
        <Image source={{ uri }} resizeMode="cover" accessibilityIgnoresInvertColors aria-hidden onError={onError} style={{ width, height }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 8 }}>
          <View style={{ opacity: 0.35 }}><Mark height={width * 0.3} /></View>
          <Text numberOfLines={3} style={{ color: colors.textDim, fontSize: font.small, textAlign: 'center' }}>{name}</Text>
        </View>
      )}
    </View>
  );
}

/** Behind a hero without a backdrop: the poster, blurred and dim, else a wash of the accent. */
function Wash({ poster }: { poster: string | null }) {
  return (
    <View aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
      {poster ? (
        <Image source={{ uri: poster }} resizeMode="cover" accessibilityIgnoresInvertColors
          style={{ position: 'absolute', top: -60, left: -60, right: -60, bottom: -60, opacity: 0.42, filter: 'blur(48px) saturate(1.3)' } as object} />
      ) : (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundImage: `radial-gradient(ellipse 80% 90% at 20% 0%, ${colors.accent}40 0%, ${colors.accent}00 70%)` } as object} />
      )}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        backgroundImage: `linear-gradient(180deg, ${bgAlpha(0.15)} 0%, ${bgAlpha(0.6)} 60%, ${colors.bg} 100%)` } as object} />
    </View>
  );
}

export function TitleHero(p: HeroProps) {
  const wide = useWide();
  const width = useContentWidth();
  const gutter = useGutter();
  const { height: windowHeight } = useViewport();
  // Pictures that failed: the next choice is taken (heroArt).
  const [failed, setFailed] = useState<readonly string[]>([]);
  const fail = (uri: string | null) => { if (uri) setFailed((f) => (f.includes(uri) ? f : [...f, uri])); };
  const backdrop = p.backdrop && !failed.includes(p.backdrop) ? p.backdrop : null;
  const poster = p.posters.find((u) => !failed.includes(u)) ?? null;
  const logo = p.logo && !failed.includes(p.logo) ? p.logo : null;
  const art = heroArt({ backdrop: backdrop !== null, poster: poster !== null, logo: logo !== null });
  const height = heroHeight(width, windowHeight, wide);
  const blockWidth = Math.min(640, width - gutter * 2);

  const block = (
    <View style={{ gap: wide ? 14 : space.md, width: '100%', maxWidth: wide ? 640 : undefined }}>
      {p.eyebrow}
      <Title name={p.name} logo={art.title === 'logo' ? logo : null} wide={wide} maxWidth={blockWidth} onLogoFailed={() => fail(logo)} />
      <MetaLine facts={p.facts} />
      {p.genres?.length ? <Text style={{ color: colors.textDim, fontSize: font.small + 1 }}>{p.genres.join(' · ')}</Text> : null}
      <Overview text={p.overview} lines={wide ? 3 : 4} empty={p.noOverview} />
      {p.links}
      {p.actions ? <View style={{ paddingTop: space.sm }}>{p.actions}</View> : null}
      {p.notes}
    </View>
  );

  // One tree for both layouts (keyed parts): switching between a computer's and a phone's
  // keeps the block mounted, and with it what its actions have open (a dialog, a menu).
  const tall = art.art === 'backdrop';
  // The picture keeps its 16:9 and shows its upper part when the hero is shorter (faces are there).
  const imageHeight = Math.max(height, Math.round((width * 9) / 16));
  let background: ReactNode;
  if (!tall) {
    background = <Wash key="wash" poster={poster} />;
  } else if (wide) {
    background = (
      <View key="backdrop-wide" aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
        <FadeImage uri={backdrop!} onError={() => fail(backdrop)}
          style={{ position: 'absolute', left: 0, width, height: imageHeight, top: -Math.round((imageHeight - height) * 0.3) }} />
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundImage: [
            `linear-gradient(90deg, ${bgAlpha(0.94)} 0%, ${bgAlpha(0.74)} 26%, ${bgAlpha(0.28)} 52%, ${bgAlpha(0)} 72%)`,
            `linear-gradient(0deg, ${colors.bg} 0%, ${bgAlpha(0.78)} 14%, ${bgAlpha(0)} 46%)`,
            `linear-gradient(180deg, ${bgAlpha(0.4)} 0%, ${bgAlpha(0)} 20%)`,
          ].join(', ') } as object} />
      </View>
    );
  } else {
    background = (
      <View key="backdrop-phone" aria-hidden style={{ width, height, overflow: 'hidden' }}>
        <FadeImage uri={backdrop!} onError={() => fail(backdrop)} style={{ width, height }} />
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundImage: `linear-gradient(0deg, ${colors.bg} 0%, ${bgAlpha(0.55)} 28%, ${bgAlpha(0)} 62%)` } as object} />
      </View>
    );
  }
  return (
    <View style={{ width, minHeight: wide && tall ? height : undefined, justifyContent: 'flex-end' }}>
      {background}
      <View key="content" style={wide
        ? { flexDirection: 'row', alignItems: 'flex-end', gap: space.xxl + space.sm, paddingHorizontal: gutter, paddingTop: tall ? 120 : 72, paddingBottom: tall ? space.xxl : space.xl }
        : { paddingHorizontal: gutter, paddingTop: tall ? 0 : space.xl, marginTop: tall ? -space.lg : 0, gap: space.lg }}>
        {art.art === 'poster' ? (
          <Appear key="poster"><Poster uri={poster} width={wide ? 220 : 124} shape={p.posterShape ?? 'poster'} name={p.name} onError={() => fail(poster)} /></Appear>
        ) : null}
        <Appear key="block" style={wide ? { flex: 1, maxWidth: 640 } : undefined}>{block}</Appear>
      </View>
    </View>
  );
}
