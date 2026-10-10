// /person/[id]: a person's page (ui/person/PersonScreen.tsx). The id is TMDB's; a library person's Jellyfin id (from a
// library title's cast) is turned into theirs first (Jellyfin keeps it: ProviderIds.Tmdb), else their titles in
// Recherche's library, as before the page existed. `?row=` opens a row's whole list.

import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { api, jellyfin } from '@/lib/jellyfin';
import { isPersonRow, personHref } from '@/lib/person';
import { personTitlesHref } from '@/lib/search/address';
import { tmdbPersonId } from '@/lib/search/personCarry';
import { Loading } from '@/ui/kit';
import { PersonScreen } from '@/ui/person/PersonScreen';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

function LibraryPerson({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  useEffect(() => {
    const controller = new AbortController();
    api.item(jellyfin, id, controller.signal).then(
      (person) => {
        const tmdb = tmdbPersonId(person);
        router.replace(tmdb ? personHref(tmdb) : personTitlesHref(id, name || person.Name || ''));
      },
      () => { if (!controller.signal.aborted) router.replace(personTitlesHref(id, name)); },
    );
    return () => controller.abort();
  }, [id, name, router]);
  return <Loading label={t('title.person.loading')} />;
}

export default function PersonRoute() {
  const params = useLocalSearchParams<{ id: string; row?: string; name?: string }>();
  const id = first(params.id);
  const row = first(params.row);
  if (/^\d+$/.test(id)) return <PersonScreen key={id} id={Number(id)} row={isPersonRow(row) ? row : null} />;
  return <LibraryPerson id={id} name={first(params.name)} />;
}
