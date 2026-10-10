// Settings › Nouveautés (lib/news.ts): what changed in ViewLok, the newest first, five versions, the
// rest behind « Versions d'avant »; a tag of colour a line (new, better, fixed); « Détails » a version for
// the curious. Opening it reads the news: the dots go.

import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { currentLang, locale, t } from '@/i18n';
import { loadNews, markNewsRead, newsFor, type NewsKind, type NewsRelease, type NewsText } from '@/lib/news';
import { APP_VERSION } from '@/lib/config';
import { Body, Button, ErrorText, Loading } from './kit';
import { useGutter } from './layout';
import { ScreenHeader } from './nav/ScreenHeader';
import { useNav } from './nav/NavState';
import { colors, font, radius, READABLE, space } from './theme';

const FIRST = 5;
const MORE = 25;
const say = (x: NewsText) => x[currentLang()] || x.fr;

function when(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(locale(), sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

const TAG: Record<NewsKind, () => string> = { new: () => colors.accent, better: () => colors.gold, fixed: () => colors.textDim };

function Release({ release, mine }: { release: NewsRelease; mine: boolean }) {
  const [open, setOpen] = useState(false);
  const detailed = release.items.some((i) => i.detail);
  const name = release.title ? say(release.title) : t('news.version', { version: release.version });
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
        <Text role="heading" aria-level={2} style={{ color: colors.text, fontSize: font.body + 1, fontWeight: '700' }}>{name}</Text>
        <Text style={{ color: colors.textDim, fontSize: font.small }}>· {when(release.date)}</Text>
        {mine ? (
          <View style={{ backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1 }}>
            <Text style={{ color: colors.accentText, fontSize: 11, fontWeight: '700' }}>{t('news.yours')}</Text>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {detailed ? (
          <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={t(open ? 'news.hideDetailsOf' : 'news.detailsOf', { name })} onPress={() => setOpen(!open)} hitSlop={6}>
            <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '600' }}>{t(open ? 'news.hideDetails' : 'news.details')}</Text>
          </Pressable>
        ) : null}
      </View>
      {release.items.map((item, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ borderWidth: 1, borderColor: TAG[item.kind](), borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1, alignSelf: 'flex-start', marginTop: 2 }}>
            <Text style={{ color: TAG[item.kind](), fontSize: 11, fontWeight: '700' }}>{t(`news.kind.${item.kind}`)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: colors.text, fontSize: font.body }}>{say(item.text)}</Text>
            {open && item.detail ? <Text style={{ color: colors.textDim, fontSize: font.small }}>{say(item.detail)}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function NewsScreen() {
  const gutter = useGutter();
  // An administrator sees their lines (« Administration »'s right, lib/nav.ts).
  const { rights } = useNav();
  const [all, setAll] = useState<NewsRelease[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(FIRST);
  useEffect(() => {
    markNewsRead();
    loadNews().then(setAll, () => setFailed(true));
  }, []);
  const releases = all ? newsFor(all, rights.admin) : [];
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingVertical: space.xl, gap: space.lg }}>
      <ScreenHeader title={t('news.title')} />
      <View style={{ maxWidth: READABLE, gap: space.lg }}>
        <Body dim>{t('news.intro', { version: APP_VERSION })}</Body>
        {failed ? <ErrorText>{t('news.failed')}</ErrorText> : !all ? <Loading /> : null}
        {releases.slice(0, shown).map((r) => <Release key={r.version} release={r} mine={r.version === APP_VERSION} />)}
        {releases.length > shown ? (
          <Button kind="secondary" title={shown === FIRST ? t('news.older', { count: releases.length - shown }) : t('news.more', { count: releases.length - shown })}
            onPress={() => setShown(shown + MORE)} />
        ) : null}
      </View>
    </ScrollView>
  );
}

/** The dot on what leads to unread news (the avatar, the menu's line). */
export function UnreadDot({ size = 8 }: { size?: number }) {
  return <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent }} />;
}
