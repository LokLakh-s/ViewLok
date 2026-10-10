// « J'aime » on a catalogue title's page (lib/likes.ts): a round button of the action row, as the library's heart
// (ui/item/LibraryTitle.tsx), in the accent colour when on. A title on ViewLok is liked there; one not on it is kept
// until it comes.

import { t } from '@/i18n';
import type { CatalogItem } from '@/lib/jellycrowd/types';
import type { useLikes } from '@/lib/likes';
import { colors } from '../../theme';
import { ActionIcon } from '../../title/Actions';

export function LikeToggle({ item, likes }: { item: CatalogItem; likes: ReturnType<typeof useLikes> }) {
  const on = likes.has(item);
  return (
    <ActionIcon icon={on ? 'heart' : 'heart-outline'} label={t('title.actions.like')}
      accessibilityLabel={t(on ? 'media.card.unfavorite' : 'media.card.favorite', { title: item.Title })} pressed={on} tint={on ? colors.accent : null}
      busy={likes.isBusy(item)} disabled={!likes.loaded} onPress={() => void likes.toggle(item)} />
  );
}
