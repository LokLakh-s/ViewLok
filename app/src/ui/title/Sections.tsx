// The blocks under a title's hero, in one rhythm: a heading, then the content, within the
// page's gutter and 1200 points; the details grid ("Informations": credits, dates, length,
// age rating, languages, links); a row of faces ("Distribution").

import type { ReactNode } from 'react';
import { Image, Text, View, type ViewStyle } from 'react-native';
import type { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { TitleLink } from '@/bricks/types';
import { t } from '@/i18n';
import type { InfoEntry } from '@/lib/title';
import { Appear } from '../Appear';
import { ExternalLink } from '../jellycrowd/ExternalLink';
import { SectionTitle } from '../kit';
import { useGutter, useWide } from '../layout';
import { LinkBox } from '../LinkBox';
import { colors, font, pill, radius, space } from '../theme';

/** The widest a section's content goes (a computer), aligned with the page's gutter. */
export const CONTENT_MAX = 1200;

export function TitleSection({ title, label, aside, children }: {
  title: string;
  /** The region's name, when not its heading. */
  label?: string;
  /** Beside the heading (on its right, or under it when there is no room). */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const gutter = useGutter();
  return (
    <Appear>
      <View role="region" aria-label={label ?? title} style={{ paddingHorizontal: gutter, gap: space.lg, width: '100%', maxWidth: CONTENT_MAX + gutter * 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.md }}>
          <SectionTitle>{title}</SectionTitle>
          {aside ? <View style={{ marginLeft: 'auto' }}>{aside}</View> : null}
        </View>
        {children}
      </View>
    </Appear>
  );
}

/** One fact of the grid: its label in small capitals, its value under it. */
function InfoCell({ entry, value, width }: { entry: InfoEntry; value?: ReactNode; width: ViewStyle['width'] }) {
  return (
    <View role="listitem" aria-label={t('title.info.item', { label: entry.label, value: entry.text })}
      style={{ width, paddingRight: space.lg, paddingVertical: space.md - 2, gap: 4 }}>
      <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}>{entry.label}</Text>
      {value ?? <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>{entry.text}</Text>}
    </View>
  );
}

/** A pill to the trailer, TMDB, IMDb or where a brick leads (with its mark), in a new tab. */
function LinkPill({ href, title, label, icon, mark }: { href: string; title: string; label: string; icon?: 'logo-youtube'; mark?: number }) {
  return (
    <ExternalLink href={href} label={label}
      style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: space.md, borderRadius: pill(999),
        borderWidth: 1, borderColor: hovered ? colors.accent : colors.border, backgroundColor: hovered ? colors.surfaceHigh : colors.surface })}>
      {icon ? <Ionicons name={icon} size={15} color={colors.text} /> : null}
      {mark ? <Image source={mark} style={{ width: 18, height: 18 }} accessibilityIgnoresInvertColors aria-hidden /> : null}
      <Text style={{ color: colors.text, fontSize: font.small, fontWeight: '700' }}>{title}</Text>
      <Ionicons name="open-outline" size={13} color={colors.textDim} />
    </ExternalLink>
  );
}

/**
 * Under a title's summary: its trailer, the bricks' links (bricks/types.ts, useTitleLinks), then the title on TMDB and IMDb (group "Liens externes").
 */
export function ExternalLinkPills({ trailer, more = [], tmdb, imdb }: {
  trailer?: string | null; more?: readonly TitleLink[]; tmdb: string | null; imdb: string | null;
}) {
  if (!trailer && !more.length && !tmdb && !imdb) return null;
  return (
    <View role="group" aria-label={t('explore.links.label')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {trailer && <LinkPill href={trailer} icon="logo-youtube" title={t('explore.links.trailer')} label={t('explore.links.trailerLabel')} />}
      {more.map((link) => <LinkPill key={link.href} {...link} />)}
      {tmdb && <LinkPill href={tmdb} title={t('explore.links.tmdb')} label={t('explore.links.tmdbLabel')} />}
      {imdb && <LinkPill href={imdb} title={t('explore.links.imdb')} label={t('explore.links.imdbLabel')} />}
    </View>
  );
}

/** A trailer address ViewLok opens: the web's, https only. */
export const trailerUrl = (url: string | null | undefined) => (url && /^https:\/\//.test(url) ? url : null);

/**
 * "Informations": a tidy grid (three columns on a computer, two on a phone), then the
 * links out. `value` draws an entry its own way (names that open a filmography).
 */
export function InfoGrid({ entries, value, links, after }: {
  entries: readonly InfoEntry[];
  value?(entry: InfoEntry): ReactNode;
  links?: { tmdb: string | null; imdb: string | null };
  /** Under the grid (an administrator's card). */
  after?: ReactNode;
}) {
  const wide = useWide();
  const hasLinks = !!(links?.tmdb || links?.imdb);
  if (!entries.length && !hasLinks && !after) return null;
  const width = wide ? '33.333%' : '50%';
  return (
    <TitleSection title={t('title.sections.info')}>
      {entries.length ? (
        <View role="list" aria-label={t('title.info.list')}
          style={{ flexDirection: 'row', flexWrap: 'wrap', maxWidth: 980, paddingTop: space.xs, borderTopWidth: 1, borderTopColor: colors.border }}>
          {entries.map((e) => <InfoCell key={e.key} entry={e} value={value?.(e)} width={width} />)}
        </View>
      ) : null}
      {hasLinks ? (
        <View style={{ gap: space.sm }}>
          <Text style={{ color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}>{t('title.info.links')}</Text>
          <ExternalLinkPills tmdb={links!.tmdb} imdb={links!.imdb} />
        </View>
      ) : null}
      {after}
    </TitleSection>
  );
}

/** A face of "Distribution": round, the name, the role; a link when it leads somewhere. */
export function Face({ photo, name, role, width, href, label }: {
  photo: ReactNode;
  name: string;
  role?: string | null;
  width: number;
  href?: Href;
  /** The link's accessible name. */
  label?: string;
}) {
  const body = (
    <>
      {photo}
      <Text numberOfLines={2} style={{ color: colors.text, fontSize: font.small, fontWeight: '700', textAlign: 'center' }}>{name}</Text>
      {role ? <Text numberOfLines={2} style={{ color: colors.textDim, fontSize: 12, textAlign: 'center' }}>{role}</Text> : null}
    </>
  );
  const style = { width, gap: space.xs, alignItems: 'center', borderRadius: radius.sm, transitionDuration: '150ms' } as ViewStyle;
  if (!href) return <View style={style}>{body}</View>;
  return <LinkBox href={href} label={label} style={style} hoverStyle={{ transform: [{ scale: 1.04 }] }}>{body}</LinkBox>;
}

/** The size of a face, as the room allows. */
export function useFaceSize(): number {
  return useWide() ? 112 : 84;
}
