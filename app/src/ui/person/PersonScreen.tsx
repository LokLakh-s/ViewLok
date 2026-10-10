// A person's page (/person/[id], lib/person.ts): their photo, what they do, their birth (and death), their biography
// folded (Wikipédia's introduction or TMDB's, its source said: Wikipédia's licence asks for it), the way to their films
// in Recherche; then their titles in rows, as a music app's artist page, each card saying where the title stands for the
// member (on ViewLok, requested, to request); "Voir plus…" opens a row's whole list (?row=), newest first.
// A member who does not see the catalogue gets what the catalogue's screens say then (AccessGate).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t, type Key } from '@/i18n';
import { catalogLocale, jellycrowd } from '@/lib/jellycrowd';
import { failureKind } from '@/lib/jellycrowd/access';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { knownLabel, lifeLines, personApi, personRowHref, personRows, rowItems, ROW_SHOWN, type PersonPage, type PersonRow } from '@/lib/person';
import { filmographyHref } from '@/lib/search/address';
import { useAsync } from '@/lib/useAsync';
import { ButtonLink } from '../jellycrowd/ButtonLink';
import { CatalogCard } from '../jellycrowd/CatalogCard';
import { useGridColumns } from '../jellycrowd/CatalogGrid';
import { ExternalLink } from '../jellycrowd/ExternalLink';
import { AccessGate } from '../jellycrowd/Notice';
import { PersonPhoto } from '../jellycrowd/PersonPhoto';
import { ErrorBox, Loading } from '../kit';
import { useCardSizes, useGutter, useWide } from '../layout';
import { Row } from '../Row';
import { useCardStates } from '../search/CatalogBrowse';
import { colors, font, space } from '../theme';
import { TitleBack, TitleShell } from '../title/Shell';

/** A biography longer than this folds, "Plus" unfolds it. */
const FOLD_CHARS = 420;

const ROW_TITLES: Record<PersonRow, Key> = {
  library: 'title.person.rows.library', best: 'title.person.rows.best', films: 'title.person.rows.films', series: 'title.person.rows.series',
  shorts: 'title.person.rows.shorts', directing: 'title.person.rows.directing', writing: 'title.person.rows.writing', appearances: 'title.person.rows.appearances',
};

function Biography({ bio }: { bio: NonNullable<PersonPage['Biography']> }) {
  const [open, setOpen] = useState(false);
  const long = bio.Text.length > FOLD_CHARS;
  return (
    <View style={{ gap: space.sm, maxWidth: 720 }}>
      <Text numberOfLines={long && !open ? 6 : undefined} style={{ color: colors.text, fontSize: font.body, lineHeight: 23 }}>{bio.Text}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.xs }}>
        {long ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t(open ? 'title.person.lessLabel' : 'title.person.moreLabel')} aria-expanded={open}
            onPress={() => setOpen((o) => !o)} hitSlop={6}>
            <Text style={{ color: colors.accent, fontSize: font.body, fontWeight: '700' }}>{t(open ? 'title.person.less' : 'title.person.more')}</Text>
          </Pressable>
        ) : null}
        {bio.Source === 'wikipedia' && bio.Url ? (
          <ExternalLink href={bio.Url} label={t('title.person.wikipediaLabel')}>
            <Text style={{ color: colors.textDim, fontSize: font.small, textDecorationLine: 'underline' }}>{t('title.person.wikipedia')}</Text>
          </ExternalLink>
        ) : (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('title.person.tmdb')}</Text>
        )}
      </View>
    </View>
  );
}

function Header({ page, isChild }: { page: PersonPage; isChild: boolean }) {
  const wide = useWide();
  const gutter = useGutter();
  const size = wide ? 200 : 132;
  const known = knownLabel(page);
  return (
    <View style={{ paddingHorizontal: gutter, paddingTop: wide ? 76 : space.lg, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch', gap: wide ? 36 : space.lg }}>
      <View style={{ alignItems: wide ? 'flex-start' : 'center' }}>
        <PersonPhoto path={page.ProfilePath} name={page.Name} size={size} />
      </View>
      <View style={{ flex: wide ? 1 : undefined, gap: space.md, minWidth: 0 }}>
        <View style={{ gap: space.xs }}>
          {known ? <Text style={{ color: colors.accent, fontSize: font.small, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' }}>{known}</Text> : null}
          <Text role="heading" aria-level={1} style={{ color: colors.text, fontSize: wide ? 40 : 28, fontWeight: '800', lineHeight: wide ? 46 : 34 }}>{page.Name}</Text>
          {lifeLines(page).map((line) => <Text key={line} style={{ color: colors.textDim, fontSize: font.body, lineHeight: 22 }}>{line}</Text>)}
        </View>
        {page.Biography ? <Biography bio={page.Biography} /> : null}
        {/* Their films in Recherche's catalogue, with every filter (not for a child: its Recherche is the library). */}
        {!isChild ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <ButtonLink href={filmographyHref(page.Id, page.Name)} icon="search" kind="secondary" title={t('title.person.inSearch')}
              label={t('title.person.inSearchLabel', { name: page.Name })} compact />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Rows({ page, stateOf }: { page: PersonPage; stateOf(item: CatalogItem): CardState }) {
  const router = useRouter();
  const { poster } = useCardSizes();
  const gutter = useGutter();
  const rows = personRows(page);
  if (!rows.length) return <Text style={{ paddingHorizontal: gutter, color: colors.textDim, fontSize: font.body }}>{t('title.person.nothing', { name: page.Name })}</Text>;
  return (
    <>
      {rows.map(({ row, items }) => {
        const title = t(ROW_TITLES[row]);
        const more = row !== 'best' && items.length > ROW_SHOWN;
        return (
          <Row key={row} title={title}
            action={more ? { title: t('title.person.seeMore'), label: t('title.person.seeMoreLabel', { title, count: items.length }), onPress: () => router.push(personRowHref(page.Id, row)) } : undefined}>
            {items.slice(0, ROW_SHOWN).map((item) => <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={stateOf(item)} />)}
          </Row>
        );
      })}
    </>
  );
}

/** A row's whole list ("Voir plus…"), newest first, as a grid. */
function FullRow({ page, row, stateOf }: { page: PersonPage; row: PersonRow; stateOf(item: CatalogItem): CardState }) {
  const { cardWidth, gap } = useGridColumns();
  const gutter = useGutter();
  const items = rowItems(page, row);
  const title = t(ROW_TITLES[row]);
  return (
    <View style={{ paddingHorizontal: gutter, gap: space.lg }}>
      <Text role="heading" aria-level={2} style={{ color: colors.text, fontSize: font.title, fontWeight: '800' }}>
        {t('title.person.rowOf', { title, name: page.Name })} <Text style={{ color: colors.textDim, fontWeight: '600' }}>{items.length}</Text>
      </Text>
      <View role="list" aria-label={title} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: gap, rowGap: gap + space.sm }}>
        {items.map((item) => (
          <View role="listitem" key={`${item.MediaType}:${item.TmdbId}`}>
            <CatalogCard item={item} width={cardWidth} state={stateOf(item)} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function PersonScreen({ id, row }: { id: number; row: PersonRow | null }) {
  const { access, retry } = useCatalogAccess();
  const gutter = useGutter();
  if (access.kind !== 'visible') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: gutter, gap: space.md }}>
        <TitleBack />
        <AccessGate access={access} retry={retry} />
      </View>
    );
  }
  return <Person id={id} row={row} access={access} />;
}

function Person({ id, row, access }: { id: number; row: PersonRow | null; access: Extract<ReturnType<typeof useCatalogAccess>['access'], { kind: 'visible' }> }) {
  const gutter = useGutter();
  const stateOf = useCardStates(access);
  const page = useAsync((signal) => personApi.page(jellycrowd, id, catalogLocale(), signal), [id]);
  if (!page.data) {
    return page.error ? (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: gutter, gap: space.md }}>
        <TitleBack />
        <ErrorBox message={failureKind(page.error) === 'notFound' ? t('title.person.notFound') : catalogErrorMessage(page.error)}
          onRetry={failureKind(page.error) === 'notFound' ? undefined : page.reload} />
      </View>
    ) : <Loading label={t('title.person.loading')} />;
  }
  return (
    <TitleShell>
      <Header page={page.data} isChild={access.isChild} />
      {row ? <FullRow page={page.data} row={row} stateOf={stateOf} /> : <Rows page={page.data} stateOf={stateOf} />}
      <View style={{ paddingHorizontal: gutter, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Ionicons name="information-circle-outline" size={14} color={colors.textDim} />
        <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('title.person.credits')}</Text>
      </View>
    </TitleShell>
  );
}
