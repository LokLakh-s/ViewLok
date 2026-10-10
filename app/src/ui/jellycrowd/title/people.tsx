// A catalogue title's people, as JellyCrowd's detail popup shows them (Web/catalog.js,
// openModal and renderCast; GET Catalog/Details: Models/CatalogItem.cs, Cast / Directors /
// Writers as Models/CastMember.cs):
//
//   credits  "Réalisation", "Scénario" in the details grid: each name opens that person's
//            filmography
//   cast     the billed cast (up to 15), photo, name, role; each opens their filmography
//
// A filmography is Recherche's catalogue filtered by the person (Discover, withPeople): films
// only, so with films not offered on this server, names are not links (catalog.js,
// applyPersonFilter).

import { Text } from 'react-native';
import { Link, type Href } from 'expo-router';
import { t } from '@/i18n';
import { filmographyHref } from '@/lib/jellycrowd/routes';
import { personHref } from '@/lib/person';
import { usePersonPages } from '../../person/usePersonLink';
import type { CastMember } from '@/lib/jellycrowd/types';
import { Row } from '../../Row';
import { colors, font } from '../../theme';
import { Face, useFaceSize } from '../../title/Sections';
import { PersonPhoto } from '../PersonPhoto';
import type { TitleContext } from './context';

/** Whether a person can lead to their filmography here. */
const linkable = (ctx: TitleContext, p: Pick<CastMember, 'Id'>) => ctx.scope.movies && p.Id > 0;

/** Where a name leads: the person's page (20/10/2026), else their filmography when it can (ui/person/usePersonLink.ts). */
function usePersonLink(ctx: TitleContext): (id: number, name: string) => Href | undefined {
  const pages = usePersonPages();
  return (id, name) => (pages && id > 0 ? personHref(id) : linkable(ctx, { Id: id }) ? filmographyHref(id, name) : undefined);
}

/** "A, B": each name a link to their filmography when it can be (a value of the details grid). */
export function PeopleNames({ ctx, people }: { ctx: TitleContext; people: readonly { id: string | number; name: string }[] }) {
  const link = usePersonLink(ctx);
  const pages = usePersonPages();
  return (
    <Text style={{ color: colors.text, fontSize: font.body, lineHeight: 22 }}>
      {people.map((p, i) => {
        const id = Number(p.id);
        const href = link(id, p.name);
        return (
          <Text key={`${p.id}:${p.name}`}>
            {i > 0 ? ', ' : ''}
            {href ? (
              <Link href={href} aria-label={t(pages ? 'title.info.personPage' : 'explore.cast.personFilmography', { name: p.name })}
                style={{ color: colors.text, textDecorationLine: 'underline', textDecorationColor: colors.textDim } as object}>
                {p.name}
              </Link>
            ) : p.name}
          </Text>
        );
      })}
    </Text>
  );
}

/** The billed cast, as a row of faces (catalog.js, renderCast). */
export function Cast({ ctx }: { ctx: TitleContext }) {
  const size = useFaceSize();
  const link = usePersonLink(ctx);
  const pages = usePersonPages();
  const cast = (ctx.item.Cast ?? []).filter((m) => m.Name);
  if (!cast.length) return null;
  return (
    <Row title={t('explore.cast.title')}>
      {cast.map((m) => {
        const who = m.Character ? t('explore.cast.member', { name: m.Name, character: m.Character }) : m.Name;
        return (
          <Face key={`${m.Id}:${m.Name}`} photo={<PersonPhoto path={m.ProfilePath} name={m.Name} size={size} />} name={m.Name} role={m.Character}
            width={size} href={link(m.Id, m.Name)} label={pages ? t('title.info.personPage', { name: m.Name }) : t('explore.cast.filmography', { who })} />
        );
      })}
    </Row>
  );
}
