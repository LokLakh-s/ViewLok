// The two lines under a card: what the title is, then what helps pick it (year,
// episode number). An episode goes by its series' name: "Severance", "S1 · É3 · Le Huis clos". A saga's part
// (lib/sagas.ts, 22/10/2026) is a film: its own name, then « Partie 1 · La Révolution française », as the catalogue's.

import { t } from '@/i18n';
import { episodeLabel, yearLabel } from '@/lib/format';
import type { BaseItem } from '@/lib/jellyfin/types';
import { partOf, type Sagas } from '@/lib/sagas';

export function cardText(item: BaseItem, sagas?: Sagas): { title: string; subtitle: string | null } {
  const name = item.Name ?? '';
  const part = partOf(item, sagas);
  if (part) {
    const partName = t('catalog.card.part', { n: part.part.Number });
    return { title: name || partName, subtitle: [partName, item.SeriesName].filter(Boolean).join(' · ') };
  }
  if (item.Type === 'Episode') {
    const parts = [episodeLabel(item), name].filter(Boolean);
    return { title: item.SeriesName ?? name, subtitle: parts.length ? parts.join(' · ') : null };
  }
  return { title: name, subtitle: yearLabel(item) };
}
