// How each home section is named (the same words on the home and in its editor), its hint
// in the editor, and its icon there.

import { t } from '@/i18n';
import type { HomeSection, JellyCrowdRow } from '@/lib/homeLayout';
import { CATALOG_ROWS } from '../jellycrowd/catalogRows';
import type { IconName } from '../kit';

/** The row of Découvrir a section reuses (À voir, Tendances, Les plus demandés, Pour toi), if it is one. */
export const catalogRowOf = (row: JellyCrowdRow) => CATALOG_ROWS.find((d) => d.id === row) ?? null;

export function sectionTitle(s: HomeSection): string {
  switch (s.kind) {
    case 'resume': return t('browse.home.resume');
    case 'nextUp': return t('browse.home.nextUp');
    case 'latest': return t('browse.home.latestIn', { name: s.library.name });
    case 'libraries': return t('browse.home.libraries');
    case 'friends': return t('browse.home.friends');
    case 'liked': return t('browse.home.liked');
    case 'jellycrowd': {
      if (s.row === 'myRequests') return t('homeLayout.rows.myRequests');
      if (s.row === 'releases') return t('homeLayout.rows.releases');
      return catalogRowOf(s.row)?.title() ?? s.row;
    }
  }
}

export function sectionHint(s: HomeSection): string {
  return t(`homeLayout.hints.${s.kind === 'jellycrowd' ? s.row : s.kind}`);
}

const ICONS: Record<Exclude<HomeSection['kind'], 'jellycrowd'> | JellyCrowdRow, IconName> = {
  resume: 'play-circle-outline',
  nextUp: 'play-skip-forward-outline',
  latest: 'sparkles-outline',
  libraries: 'albums-outline',
  friends: 'people-outline',
  liked: 'heart-outline',
  watchlist: 'bookmark-outline',
  trending: 'trending-up-outline',
  popular: 'flame-outline',
  forYou: 'heart-outline',
  myRequests: 'list-outline',
  releases: 'calendar-outline',
};

export const sectionIcon = (s: HomeSection): IconName => ICONS[s.kind === 'jellycrowd' ? s.row : s.kind];
