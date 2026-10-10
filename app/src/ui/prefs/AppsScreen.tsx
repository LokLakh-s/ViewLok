// "Appli PC et téléphone" of "Réglages" (the page "Applis" of 05/10/2026, moved into the settings on 18/10/2026, as
// a music app's section of that name; drawn again on 21/10/2026, asked: the whole width, the systems' logos in colour,
// shorter buttons): ViewLok to install, one card per system with its logo, its version, its first steps numbered and
// how it stays up to date. On a computer, the desktop app (desktop/: the site in its own window, Windows, macOS,
// Linux); on a phone, Android (its file, or an app manager that brings it) and no iPhone app for now. Where
// they are published: lib/appsSource.ts. An app that asks for its server at its first launch has that step too, this site's address. The visitor's system comes first, framed; on a phone, the phones' part first. Last of the computers, the Steam
// Deck and the Steam Machine (01/12/2026, a member's ticket: the console on the TV): the same AppImage as Linux, added
// to Steam and opened in its Game Mode (desktop/steam.js), never first (a browser on SteamOS says Linux only). Then
// "Mises à jour" (./Updates.tsx) beside the version, one number: the site's. Any member, whichever server answers.
// Inside the desktop app, the page says which one runs.

import { Image, Linking, ScrollView, Text, View, type ImageSourcePropType } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import type { AppFile, AppFiles } from '@/bricks/types';
import { desktopApp, desktopOrder, systemOf, type System } from '@/lib/apps';
import { appsSource } from '@/lib/appsSource';
import { ADDRESSES_GIVEN, APP_VERSION, siteUrl } from '@/lib/config';
import { prefsHrefs } from '@/lib/nav';
import { isNative } from '@/lib/platform';
import { useAsync } from '@/lib/useAsync';
import { Columns } from '@/ui/Columns';
import { ExternalLink } from '@/ui/jellycrowd/ExternalLink';
import { Body, SectionTitle, type PressState } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { LinkBox } from '@/ui/LinkBox';
import { ScreenHeader } from '@/ui/nav/ScreenHeader';
import { colors, font, pill, radius, READABLE, space } from '@/ui/theme';
import { Updates } from './Updates';

/** The systems' logos in colour (assets/os/: drawn there as SVG, rendered at 144 px by a browser). */
const LOGOS: Record<System, ImageSourcePropType> = {
  windows: require('../../../assets/os/windows.png'),
  mac: require('../../../assets/os/apple.png'),
  linux: require('../../../assets/os/linux.png'),
  android: require('../../../assets/os/android.png'),
  ios: require('../../../assets/os/apple.png'),
};
/** A card: a system, or Steam's consoles (the Linux app, in Steam's Game Mode). */
type CardKind = System | 'steam';
/** Each card's first steps (member.apps.steps.<card>.<key>), in order. */
const STEPS: Record<CardKind, string[]> = { windows: ['a', 'b'], mac: ['a', 'b'], linux: ['a', 'b'], steam: ['a', 'b', 'c'], android: ['a', 'b'], ios: ['a', 'b'] };
const MOBILE: CardKind[] = ['android', 'ios'];
/** The file a card downloads: Steam's consoles take Linux's, an iPhone has none. */
const fileOf = (card: CardKind, files: AppFiles): AppFile | undefined => (card === 'ios' ? undefined : files[card === 'steam' ? 'linux' : card]);

const nav = typeof navigator === 'undefined' ? null : navigator;
const MINE = nav ? systemOf(nav.userAgent, nav.maxTouchPoints) : null;

/** A system's logo on a light tile, the same in both themes (the logos' own colours need it: Tux is black); Steam's
 * consoles, a controller (no brand's logo). */
function OsTile({ system, size }: { system: CardKind; size: number }) {
  const inner = Math.round(size * 0.66);
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.26), backgroundColor: '#F4F5F7', alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.08)' }}>
      {system === 'steam'
        ? <Ionicons name="game-controller" size={inner} color="#1B2838" />
        : <Image source={LOGOS[system]} accessibilityIgnoresInvertColors style={{ width: inner, height: inner }} resizeMode="contain" />}
    </View>
  );
}

/** A download: react-native-web renders a Pressable with `href` as <a>, `hrefAttrs` its download attribute. */
function Download({ href, label }: { href: string; label: string }) {
  return (
    <Pressable {...({ href, hrefAttrs: { download: true } } as object)} onPress={isNative ? () => void Linking.openURL(new URL(href, siteUrl()).href) : undefined} accessibilityRole="link" accessibilityLabel={label}
      style={({ hovered }: PressState) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
        paddingVertical: 10, paddingHorizontal: space.lg, borderRadius: pill(999), backgroundColor: colors.accent, opacity: hovered ? 0.88 : 1 })}>
      <Ionicons name="download-outline" size={18} color={colors.accentText} />
      <Text style={{ color: colors.accentText, fontSize: font.body, fontWeight: '700' }}>{t('member.apps.download')}</Text>
    </Pressable>
  );
}

/** The app manager's page, which installs the Android app. */
function OpenManager({ href, open, label }: { href: string; open: Key; label: Key }) {
  return (
    <ExternalLink href={href} label={t(label)} onPress={isNative ? () => void Linking.openURL(href) : undefined}
      style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
        paddingVertical: 10, paddingHorizontal: space.lg, borderRadius: pill(999), borderWidth: 1, borderColor: colors.border,
        backgroundColor: hovered ? colors.surfaceHigh : 'transparent' })}>
      <Ionicons name="open-outline" size={18} color={colors.text} />
      <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{t(open)}</Text>
    </ExternalLink>
  );
}

/** One system: its logo and name, its version and file, its first steps, how it stays up to date, then its button. */
function SystemCard({ system, file, asking, mine }: { system: CardKind; file?: AppFile; asking: boolean; mine: boolean }) {
  const name = t(`member.apps.systems.${system}`);
  const version = file?.version;
  const manager = system === 'android' ? appsSource().manager : undefined;
  const steps = STEPS[system].map((key) => ({ key, text: t(`member.apps.steps.${system}.${key}` as 'member.apps.steps.windows.a') }));
  if (!ADDRESSES_GIVEN && system !== 'ios') steps.push({ key: 'server', text: t('member.apps.serverStep', { address: siteUrl() }) });
  return (
    <View role="listitem" aria-label={name}
      style={{ flex: 1, gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface,
        borderWidth: mine ? 2 : 1, borderColor: mine ? colors.accent : colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <OsTile system={system} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space.sm, rowGap: 2 }}>
            <Text role="heading" aria-level={3} style={{ color: colors.text, fontSize: font.body + 3, fontWeight: '800' }}>{name}</Text>
            {mine ? (
              <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.accent }}>
                <Text style={{ color: colors.accentText, fontSize: font.small - 1, fontWeight: '800' }}>{t('member.apps.yours')}</Text>
              </View>
            ) : null}
          </View>
          <Text style={{ color: colors.textDim, fontSize: font.small }}>
            {[version ? t('member.apps.version', { version }) : null, t(`member.apps.formats.${system}`)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      <View role="list" aria-label={t('member.apps.stepsLabel', { system: name })} style={{ gap: space.sm }}>
        {steps.map(({ key, text }, i) => (
          <View key={key} role="listitem" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, marginTop: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceHigh }}>
              <Text style={{ color: colors.text, fontSize: font.small - 1, fontWeight: '800' }}>{i + 1}</Text>
            </View>
            <Text style={{ flex: 1, color: colors.text, fontSize: font.small + 1, lineHeight: 20 }}>{text}</Text>
          </View>
        ))}
      </View>
      {/* The buttons at the same height across a row: the room above them grows. */}
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="sync-outline" size={15} color={colors.textDim} />
        <Text style={{ flex: 1, color: colors.textDim, fontSize: font.small, lineHeight: 18 }}>{t(`member.apps.kept.${system}`)}</Text>
      </View>
      {file && manager ? <OpenManager href={file.url} {...manager} />
        : file ? <Download href={file.url} label={t('member.apps.downloadLabel', { system: name })} />
          : system !== 'ios' && !asking ? <Body dim>{t('member.apps.noFile')}</Body> : null}
    </View>
  );
}

function Part({ title, systems, files, asking }: { title: string; systems: CardKind[]; files: AppFiles; asking: boolean }) {
  return (
    <View role="group" aria-label={title} style={{ gap: space.md }}>
      <SectionTitle>{title}</SectionTitle>
      <Columns min={280} max={3} gap={space.lg} role="list" label={title} style={{ alignItems: 'stretch' }}>
        {systems.map((s) => <SystemCard key={s} system={s} file={fileOf(s, files)} asking={asking} mine={s === MINE} />)}
      </Columns>
    </View>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View role="group" aria-label={title}
      style={{ flex: 1, gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 3, fontWeight: '800' }}>{title}</Text>
      {children}
    </View>
  );
}

export function AppsScreen() {
  const gutter = useGutter();
  const published = useAsync((signal) => appsSource().published(signal), []);
  const shown = { files: { ...appsSource().known, ...published.data }, asking: published.loading };
  const running = desktopApp();
  const desktop = <Part key="desktop" title={t('member.apps.desktop')} systems={[...desktopOrder(MINE), 'steam']} {...shown} />;
  const mobile = <Part key="mobile" title={t('member.apps.mobile')} systems={MINE === 'ios' ? ['ios', 'android'] : MOBILE} {...shown} />;
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.xl }}>
      <View style={{ gap: space.md }}>
        <ScreenHeader title={t('prefs.apps.title')} />
        <View style={{ maxWidth: READABLE }}><Body dim>{t('member.apps.intro')}</Body></View>
        {running ? (
          <View role="status" style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: space.md,
            borderRadius: 999, backgroundColor: colors.surfaceHigh }}>
            <Ionicons name="checkmark-circle" size={18} color={colors.accent} />
            <Text style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{t('member.apps.running', { version: running.version })}</Text>
          </View>
        ) : null}
      </View>
      {/* On a phone, the phones' part first. */}
      {MINE && MOBILE.includes(MINE) ? [mobile, desktop] : [desktop, mobile]}
      <Columns min={340} max={2} gap={space.lg} style={{ alignItems: 'stretch' }}>
        <Card title={t('prefs.updates.title')}>
          <Updates />
        </Card>
        {/* One number, the site's (a music app's rule of 10/10/2026); the desktop app's own beside it when it runs. */}
        <Card title={t('member.apps.versionTitle')}>
          <Text style={{ color: colors.text, fontSize: font.body + 6, fontWeight: '800' }}>{t('prefs.version', { version: APP_VERSION })}</Text>
          {running ? <Body dim>{t('member.apps.desktopVersion', { version: running.version })}</Body> : null}
          <LinkBox href={prefsHrefs.news} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '700' }}>{t('member.apps.news')} ›</Text>
          </LinkBox>
        </Card>
      </Columns>
    </ScrollView>
  );
}
