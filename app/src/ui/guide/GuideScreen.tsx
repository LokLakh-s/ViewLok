// The members' guide (asked 21/10/2026, lib/guide.ts): one tab per subject (/guide/<tab>), each section a short text
// beside the screen it talks about - a picture taken from the app, in the member's theme (dark or light), its numbered
// marks explained underneath - and « Y aller » to that screen. A press on a picture shows it larger. Only what this
// member's account has; nothing about the administration.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { brickAccountEmail, brickGuides, brickSignIn } from '@/bricks/installed';
import { t, type Key } from '@/i18n';
import {
  guideHrefOf, guideTab, guideTabs, keyName, markGuideSeen, markKeys, PLAYER_KEYS, REQUEST_STATUSES, sectionKey, tabKey,
  type GuideChapter, type GuideFacts, type GuideSection, type GuideShot, type GuideTab,
} from '@/lib/guide';
import { GUIDE_SHOTS } from '@/lib/guideShots';
import { persistentStore } from '@/lib/storage';
import { useCanDownload } from '@/lib/useMyPolicy';
import { useKidsProfile } from '@/lib/useKidsProfile';
import { useViewport } from '@/lib/uiScale';
import { Columns } from '../Columns';
import { ButtonLink } from '../jellycrowd/ButtonLink';
import { Modal } from '../jellycrowd/member/Modal';
import { Notice } from '../jellycrowd/Notice';
import { useContentWidth, useGutter } from '../layout';
import { LinkBox } from '../LinkBox';
import { useNav } from '../nav/NavState';
import { ScreenHeader } from '../nav/ScreenHeader';
import { colors, font, isLight, pill, radius, READABLE, space } from '../theme';
import { SHOT_IMAGES } from './shotImages';

/** From this content width, a section's text and picture sit side by side. */
const SIDE_BY_SIDE = 860;

/** Every picture by name, the core's and the bricks': its shape, its files (none in an app shipped without it). */
type Images = Readonly<Record<string, { dark: number; light: number } | undefined>>;
const shotShapes = (): Readonly<Record<string, GuideShot>> => Object.assign({}, GUIDE_SHOTS, ...brickGuides().map((g) => g.shots));
const shotImages = (): Images => Object.assign({}, SHOT_IMAGES, ...brickGuides().map((g) => g.images));

/** What this member's account has, for the guide, and the chapters of the bricks it has. */
function useGuideFacts(): { facts: GuideFacts; chapters: GuideChapter[] } {
  const { rights } = useNav();
  const kids = useKidsProfile();
  const download = useCanDownload();
  return {
    facts: { catalog: rights.catalog, child: rights.child === true, parent: (kids?.Children?.length ?? 0) > 0, download,
      deviceList: brickSignIn() !== null, accountEmail: brickAccountEmail() !== null },
    chapters: brickGuides().filter((g) => rights.bricks?.some((e) => e.id === g.entry)).map((g) => g.chapter),
  };
}

const tabLabel = (tab: GuideTab) => t(tabKey(tab, 'tab'));

function Tabs({ tabs, current }: { tabs: GuideTab[]; current: string }) {
  const scroller = useRef<ScrollView>(null);
  const [at, setAt] = useState<number | null>(null);
  // On a phone, the current tab scrolled into sight.
  useEffect(() => { if (at !== null) scroller.current?.scrollTo({ x: Math.max(0, at - space.xl), animated: false }); }, [at]);
  return (
    <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
      <View role="navigation" aria-label={t('guide.tabsLabel')} style={{ flexDirection: 'row', flexGrow: 1, gap: space.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        {tabs.map((tab) => {
          const on = tab.id === current;
          return (
            <View key={tab.id} onLayout={on ? (e) => setAt(e.nativeEvent.layout.x) : undefined}>
              <LinkBox href={guideHrefOf(tab.id) as Href} current={on} label={tabLabel(tab)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: space.sm + 2, paddingHorizontal: space.md, marginBottom: -1,
                  borderBottomWidth: 2, borderBottomColor: on ? colors.accent : 'transparent', borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm }}
                hoverStyle={on ? null : { backgroundColor: colors.surface }}>
                <Ionicons name={tab.icon} size={18} color={on ? colors.accent : colors.textDim} />
                <Text style={{ color: on ? colors.text : colors.textDim, fontSize: font.body, fontWeight: on ? '700' : '500' }}>{tabLabel(tab)}</Text>
              </LinkBox>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** A mark's number, on the picture and in its legend. */
function Badge({ n, size = 24 }: { n: number; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center',
      borderWidth: 2, borderColor: colors.bg }}>
      <Text style={{ color: colors.accentText, fontSize: size * 0.5, fontWeight: '800', lineHeight: size * 0.62 }}>{n}</Text>
    </View>
  );
}

/** A picture of the guide, `width` points wide, its marks drawn over it. */
function Picture({ shot, width, label }: { shot: string; width: number; label: string }) {
  const { ratio, marks } = shotShapes()[shot]!;
  return (
    <View style={{ width, height: width / ratio }}>
      <View style={{ flex: 1, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.surface }}>
        <Image source={shotImages()[shot]?.[isLight() ? 'light' : 'dark']} accessibilityLabel={label} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      </View>
      {marks.map(([x, y, w, h], i) => (
        <View key={i} pointerEvents="none" aria-hidden style={{ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
          <View style={{ flex: 1, borderWidth: 2, borderColor: colors.accent, borderRadius: 6 }} />
          <View style={{ position: 'absolute', left: -12, top: -12 }}><Badge n={i + 1} /></View>
        </View>
      ))}
    </View>
  );
}

/** A picture in the page, if there is one: as wide as `room` allows (never blown up much past its own size); a press shows it larger. */
function Shot({ shot, room, label }: { shot: string; room: number; label: string }) {
  const [open, setOpen] = useState(false);
  const { width: screen } = useViewport();
  if (!shotImages()[shot]) return null; // The public app has no pictures yet.
  const own = shotShapes()[shot]!.px / 2;
  const width = Math.max(120, Math.min(room, own * 1.25));
  const big = Math.min(screen - 2 * space.xl, Math.max(560, own + 2 * space.lg));
  return (
    <>
      <Pressable role="button" accessibilityLabel={t('guide.zoom', { title: label })} onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start', cursor: 'zoom-in' } as object}>
        <Picture shot={shot} width={width} label={label} />
      </Pressable>
      {open ? (
        <Modal title={label} closeLabel={t('guide.zoomClose')} width={big} onClose={() => setOpen(false)}>
          <ScrollView horizontal contentContainerStyle={{ padding: space.sm }}>
            <Picture shot={shot} width={Math.max(own, big - 2 * space.lg - 2 * space.sm)} label={label} />
          </ScrollView>
        </Modal>
      ) : null}
    </>
  );
}

const body = () => ({ color: colors.text, fontSize: font.body, lineHeight: 22 }) as const;
const dim = () => ({ color: colors.textDim, fontSize: font.body, lineHeight: 22 }) as const;

function Legend({ keys }: { keys: Key[] }) {
  if (!keys.length) return null;
  return (
    <View role="list" aria-label={t('guide.legend')} style={{ gap: space.sm }}>
      {keys.map((key, i) => (
        <View key={key} role="listitem" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
          <Badge n={i + 1} size={22} />
          <Text style={{ ...body(), flex: 1 }}>{t(key)}</Text>
        </View>
      ))}
    </View>
  );
}

function Tip({ children }: { children: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: `${colors.gold}14`, borderWidth: 1, borderColor: `${colors.gold}55` }}>
      <Ionicons name="bulb-outline" size={18} color={colors.gold} style={{ marginTop: 2 }} />
      <Text style={{ ...body(), flex: 1 }}>{children}</Text>
    </View>
  );
}

/** The other parts of the guide, as tiles (« Par où commencer ? »). */
function Tiles({ tabs }: { tabs: GuideTab[] }) {
  return (
    <Columns min={220} max={4} gap={space.md} role="list" label={t('guide.tabsLabel')}>
      {tabs.filter((tab) => tab.id !== 'start').map((tab) => (
        <LinkBox key={tab.id} href={guideHrefOf(tab.id) as Href} label={tabLabel(tab)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceHigh,
            borderWidth: 1, borderColor: colors.border }}
          hoverStyle={{ borderColor: colors.accent }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: `${colors.accent}22`, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={tab.icon} size={22} color={colors.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{tabLabel(tab)}</Text>
            <Text style={{ color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{t(tabKey(tab, 'hint'))}</Text>
          </View>
        </LinkBox>
      ))}
    </Columns>
  );
}

function KeyCap({ children }: { children: string }) {
  return (
    <View style={{ minWidth: 30, paddingVertical: 3, paddingHorizontal: space.sm, borderRadius: 6, borderWidth: 1, borderBottomWidth: 3, borderColor: colors.border,
      backgroundColor: colors.surfaceHigh, alignItems: 'center' }}>
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{children}</Text>
    </View>
  );
}

function Keys() {
  return (
    <View role="list" aria-label={t('guide.keys.label')} style={{ gap: space.sm }}>
      {PLAYER_KEYS.map(({ keys, what }) => (
        <View key={what} role="listitem" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <View style={{ flexDirection: 'row', gap: space.xs, minWidth: 170 }}>
            {keys.map((k) => {
              const name = keyName(k);
              return <KeyCap key={k}>{name ? t(`guide.keys.names.${name}`) : k}</KeyCap>;
            })}
          </View>
          <Text style={{ ...body(), flex: 1, minWidth: 180 }}>{t(`guide.keys.${what}`)}</Text>
        </View>
      ))}
    </View>
  );
}

const TONES = { gold: () => colors.gold, info: () => colors.info, accent: () => colors.accent, danger: () => colors.danger, dim: () => colors.textDim };

function Statuses() {
  return (
    <View role="list" aria-label={t('guide.statuses.label')} style={{ gap: space.sm }}>
      {REQUEST_STATUSES.map(({ id, tone }) => (
        <View key={id} role="listitem" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
          <View style={{ minWidth: 190, alignItems: 'flex-start' }}>
            <View style={{ paddingVertical: 3, paddingHorizontal: space.sm, borderRadius: pill(24), borderWidth: 1, borderColor: TONES[tone]() }}>
              <Text style={{ color: TONES[tone](), fontSize: font.small, fontWeight: '700' }}>{t(`guide.statuses.${id}.label`)}</Text>
            </View>
          </View>
          <Text style={{ ...dim(), flex: 1, minWidth: 200 }}>{t(`guide.statuses.${id}.text`)}</Text>
        </View>
      ))}
    </View>
  );
}

function Section({ section, tabs, room }: { section: GuideSection; tabs: GuideTab[]; room: number }) {
  const side = room >= SIDE_BY_SIDE;
  const shot = !side && section.phoneShot ? section.phoneShot : section.shot;
  const title = t(sectionKey(section, 'title'));
  const marks = shot ? markKeys(section, shotShapes()[shot]!, shot === section.phoneShot) : [];
  const text = (
    <View style={{ gap: space.md, flex: side && shot ? 2 : undefined, minWidth: 0, maxWidth: shot ? undefined : READABLE }}>
      <Text accessibilityRole="header" aria-level={2} style={{ color: colors.text, fontSize: font.title - 2, fontWeight: '800' }}>{title}</Text>
      <Text style={body()}>{t(sectionKey(section, 'text'))}</Text>
      {side ? <Legend keys={marks} /> : null}
      {section.tip ? <Tip>{t(sectionKey(section, 'tip'))}</Tip> : null}
      {section.href && side ? <ButtonLink href={section.href as Href} kind="secondary" compact icon="arrow-forward" title={t('guide.goTo')} label={`${t('guide.goTo')} : ${title}`} /> : null}
    </View>
  );
  const pictureRoom = side ? Math.round((room - 2 * space.lg - space.xl) * 0.6) : room - 2 * space.lg;
  return (
    <View role="region" aria-label={title}
      style={{ gap: space.lg, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
        flexDirection: side && shot ? 'row' : 'column', alignItems: 'flex-start' }}>
      {text}
      {shot ? (
        <View style={{ flex: side ? 3 : undefined, alignItems: side ? 'flex-end' : 'flex-start', alignSelf: side ? 'flex-start' : 'stretch', gap: space.md }}>
          <Shot shot={shot} room={pictureRoom} label={title} />
        </View>
      ) : null}
      {side ? null : <Legend keys={marks} />}
      {section.extra === 'tiles' ? <View style={{ alignSelf: 'stretch' }}><Tiles tabs={tabs} /></View> : null}
      {section.extra === 'keys' ? <Keys /> : null}
      {section.extra === 'statuses' ? <View style={{ alignSelf: 'stretch' }}><Statuses /></View> : null}
      {section.href && !side ? <ButtonLink href={section.href as Href} kind="secondary" compact icon="arrow-forward" title={t('guide.goTo')} label={`${t('guide.goTo')} : ${title}`} /> : null}
    </View>
  );
}

function Questions({ tab }: { tab: GuideTab }) {
  return (
    <View role="list" style={{ gap: 0, maxWidth: READABLE, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
      {tab.sections.map((s, i) => (
        <View key={s.id} role="listitem" style={{ gap: space.xs, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
          <Text accessibilityRole="header" aria-level={2} style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{t(sectionKey(s, 'title'))}</Text>
          <Text style={dim()}>{t(sectionKey(s, 'text'))}</Text>
        </View>
      ))}
    </View>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const gutter = useGutter();
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <ScreenHeader title={t('guide.title')} />
      {children}
    </ScrollView>
  );
}

export function GuideScreen({ tab: asked }: { tab?: string }) {
  const { facts, chapters } = useGuideFacts();
  const { rights } = useNav();
  const gutter = useGutter();
  const room = Math.min(useContentWidth() - 2 * gutter, 1280);
  // Opened: the home's band has done its job (lib/guide.ts).
  useEffect(() => { if (rights.guide) markGuideSeen(persistentStore); }, [rights.guide]);
  if (!rights.guide) return <Frame><Notice icon="lock-closed-outline" message={t('guide.off')} /></Frame>;
  const tabs = guideTabs(facts, chapters);
  const tab = guideTab(tabs, asked);
  const next = tabs[tabs.indexOf(tab) + 1];
  return (
    <Frame>
      <View style={{ gap: space.md }}>
        <Text style={{ ...dim(), maxWidth: READABLE }}>{t('guide.intro')}</Text>
        <Tabs tabs={tabs} current={tab.id} />
      </View>
      <View style={{ gap: space.lg, maxWidth: 1280 }}>
        <Text style={{ color: colors.text, fontSize: font.body + 2, lineHeight: 26, maxWidth: READABLE }}>{t(tabKey(tab, 'intro'))}</Text>
        {tab.faq ? <Questions tab={tab} /> : tab.sections.map((s) => <Section key={s.id} section={s} tabs={tabs} room={room} />)}
        {next ? (
          <View style={{ alignItems: 'flex-end' }}>
            <ButtonLink href={guideHrefOf(next.id) as Href} icon="arrow-forward" title={t('guide.next', { tab: tabLabel(next) })} />
          </View>
        ) : null}
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('guide.example')}</Text>
      </View>
    </Frame>
  );
}
