// « Relier à un film » (asked 01/11/2026): « Disponible » chosen for a request, the library's title that answers it is
// picked here - a film for a film, a series for a show, searched by name (the request's title to start with). ViewLok's
// server writes the request's TMDB id on it (POST Requests/{id}/Link, gateway/src/requests/link.ts): every request of
// that title becomes available as if it had arrived, its members told. A title already known under another TMDB id
// says so, before it is chosen.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { jellyfin } from '@/lib/jellyfin';
import type { BaseItem } from '@/lib/jellyfin/types';
import { posterImage } from '@/lib/jellyfin/urls';
import { ItemImage } from '../../ItemImage';
import type { PressState } from '../../kit';
import { colors, font, radius, space } from '../../theme';
import { TextField } from '../controls';

export interface LinkChoice {
  id: string;
  name: string;
}

type Match = BaseItem & { ProviderIds?: Record<string, string> };

/** Jellyfin's titles of that kind whose name holds the words (8 at most). */
async function search(term: string, kind: 'Movie' | 'Series', signal: AbortSignal): Promise<Match[]> {
  const res = await jellyfin.request<{ Items: Match[] }>('GET', '/Items', {
    query: { searchTerm: term, includeItemTypes: [kind], recursive: true, limit: 8, fields: ['ProviderIds'], enableUserData: false, enableTotalRecordCount: false },
    signal,
  });
  return res.Items ?? [];
}

export function RequestLink({ title, tmdbId, mediaType, picked, onPick }: {
  title: string;
  tmdbId: number;
  mediaType: string;
  picked: LinkChoice | null;
  onPick(choice: LinkChoice | null): void;
}) {
  const kind = mediaType === 'tv' ? 'Series' : 'Movie';
  const [term, setTerm] = useState(title);
  const [found, setFound] = useState<{ term: string; items: Match[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const words = term.trim();
    if (!words) {
      setFound({ term: '', items: [] });
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setFailed(false);
      search(words, kind, abort.signal).then((items) => setFound({ term: words, items }), () => { if (!abort.signal.aborted) setFailed(true); });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [term, kind]);
  const loading = !failed && found?.term !== term.trim();
  return (
    <View style={{ gap: space.sm }}>
      <TextField label={t(kind === 'Series' ? 'admin.requests.link.searchSeries' : 'admin.requests.link.searchMovie')} hint={t('admin.requests.link.hint')}
        value={term} onChangeText={setTerm} />
      <View role="radiogroup" aria-label={t('admin.requests.link.results')} style={{ gap: 2 }}>
        {loading ? <ActivityIndicator size="small" color={colors.textDim} style={{ alignSelf: 'flex-start', margin: space.sm }} /> : null}
        {failed ? <Text style={{ color: colors.danger, fontSize: font.small }}>{t('admin.requests.link.failed')}</Text> : null}
        {!loading && !failed && found && found.items.length === 0 && term.trim() ? (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('admin.requests.link.none')}</Text>
        ) : null}
        {!loading && found ? found.items.map((item) => {
          const on = picked?.id === item.Id;
          const other = item.ProviderIds?.Tmdb && item.ProviderIds.Tmdb !== String(tmdbId) ? item.ProviderIds.Tmdb : null;
          const same = item.ProviderIds?.Tmdb === String(tmdbId);
          return (
            <Pressable key={item.Id} role="radio" aria-checked={on} aria-label={`${item.Name}${item.ProductionYear ? ` (${item.ProductionYear})` : ''}`}
              onPress={() => onPick(on ? null : { id: item.Id, name: item.Name ?? '' })}
              style={({ hovered }: PressState) => ({
                flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.xs, paddingRight: space.sm, borderRadius: radius.sm, borderWidth: 1,
                borderColor: on ? colors.accent : 'transparent', backgroundColor: on ? `${colors.accent}14` : hovered ? colors.surface : 'transparent',
              })}>
              <ItemImage image={posterImage(item)} width={30} height={45} title={item.Name ?? ''} rounded={4} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: font.small + 1, fontWeight: '600' }}>{item.Name}</Text>
                <Text numberOfLines={1} style={{ color: other ? colors.gold : colors.textDim, fontSize: 12 }}>
                  {[item.ProductionYear ? String(item.ProductionYear) : null,
                    same ? t('admin.requests.link.already') : other ? t('admin.requests.link.other', { id: other }) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={18} color={on ? colors.accent : colors.textDim} />
            </Pressable>
          );
        }) : null}
      </View>
    </View>
  );
}
