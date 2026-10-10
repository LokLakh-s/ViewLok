// The streaming platforms in Découvrir, as JellyCrowd's catalogue offers them (Web/catalog.js,
// buildRowQueue and appendRowBlock): a row of the region's platforms (logo and name; one
// picked filters the catalogue by it), then a row of titles for each of the first four,
// with "Voir plus" to the full, filtered grid. A row the server cannot fill is left out.
// JellyCrowd's stand-in list (providers.ts, FALLBACK_PLATFORMS) has no logos: those chips
// and rows show the name alone, as catalog.js draws them.

import { Text } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { t } from '@/i18n';
import { catalogLocale, jellycrowd, jellycrowdApi } from '@/lib/jellycrowd';
import { platformRows } from '@/lib/jellycrowd/providers';
import type { CardState } from '@/lib/jellycrowd/status';
import type { CatalogItem, CatalogMediaType, WatchProvider } from '@/lib/jellycrowd/types';
import { useAsync } from '@/lib/useAsync';
import type { PressState } from '../kit';
import { useCardSizes } from '../layout';
import { Row } from '../Row';
import { colors, font, radius, space } from '../theme';
import { CatalogCard } from './CatalogCard';
import { ProviderLogo } from './ProviderLogo';

function PlatformChip({ provider, onPick }: { provider: WatchProvider; onPick(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('explore.platforms.pick', { name: provider.Name })} onPress={onPick}
      style={({ hovered, pressed }: PressState) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingLeft: provider.LogoPath ? 6 : space.lg, paddingRight: space.lg,
        minHeight: 50,
        borderRadius: radius.md, borderWidth: 1, borderColor: hovered ? colors.accent : colors.border,
        backgroundColor: hovered || pressed ? colors.surfaceHigh : colors.surface, transitionDuration: '150ms',
      }) as object}>
      {provider.LogoPath ? <ProviderLogo path={provider.LogoPath} name={provider.Name} size={36} /> : null}
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.body, fontWeight: '600' }}>{provider.Name}</Text>
    </Pressable>
  );
}

function PlatformRow({ type, provider, stateOf, onPick }: {
  type: CatalogMediaType;
  provider: WatchProvider;
  stateOf(item: CatalogItem): CardState;
  onPick(): void;
}) {
  const { poster } = useCardSizes();
  const rows = useAsync((signal) => jellycrowdApi.providerRow(jellycrowd, type, provider.Id, catalogLocale(), signal).catch(() => []), [type, provider.Id]);
  const items = rows.data ?? [];
  if (!items.length) return null;
  return (
    <Row title={provider.Name} leading={provider.LogoPath ? <ProviderLogo path={provider.LogoPath} name={provider.Name} size={28} /> : undefined}
      action={{ title: t('explore.platforms.seeMore'), label: t('explore.platforms.seeMoreLabel', { name: provider.Name }), onPress: onPick }}>
      {items.slice(0, 20).map((item) => <CatalogCard key={`${item.MediaType}:${item.TmdbId}`} item={item} width={poster} state={stateOf(item)} />)}
    </Row>
  );
}

export function Platforms({ type, providers, stateOf, onPick }: {
  type: CatalogMediaType;
  /** The region's platforms (providers.ts, platformList). */
  providers: readonly WatchProvider[];
  stateOf(item: CatalogItem): CardState;
  /** Filters the catalogue by a platform. */
  onPick(providerId: number): void;
}) {
  if (!providers.length) return null;
  return (
    <>
      <Row title={t('explore.platforms.title')}>
        {providers.map((p) => <PlatformChip key={p.Id} provider={p} onPick={() => onPick(p.Id)} />)}
      </Row>
      {platformRows(providers).map((p) => (
        <PlatformRow key={`${type}:${p.Id}`} type={type} provider={p} stateOf={stateOf} onPick={() => onPick(p.Id)} />
      ))}
    </>
  );
}
