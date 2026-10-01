// A catalogue title's page: /discover/movie/603, /discover/tv/95396, in the layout every
// title page shares (ui/title/). Its content is a list of sections
// (ui/jellycrowd/title/sections.tsx), each given the title and what this member may do with
// it; the request dialog opens over it. Its data comes through lib/titleData.ts.

import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { t } from '@/i18n';
import type { CatalogAccess } from '@/lib/jellycrowd/access';
import { JellyCrowdError } from '@/lib/jellycrowd/client';
import { catalogErrorMessage } from '@/lib/jellycrowd/errors';
import { isCatalogMediaType } from '@/lib/jellycrowd/routes';
import { cardState, titleKey } from '@/lib/jellycrowd/status';
import type { CatalogItem, CatalogMediaType } from '@/lib/jellycrowd/types';
import { useCatalogAccess, useJellyCrowdSettings } from '@/lib/jellycrowd/useAccess';
import { useMyRequests } from '@/lib/jellycrowd/useMine';
import { useSession } from '@/lib/session';
import { useCatalogDetails, useCatalogSeasons, useReviews, useTitleQuota } from '@/lib/titleData';
import { AccessGate } from '@/ui/jellycrowd/Notice';
import { RequestDialog } from '@/ui/jellycrowd/RequestDialog';
import type { TitleContext } from '@/ui/jellycrowd/title/context';
import { TITLE_SECTIONS } from '@/ui/jellycrowd/title/sections';
import { ErrorBox } from '@/ui/kit';
import { useGutter } from '@/ui/layout';
import { TitleBack, TitleShell, TitleSkeleton } from '@/ui/title/Shell';
import { space } from '@/ui/theme';

type Visible = Extract<CatalogAccess, { kind: 'visible' }>;

function TitlePage({ access, mediaType, tmdbId, forChild }: { access: Visible; mediaType: CatalogMediaType; tmdbId: number; forChild?: string }) {
  const gutter = useGutter();
  const details = useCatalogDetails(mediaType, tmdbId);
  const seasons = useCatalogSeasons(mediaType, tmdbId);
  const quota = useTitleQuota();
  const mine = useMyRequests(true);
  const { session } = useSession();
  // "Demander pour …" of "Mes enfants" opens the dialog at once, that child chosen (?for=).
  const [requesting, setRequesting] = useState(!!forChild);
  const [requestFor, setRequestFor] = useState<string | undefined>(forChild);
  const [requestSeason, setRequestSeason] = useState<number | undefined>(undefined);
  const isAdmin = access.isAdmin && session?.user.isAdmin === true;
  // The reviews, once for the header's average and the section: when the admin turned them on, never for a child.
  const settings = useJellyCrowdSettings();
  const reviewsOn = settings?.commentsEnabled === true && !access.isChild;
  const reviews = useReviews(mediaType, tmdbId, reviewsOn);

  const refresh = useCallback(() => {
    mine.reload();
    quota.reload();
  }, [mine.reload, quota.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = details.data;
  const ctx = useMemo<TitleContext | null>(() => {
    if (!item) return null;
    return {
      item,
      mediaType,
      scope: access.scope,
      isChild: access.isChild,
      isAdmin,
      reviews: reviewsOn ? reviews : null,
      mine: mine.requests,
      mineForTitle: mine.index.get(titleKey(mediaType, tmdbId)) ?? [],
      seasons: seasons.data ?? null,
      // catalogSeasons answers null when they do not load (a series).
      seasonsFailed: mediaType === 'tv' && seasons.data === null,
      retrySeasons: seasons.reload,
      quota: quota.data ?? null,
      stateOf: (other: CatalogItem) => cardState(other, mine.index, access.scope),
      openRequest: (child?: string, season?: number) => {
        setRequestFor(child);
        setRequestSeason(season);
        setRequesting(true);
      },
      refresh,
    };
  }, [item, mediaType, tmdbId, access, isAdmin, reviewsOn, reviews, mine.requests, mine.index, seasons.data, seasons.reload, quota.data, refresh]);

  if (!ctx) {
    if (!details.error) return <TitleShell><TitleSkeleton /></TitleShell>;
    const gone = details.error instanceof JellyCrowdError && details.error.status === 404;
    return (
      <View style={{ padding: gutter, gap: space.md }}>
        <TitleBack />
        <ErrorBox message={gone ? t('catalog.errors.titleNotFound') : catalogErrorMessage(details.error)} onRetry={gone ? undefined : details.reload} />
      </View>
    );
  }
  return (
    <TitleShell overlay={requesting ? (
      <RequestDialog item={ctx.item} scope={access.scope} mine={mine.requests} onClose={() => setRequesting(false)} onRequested={refresh}
        isAdmin={isAdmin} initialFor={requestFor} focusSeason={requestSeason} />
    ) : null}>
      {TITLE_SECTIONS.map(({ id, Component }) => <Component key={id} ctx={ctx} />)}
    </TitleShell>
  );
}

export default function CatalogTitleScreen() {
  const { mediaType, tmdbId, for: forChild } = useLocalSearchParams<{ mediaType: string; tmdbId: string; for?: string }>();
  const { access, retry } = useCatalogAccess();
  const gutter = useGutter();
  const id = Number(tmdbId);
  if (access.kind !== 'visible') return <View style={{ padding: gutter }}><AccessGate access={access} retry={retry} /></View>;
  if (!isCatalogMediaType(mediaType) || !Number.isInteger(id) || id <= 0) {
    return <View style={{ padding: gutter }}><ErrorBox message={t('catalog.errors.titleNotFound')} /></View>;
  }
  return <TitlePage key={`${mediaType}:${id}`} access={access} mediaType={mediaType} tmdbId={id} forChild={typeof forChild === 'string' && forChild ? forChild : undefined} />;
}
