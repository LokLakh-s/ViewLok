// Where a person's name leads (asked 19/10/2026, decided 20/10/2026: to their page): their page when the member sees
// the catalogue; else, as before, their titles in Recherche (the library's, or the catalogue's films).

import type { Href } from 'expo-router';
import { personHref } from '@/lib/person';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';

/** Whether a name may lead to the person's page here. */
export function usePersonPages(): boolean {
  const { access } = useCatalogAccess();
  return access.kind === 'visible';
}

/** A library person (Jellyfin's id): their page, else `fallback`. */
export function useLibraryPersonLink(fallback: (id: string, name: string) => Href): (id: string, name: string) => Href {
  const pages = usePersonPages();
  return (id, name) => (pages ? personHref(id, name) : fallback(id, name));
}
