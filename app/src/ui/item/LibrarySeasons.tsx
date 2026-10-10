// A library series' seasons at a glance, above its episodes (asked 07/10/2026): what of it is there, what is left
// to request - the catalogue's seasons (TMDB, by the series' TMDB id) with what the member finds in the library, and
// their own requests (ui/jellycrowd/SeasonsOverview.tsx). « Demander » opens the catalogue's request dialog on that
// season; the title's catalogue details, which the dialog sends with a request, are asked for then. Nothing when the
// catalogue is not shown to the member.

import { useEffect, useMemo, useState } from 'react';
import { t } from '@/i18n';
import { isoDay } from '@/lib/jellycrowd/calendar';
import { seasonLines } from '@/lib/jellycrowd/seasons';
import { useCatalogAccess } from '@/lib/jellycrowd/useAccess';
import { useSession } from '@/lib/session';
import { catalogActions } from '@/lib/title';
import { useCatalogDetails, useCatalogSeasons, type LibraryCrowd } from '@/lib/titleData';
import { RequestDialog } from '../jellycrowd/RequestDialog';
import { SeasonsOverview } from '../jellycrowd/SeasonsOverview';
import { useTitleNotice } from '../title/Shell';

/** The dialog once the title's catalogue details are there; a word at the bottom when they do not come. */
function SeasonRequest({ tmdbId, season, crowd, onClose }: { tmdbId: number; season: number; crowd: LibraryCrowd; onClose(): void }) {
  const { access } = useCatalogAccess();
  const { session } = useSession();
  const details = useCatalogDetails('tv', tmdbId);
  const notify = useTitleNotice();
  useEffect(() => {
    if (!details.error) return;
    notify(t('catalog.errors.unavailable'), 'error');
    onClose();
  }, [details.error]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!details.data || access.kind !== 'visible') return null;
  return (
    <RequestDialog item={details.data} scope={access.scope} mine={crowd.requests} onClose={onClose} onRequested={crowd.refresh}
      isAdmin={access.isAdmin && session?.user.isAdmin === true} focusSeason={season} />
  );
}

/** For a series the catalogue knows (crowd.title, a TMDB id). */
export function LibrarySeasons({ crowd, seriesId, tmdbId }: { crowd: LibraryCrowd; seriesId: string; tmdbId: number }) {
  const { access } = useCatalogAccess();
  const seasons = useCatalogSeasons('tv', tmdbId);
  const [asking, setAsking] = useState<number | null>(null);
  const lines = useMemo(
    () => (seasons.data ? seasonLines(seasons.data, crowd.requests, tmdbId, isoDay(new Date())) : null),
    [seasons.data, crowd.requests, tmdbId],
  );
  if (access.kind !== 'visible') return null;
  const a = catalogActions({
    item: { Available: true, JellyfinItemId: seriesId }, mediaType: 'tv', scope: access.scope,
    mineForTitle: crowd.requests.filter((r) => r.MediaType === 'tv' && r.TmdbId === tmdbId), quotaFull: crowd.quotaFull,
  });
  return (
    <>
      <SeasonsOverview lines={lines} failed={seasons.data === null} onRetry={seasons.reload} blocked={a.requestBlocked} sentenceWhenComplete
        onRequest={a.request ? setAsking : null} />
      {asking !== null ? <SeasonRequest tmdbId={tmdbId} season={asking} crowd={crowd} onClose={() => setAsking(null)} /> : null}
    </>
  );
}
