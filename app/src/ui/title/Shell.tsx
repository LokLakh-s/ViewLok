// The frame of a title's page (library and catalogue): one scrolling column, the hero then
// the sections in a steady rhythm, and a short word at the bottom of the window after an
// action ("Ajouté à tes médias"). While the title loads: its shape, breathing. With the sidebar,
// a way back over the hero's corner, as a music app's pages have (the phone's header has its own):
// back to the catalogue or the grid where it was (asked 19/10/2026; the PC app has no browser
// button for it).

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { t } from '@/i18n';
import { heroHeight } from '@/lib/title';
import { IconButton } from '../kit';
import { useContentWidth, useGutter, useNavFrame, useWide } from '../layout';
import { Bone, Pulse } from '../Skeleton';
import { Toast, type ToastMessage } from '../Toast';
import { colors, space } from '../theme';
import { useViewport } from '@/lib/uiScale';

type Notify = (text: string, tone?: ToastMessage['tone']) => void;

const NoticeContext = createContext<Notify>(() => {});

/** Says a word at the bottom of the window (a toast): what an action did, or why it failed. */
export const useTitleNotice = () => useContext(NoticeContext);

/** The space between the page's sections. */
export function useSectionGap(): number {
  return useWide() ? 44 : space.xxl;
}

export function TitleShell({ children, overlay }: { children: ReactNode; overlay?: ReactNode }) {
  const gap = useSectionGap();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const id = useRef(0);
  const notify = useCallback<Notify>((text, tone = 'ok') => setToast({ text, tone, id: ++id.current }), []);
  const dismiss = useCallback(() => setToast(null), []);
  const value = useMemo(() => notify, [notify]);
  return (
    <NoticeContext.Provider value={value}>
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: space.xxl * 2, gap }}>
        {children}
      </ScrollView>
      <TitleBack overHero />
      {overlay}
      <Toast message={toast} onDismiss={dismiss} dismissLabel={t('member.myMedia.dismiss')} />
    </NoticeContext.Provider>
  );
}

/**
 * Back where the member came from (home when the page was opened first), with the sidebar only: over the hero's
 * corner, or above what a page that did not load says.
 */
export function TitleBack({ overHero = false }: { overHero?: boolean }) {
  const router = useRouter();
  const gutter = useGutter();
  if (useNavFrame().top > 0) return null;
  const button = (
    <IconButton icon="chevron-back" label={t('common.back')} overImage={overHero} size={44}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
  );
  return overHero ? <View style={{ position: 'absolute', top: space.lg, left: gutter }}>{button}</View> : <View style={{ alignSelf: 'flex-start' }}>{button}</View>;
}

/** The page's shape while it loads: the hero, the title block, a row. */
export function TitleSkeleton() {
  const wide = useWide();
  const width = useContentWidth();
  const gutter = useGutter();
  const { height } = useViewport();
  const hero = heroHeight(width, height, wide);
  return (
    <Pulse label={t('title.loading')}>
      <View style={{ height: wide ? hero : hero + 220, backgroundColor: colors.surface }}>
        <View style={{ position: 'absolute', left: gutter, right: gutter, bottom: wide ? 48 : space.xl, gap: space.md, maxWidth: 640 }}>
          <Bone width={wide ? 380 : '70%'} height={wide ? 52 : 32} rounded={8} />
          <Bone width={wide ? 300 : '60%'} height={16} />
          <Bone width={wide ? 220 : '45%'} height={14} />
          <View style={{ gap: 8, paddingTop: space.sm }}>
            <Bone width="100%" height={14} />
            <Bone width="92%" height={14} />
            <Bone width="64%" height={14} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.md, paddingTop: space.md }}>
            <Bone width={wide ? 200 : '100%'} height={52} rounded={26} />
            {wide && <Bone width={48} height={48} rounded={24} />}
            {wide && <Bone width={48} height={48} rounded={24} />}
          </View>
        </View>
      </View>
    </Pulse>
  );
}
