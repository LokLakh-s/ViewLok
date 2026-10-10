// A title's page in the library: a film, a series or an episode (ui/item/LibraryTitle.tsx,
// in the layout every title page shares, ui/title/), or a collection (ui/lists/CollectionTitle.tsx, 20/10/2026). A season has no page of its own: its
// series' page shows it, open on that season. Back from the player, the page loads again ("Reprendre à …",
// progress, seen), once Jellyfin has the stop.

import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { t } from '@/i18n';
import { errorMessage, JellyfinError } from '@/lib/jellyfin/client';
import { seasonHref } from '@/lib/routes';
import { useLibraryPage } from '@/lib/titleData';
import { useOnReturn } from '@/lib/useOnReturn';
import { LibraryTitle } from '@/ui/item/LibraryTitle';
import { CollectionTitle } from '@/ui/lists/CollectionTitle';
import { ErrorBox } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { TitleBack, TitleShell, TitleSkeleton } from '@/ui/title/Shell';
import { space } from '@/ui/theme';

export default function ItemScreen() {
  const { id, season } = useLocalSearchParams<{ id: string; season?: string }>();
  const router = useRouter();
  const gutter = useGutter();
  const page = useLibraryPage(id);
  // Back from the player: where it stopped, what was seen.
  const [returns, setReturns] = useState(0);
  useOnReturn(() => {
    page.reload();
    setReturns((n) => n + 1);
  });

  // A season has no page of its own: its series' page shows it, open on it.
  const seasonOf = page.data?.item.Type === 'Season' ? page.data.item.SeriesId : undefined;
  useEffect(() => { if (seasonOf) router.replace(seasonHref(seasonOf, id)); }, [seasonOf, id, router]);

  if (!page.data || (page.loading && page.data.item.Id !== id)) {
    if (!page.error) return <TitleShell><TitleSkeleton /></TitleShell>;
    const gone = page.error instanceof JellyfinError && (page.error.status === 404 || page.error.status === 400);
    return (
      <View style={{ padding: gutter, gap: space.md }}>
        <TitleBack />
        <ErrorBox message={gone ? t('browse.item.notFound') : errorMessage(page.error)} onRetry={gone ? undefined : page.reload} />
      </View>
    );
  }
  return (
    <TitleShell>
      {page.data.item.Type === 'BoxSet'
        ? <CollectionTitle key={page.data.item.Id} item={page.data.item} onChanged={page.reload} />
        : <LibraryTitle key={page.data.item.Id} page={page.data} season={season} refresh={returns} onChanged={page.reload} onRetrySeasons={page.reload} />}
    </TitleShell>
  );
}
