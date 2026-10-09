// Administration › Serveur › Marque, « Ton site » (docs/VERSION-PUBLIQUE.md, decision 22): the name, the colour and the
// pictures the site bears in place of the brand's (lib/siteBrand.ts; the server's brand/site.ts keeps them). What each
// picture must be is written beside it and checked here before it is sent; a preview draws the result in a dark and a
// light theme, on a computer and a phone. Shown only where the brand lets its administrator set it (a brand of its own,
// fixed by its charter, shows none).

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, Platform, Text, View } from 'react-native';
import { brand } from '@/brand';
import { num, t, type Key } from '@/i18n';
import { jellycrowd } from '@/lib/jellycrowd';
import { adminErrorMessage } from '@/lib/jellycrowd/admin/errors';
import {
  loadSiteBrand, misfit, parseSiteBrand, PICTURE_KINDS, PICTURE_RULES, pictureUrl, setSiteBrand, SITE_NAME_MAX, useSiteBrand,
  type Misfit, type PictureKind, type SiteBrand,
} from '@/lib/siteBrand';
import { Pressable } from '@/ui/Pressable';
import { Mark, Wordmark, type LockupLook } from '../../Brand';
import { Segmented } from '../../Segmented';
import { ACCENTS, colors, font, paletteOf, radius, space, type Palette } from '../../theme';
import { useConfirm } from '../ConfirmDialog';
import { SmallButton } from '../controls';
import { SettingsCard } from '../settings/Frame';
import { base64Of, Input, pickFile } from '../settings/inputs';
import { Note } from './ServerForm';

const P = 'server.branding.site';
const key = (k: string) => `${P}.${k}` as Key;
const APP = { app: brand.name };

/** What a name may not hold (the server refuses it too). */
const BAD_NAME = /[<>\p{Cc}]/u;

const TYPE_NAMES: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP' };
const MB = 1024 * 1024;

/** A picture's smallest size, as its hint says it. */
const SMALLEST: Partial<Record<PictureKind, string>> = {
  Logo: '512 × 512', LogoLight: '512 × 512', Favicon: '64 × 64', MailBanner: '1200 × 493', SignInBackground: '1280 × 720',
};

/** Why a picture was refused, in words. */
export function misfitText(kind: PictureKind, m: Misfit): string {
  switch (m.why) {
    case 'type': return t(key('why.type'), { types: PICTURE_RULES[kind].types.map((x) => TYPE_NAMES[x] ?? x).join(', ') });
    case 'heavy': {
      const max = m.max ?? PICTURE_RULES[kind].maxBytes;
      return t(key('why.heavy'), { max: max >= MB ? t('catalog.units.decimal.MB', { value: num(max / MB) }) : t('catalog.units.decimal.KB', { value: num(max / 1024) }) });
    }
    case 'small': return t(key('why.small'), { size: SMALLEST[kind] ?? `${m.min ?? 0} px` });
    case 'high': return t(key('why.high'), { min: m.min ?? 120 });
    case 'wide': return t(key('why.wide'), { max: m.max ?? 6 });
    default: return t(key(`why.${m.why}`));
  }
}

/** A picked file's size in pixels (the browser reads it); 0 × 0: not a picture it can read. */
const pixelsOf = (file: File) => new Promise<[number, number]>((resolve) => {
  const url = URL.createObjectURL(file);
  const img = document.createElement('img');
  const done = (size: [number, number]) => { URL.revokeObjectURL(url); resolve(size); };
  img.onload = () => done([img.naturalWidth, img.naturalHeight]);
  img.onerror = () => done([0, 0]);
  img.src = url;
});

/** The palette a preview is drawn in: the site's colour (else the brand's theme) on a dark or a light background. */
function previewPalette(accent: string | null, light: boolean): Palette {
  if (light) return paletteOf({ base: 'light', accent: accent ?? brand.theme.accent });
  return paletteOf(accent && accent !== brand.theme.accent ? { base: 'dark', accent } : { preset: brand.theme.id });
}

const lookOf = (site: SiteBrand, p: Palette): LockupLook => ({ site, bg: p.bg, accent: p.accent, text: p.text });

export function SiteBrandSection() {
  const site = useSiteBrand();
  // Read again on opening: another administrator may have changed it since the app started.
  useEffect(() => {
    const c = new AbortController();
    void loadSiteBrand(fetch, c.signal);
    return () => c.abort();
  }, []);
  if (!site.editable) return null;
  return <Editor site={site} />;
}

/** What the last change of the name or the colour did: the whole app is drawn again then (lib/theme.tsx), this page too,
 * and says it once drawn (soon after, or not at all: nothing was drawn again). */
let said: { note: string; error: boolean; at: number } | null = null;

function Editor({ site }: { site: SiteBrand }) {
  const [name, setName] = useState(site.name ?? '');
  const [accent, setAccent] = useState<string | null>(site.accent);
  const [state, setState] = useState<{ busy: boolean; note: string | null; error: boolean }>(() => {
    const was = said && Date.now() - said.at < 3000 ? said : null;
    said = null;
    return { busy: false, note: was?.note ?? null, error: was?.error ?? false };
  });
  const { element, ask } = useConfirm();
  // What the server says since (read again on opening, or saved elsewhere): the fields follow it.
  useEffect(() => {
    setName(site.name ?? '');
    setAccent(site.accent);
  }, [site.name, site.accent]);
  const typed = name.trim();
  const bad = BAD_NAME.test(typed);
  const changed = typed !== (site.name ?? '') || accent !== site.accent;
  const draft: SiteBrand = { ...site, name: typed || null, accent };
  const anything = !!site.name || !!site.accent || Object.keys(site.pictures).length > 0;

  const save = async () => {
    setState({ busy: true, note: null, error: false });
    try {
      const next = parseSiteBrand(await jellycrowd.post<unknown>('/Brand', { Name: typed || null, Accent: accent }));
      said = { note: t(key('saved')), error: false, at: Date.now() };
      if (next) setSiteBrand(next);
      setName(next?.name ?? '');
      setAccent(next?.accent ?? null);
      setState({ busy: false, note: t(key('saved')), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };
  const reset = async () => {
    if (!(await ask({ title: t(key('reset'), APP), message: t(key('resetConfirm'), APP), confirmLabel: t(key('reset'), APP), danger: true }))) return;
    setState({ busy: true, note: null, error: false });
    try {
      let last: unknown = await jellycrowd.post<unknown>('/Brand', { Name: null, Accent: null });
      for (const kind of PICTURE_KINDS) {
        if (site.pictures[kind]) last = await jellycrowd.post<unknown>(`/Brand/Picture/${kind}/Remove`, undefined);
      }
      const next = parseSiteBrand(last);
      said = { note: t(key('resetDone'), APP), error: false, at: Date.now() };
      if (next) setSiteBrand(next);
      setName('');
      setAccent(null);
      setState({ busy: false, note: t(key('resetDone'), APP), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      <SettingsCard heading={t(key('heading'))} intro={t(key('intro'), APP)}>
        <View style={{ gap: space.xs, maxWidth: 420 }}>
          <Label text={t(key('name'))} />
          <Input label={t(key('name'))} value={name} placeholder={brand.name} invalid={bad} onChangeText={(v) => setName(v.slice(0, SITE_NAME_MAX))} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
            <Hint text={bad ? t(key('nameBad')) : t(key('nameHint'), { max: SITE_NAME_MAX })} error={bad} />
            <Text style={{ color: typed.length > 12 ? colors.gold : colors.textDim, fontSize: font.small }}>{t(key('nameCount'), { n: typed.length, max: SITE_NAME_MAX })}</Text>
          </View>
        </View>
        <View style={{ gap: space.xs }}>
          <Label text={t(key('accent'))} />
          <View role="radiogroup" aria-label={t(key('accent'))} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {ACCENTS.map((a) => {
              const own = a === brand.theme.accent;
              const on = (accent ?? brand.theme.accent) === a;
              return (
                <Pressable key={a} role="radio" aria-checked={on} accessibilityLabel={own ? t(key('accentOwn'), APP) : t(key('accentLabel'), { hex: a })}
                  onPress={() => setAccent(own ? null : a)}
                  style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: a, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: on ? colors.text : 'transparent' }}>
                  {on ? <Ionicons name="checkmark" size={18} color={paletteOf({ base: 'dark', accent: a }).accentText} /> : null}
                </Pressable>
              );
            })}
          </View>
          <Hint text={t(key('accentHint'))} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SmallButton title={t(key('save'))} kind="primary" icon="checkmark" busy={state.busy} disabled={!changed || bad} onPress={() => void save()} />
        </View>
        {state.note ? <Note text={state.note} error={state.error} /> : null}
      </SettingsCard>
      <SettingsCard heading={t(key('pictures'))} intro={t(key('picturesIntro'))}>
        {Platform.OS !== 'web' ? <Hint text={t(key('webOnly'))} /> : null}
        {PICTURE_KINDS.map((kind) => <PictureRow key={kind} kind={kind} site={site} accent={accent} />)}
      </SettingsCard>
      <SettingsCard heading={t(key('preview'))}>
        <Preview site={draft} />
      </SettingsCard>
      {anything ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <SmallButton title={t(key('reset'), APP)} kind="danger" icon="refresh" disabled={state.busy} onPress={() => void reset()} />
        </View>
      ) : null}
      <View style={{ gap: space.xs, marginTop: space.md }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: font.body + 4, fontWeight: '800' }}>{t('server.branding.jellyfin')}</Text>
        <Hint text={t('server.branding.jellyfinIntro')} />
      </View>
      {element}
    </View>
  );
}

const Label = ({ text }: { text: string }) => <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{text}</Text>;
const Hint = ({ text, error = false }: { text: string; error?: boolean }) => (
  <Text style={{ color: error ? colors.danger : colors.textDim, fontSize: font.small, lineHeight: 19, flexShrink: 1 }}>{text}</Text>
);

/** One picture: what it must be, the one in place (its size), choose another or remove it. */
function PictureRow({ kind, site, accent }: { kind: PictureKind; site: SiteBrand; accent: string | null }) {
  const [state, setState] = useState<{ busy: boolean; note: string | null; error: boolean }>({ busy: false, note: null, error: false });
  const { element, ask } = useConfirm();
  const present = site.pictures[kind];
  const uri = pictureUrl(kind, site);
  const label = t(key(`kind.${kind}`));
  const light = kind.endsWith('Light');
  const ground = previewPalette(accent, light).bg;
  const wide = kind === 'MailBanner' || kind === 'SignInBackground';
  const ratio = present ? present.width / present.height : 1;
  const thumb = wide ? { width: 160, height: 160 / ratio } : { height: 56, width: Math.min(220, 56 * ratio) };

  const choose = async () => {
    const file = await pickFile(PICTURE_RULES[kind].types.join(','));
    if (!file) return;
    const [w, h] = await pixelsOf(file);
    const why = misfit(kind, file.type, file.size, w, h);
    if (why) {
      setState({ busy: false, note: misfitText(kind, why), error: true });
      return;
    }
    setState({ busy: true, note: null, error: false });
    try {
      const next = parseSiteBrand(await jellycrowd.post<unknown>(`/Brand/Picture/${kind}`, { Data: await base64Of(file) }));
      if (next) setSiteBrand(next);
      setState({ busy: false, note: t(key('uploaded')), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };
  const remove = async () => {
    if (!(await ask({ title: `${t(key('remove'))} · ${label}`, message: t(key('removeConfirm'), { instead: t(key(`instead.${kind}`), APP) }), confirmLabel: t(key('remove')), danger: true }))) return;
    setState({ busy: true, note: null, error: false });
    try {
      const next = parseSiteBrand(await jellycrowd.post<unknown>(`/Brand/Picture/${kind}/Remove`, undefined));
      if (next) setSiteBrand(next);
      setState({ busy: false, note: t(key('removed')), error: false });
    } catch (e) {
      setState({ busy: false, note: adminErrorMessage(e, true), error: true });
    }
  };

  return (
    <View role="group" aria-label={label} style={{ gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Label text={label} />
      <Hint text={t(key(`hint.${kind}`))} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        {present && uri ? (
          <View style={{ gap: 4 }}>
            <View style={{ padding: space.sm, borderRadius: radius.sm, backgroundColor: ground, borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start' }}>
              <Image source={{ uri }} accessibilityLabel={label} resizeMode="contain" style={thumb} />
            </View>
            <Text style={{ color: colors.textDim, fontSize: font.small }}>{t(key('size'), { width: present.width, height: present.height })}</Text>
          </View>
        ) : (
          <Text style={{ color: colors.textDim, fontSize: font.small, fontStyle: 'italic' }}>{t(key('none'))}</Text>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {Platform.OS === 'web' ? (
            <SmallButton title={t(key(present ? 'replace' : 'choose'))} label={`${t(key(present ? 'replace' : 'choose'))} · ${label}`} icon="cloud-upload-outline"
              busy={state.busy} onPress={() => void choose()} />
          ) : null}
          {present ? (
            <SmallButton title={t(key('remove'))} label={`${t(key('remove'))} · ${label}`} icon="trash-outline" kind="danger" disabled={state.busy} onPress={() => void remove()} />
          ) : null}
        </View>
      </View>
      {state.note ? <Note text={state.note} error={state.error} /> : null}
      {element}
    </View>
  );
}

/** The draft as members would see it: the sidebar and the browser's tab on a computer, the top bar on a phone. */
function Preview({ site }: { site: SiteBrand }) {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [device, setDevice] = useState<'computer' | 'phone'>('computer');
  const p = previewPalette(site.accent, theme === 'light');
  const look = lookOf(site, p);
  const name = site.name ?? brand.name;
  const light = theme === 'light';
  const tabIcon = pictureUrl('Favicon', site) ?? (light && site.pictures.LogoLight ? pictureUrl('LogoLight', site) : pictureUrl('Logo', site));
  const bar = (w: string, c = p.textDim) => <View style={{ height: 8, width: w as `${number}%`, borderRadius: 4, backgroundColor: c, opacity: 0.5 }} />;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Segmented<'dark' | 'light'> label={t(key('previewTheme'))} value={theme} onChange={setTheme}
          options={[{ value: 'dark', label: t(key('previewDark')) }, { value: 'light', label: t(key('previewLight')) }]} />
        <Segmented<'computer' | 'phone'> label={t(key('previewDevice'))} value={device} onChange={setDevice}
          options={[{ value: 'computer', label: t(key('previewComputer')) }, { value: 'phone', label: t(key('previewPhone')) }]} />
      </View>
      {device === 'computer' ? (
        <View role="img" aria-label={`${t(key('preview'))} · ${t(key('previewComputer'))}`}
          style={{ maxWidth: 560, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
          <View style={{ flexDirection: 'row', backgroundColor: p.surfaceHigh, paddingTop: 6, paddingHorizontal: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, maxWidth: 220,
              backgroundColor: p.bg, borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
              {tabIcon ? <Image source={{ uri: tabIcon }} style={{ width: 16, height: 16 }} resizeMode="contain" /> : <Mark height={16} look={look} />}
              <Text numberOfLines={1} style={{ color: p.text, fontSize: 12, flexShrink: 1 }}>{name}</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', minHeight: 220 }}>
            <View style={{ width: 200, backgroundColor: p.surface, padding: space.md, gap: space.md, borderRightWidth: 1, borderRightColor: p.border }}>
              <Wordmark size={20} look={look} />
              <View style={{ gap: 10, marginTop: space.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, borderRadius: 6, backgroundColor: `${p.accent}33` }}>
                  <Ionicons name="home" size={14} color={p.accent} />
                  <Text style={{ color: p.text, fontSize: 12, fontWeight: '600' }}>{t(key('previewHome'))}</Text>
                </View>
                {bar('70%')}{bar('55%')}{bar('62%')}
              </View>
            </View>
            <View style={{ flex: 1, padding: space.md, gap: space.sm }}>
              {bar('40%', p.text)}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[0, 1, 2].map((i) => <View key={i} style={{ flex: 1, aspectRatio: 2 / 3, borderRadius: 6, backgroundColor: p.surfaceHigh }} />)}
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: p.border }}>
                <View style={{ width: '40%', height: 4, borderRadius: 2, backgroundColor: p.accent }} />
              </View>
            </View>
          </View>
        </View>
      ) : (
        <View role="img" aria-label={`${t(key('preview'))} · ${t(key('previewPhone'))}`}
          style={{ width: 240, borderRadius: 24, overflow: 'hidden', borderWidth: 6, borderColor: p.surfaceHigh, backgroundColor: p.bg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: p.surface }}>
            <Wordmark size={16} look={look} />
            <Ionicons name="search" size={16} color={p.textDim} />
          </View>
          <View style={{ padding: space.md, gap: space.sm, minHeight: 260 }}>
            {bar('50%', p.text)}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[0, 1].map((i) => <View key={i} style={{ flex: 1, aspectRatio: 2 / 3, borderRadius: 6, backgroundColor: p.surfaceHigh }} />)}
            </View>
            {bar('65%')}{bar('45%')}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: space.sm, backgroundColor: p.surface, borderTopWidth: 1, borderTopColor: p.border }}>
            <Ionicons name="home" size={16} color={p.accent} />
            <Ionicons name="search" size={16} color={p.textDim} />
            <Ionicons name="library" size={16} color={p.textDim} />
          </View>
        </View>
      )}
    </View>
  );
}
