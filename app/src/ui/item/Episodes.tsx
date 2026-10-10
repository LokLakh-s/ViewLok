// A series' episodes, under its hero: the season to show (tabs on a computer, a compact
// choice opening a sheet on a phone), the season's "…" (JellyCrowd's "Ajouter la saison à
// mes médias"), then one compact row per episode, as a music app lists a podcast's: a 16:9
// still that plays it (where it was left; the play mark shows under the mouse), how far it
// was watched, "É3 · 55 min", seen or not, its title (its own page) and two lines of
// summary.

import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Pressable } from '@/ui/Pressable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { t } from '@/i18n';
import { formatRuntime, progressPercent, resumeTicks } from '@/lib/format';
import { errorMessage } from '@/lib/jellyfin/client';
import type { BaseItem } from '@/lib/jellyfin/types';
import { landscapeImage } from '@/lib/jellyfin/urls';
import { itemHref, playerHref } from '@/lib/routes';
import { defaultSeason } from '@/lib/series';
import { episodeNumber } from '@/lib/title';
import { useSeasonEpisodes } from '@/lib/titleData';
import { Appear } from '../Appear';
import { ProgressBar } from '../Cards';
import { ItemImage } from '../ItemImage';
import { LinkBox } from '../LinkBox';
import { Body, ErrorBox, type PressState } from '../kit';
import { useWide } from '../layout';
import { Menu, MenuItem, MoreButton, useMenu } from '../Menu';
import { useOfflineCopy } from '@/lib/offline/store';
import { offlineStateText } from '../offline/OfflineAction';
import { Bone, Pulse } from '../Skeleton';
import { colors, font, pill, radius, space } from '../theme';

/** A computer: the seasons side by side, the chosen one raised (tabs). */
function SeasonTabs({ seasons, selected, onSelect }: { seasons: BaseItem[]; selected: string | null; onSelect(id: string): void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} role="tablist" aria-label={t('browse.item.seasons')}
      style={{ flexGrow: 0, flexShrink: 1, backgroundColor: colors.surface, borderRadius: pill(999), borderWidth: 1, borderColor: colors.border }}
      contentContainerStyle={{ padding: 3, gap: 2 }}>
      {seasons.map((season) => {
        const on = season.Id === selected;
        return (
          <Pressable key={season.Id} role="tab" aria-selected={on} onPress={() => onSelect(season.Id)}
            style={({ hovered }: PressState) => ({
              minHeight: 36, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: pill(999),
              backgroundColor: on ? colors.surfaceHigh : hovered ? `${colors.surfaceHigh}99` : 'transparent',
              boxShadow: on ? '0 1px 3px rgba(0,0,0,0.4)' : undefined,
            } as object)}>
            <Text style={{ color: on ? colors.text : colors.textDim, fontSize: font.small + 1, fontWeight: on ? '700' : '600' }}>{season.Name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A phone: the chosen season, as a button opening the list (a sheet). */
function SeasonSelect({ series, seasons, selected, onSelect }: { series: string; seasons: BaseItem[]; selected: BaseItem | null; onSelect(id: string): void }) {
  const menu = useMenu();
  const name = selected?.Name ?? '';
  return (
    <>
      <Pressable ref={menu.trigger} accessibilityRole="button" accessibilityLabel={t('title.season.choose', { name })} aria-haspopup="menu" aria-expanded={menu.open}
        onPress={menu.show}
        style={({ pressed }: PressState) => ({
          flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40, paddingHorizontal: space.lg, borderRadius: pill(999),
          borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfaceHigh : colors.surface,
        })}>
        <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{name}</Text>
        <Ionicons name="chevron-down" size={16} color={colors.textDim} />
      </Pressable>
      <Menu open={menu.open} anchor={menu.anchor} label={t('title.season.menu', { title: series })} title={series} onClose={menu.hide}>
        {seasons.map((s) => (
          <MenuItem key={s.Id} icon="albums-outline" label={s.Name ?? ''} selected={s.Id === selected?.Id} onPress={() => { menu.hide(); onSelect(s.Id); }} />
        ))}
      </Menu>
    </>
  );
}

function EpisodeRow({ episode }: { episode: BaseItem }) {
  const router = useRouter();
  const wide = useWide();
  const thumb = wide ? 200 : 128;
  const height = Math.round((thumb * 9) / 16);
  const percent = progressPercent(episode);
  const played = episode.UserData?.Played === true;
  const name = episode.Name ?? '';
  // What screen readers hear: "3. En perspective".
  const spoken = episode.IndexNumber != null ? `${episode.IndexNumber}. ${name}` : name;
  const meta = [episodeNumber(episode), formatRuntime(episode.RunTimeTicks)].filter(Boolean).join(' · ');
  const play = () => router.push(playerHref(episode.Id, resumeTicks(episode)));
  // Kept on the phone (the Android app, lib/offline/): said beside « Vu ».
  const copy = useOfflineCopy(episode.Id);
  return (
    <Pressable accessible={false} tabIndex={-1}
      style={({ hovered }: PressState) => ({
        flexDirection: 'row', gap: wide ? space.lg : space.md, padding: wide ? space.sm : space.xs, borderRadius: radius.md,
        backgroundColor: hovered ? colors.surface : 'transparent', cursor: 'default', transitionDuration: '120ms',
      } as object)}>
      {({ hovered: rowHovered }: PressState) => (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel={t('browse.item.playEpisode', { name: spoken })} onPress={play}
            style={({ pressed }: PressState) => ({ borderRadius: radius.sm, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
            {({ hovered }: PressState) => {
              const lit = hovered || rowHovered;
              return (
                <View style={{ width: thumb, height, borderRadius: radius.sm, overflow: 'hidden' }}>
                  <View style={{ opacity: played && !lit ? 0.62 : 1 }}>
                    <ItemImage image={landscapeImage(episode)} width={thumb} height={height} title={name} rounded={radius.sm} />
                  </View>
                  <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: lit ? 'rgba(0,0,0,0.32)' : 'transparent' }}>
                    {lit || !wide ? (
                      <View style={{ width: wide ? 44 : 30, height: wide ? 44 : 30, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: hovered ? colors.accent : colors.scrim }}>
                        <Ionicons name="play" size={wide ? 22 : 15} color={hovered ? colors.accentText : '#fff'} style={{ marginLeft: 2 }} />
                      </View>
                    ) : null}
                  </View>
                  {percent !== null && <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}><ProgressBar percent={percent} height={3} /></View>}
                </View>
              );
            }}
          </Pressable>
          <View style={{ flex: 1, gap: 3, paddingTop: wide ? space.xs : 0, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: 2 }}>
              {meta ? <Text style={{ color: colors.textDim, fontSize: wide ? font.small : 12, fontWeight: '600' }}>{meta}</Text> : null}
              {played ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Ionicons name="checkmark-circle" size={14} color={colors.accent} />
                  <Text style={{ color: colors.accent, fontSize: wide ? font.small : 12, fontWeight: '600' }}>{t('browse.card.watched')}</Text>
                </View>
              ) : null}
              {percent !== null ? (
                <Text style={{ color: colors.textDim, fontSize: wide ? font.small : 12 }}>{t('browse.card.progress', { percent: Math.round(percent) })}</Text>
              ) : null}
              {copy ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Ionicons name={copy.state === 'done' ? 'phone-portrait' : 'cloud-download-outline'} size={13} color={copy.state === 'failed' ? colors.danger : colors.accent} />
                  <Text style={{ color: copy.state === 'failed' ? colors.danger : colors.accent, fontSize: wide ? font.small : 12, fontWeight: '600' }}>{offlineStateText(copy)}</Text>
                </View>
              ) : null}
            </View>
            <LinkBox href={itemHref(episode.Id)} label={t('browse.item.episodeDetails', { name: spoken })} style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
              {({ hovered }) => (
                <Text numberOfLines={wide ? 1 : 2} style={{ color: colors.text, fontSize: wide ? 16 : font.small + 1, fontWeight: '700', textDecorationLine: hovered ? 'underline' : 'none' }}>
                  {name}
                </Text>
              )}
            </LinkBox>
            {episode.Overview ? (
              <Text numberOfLines={2} style={{ color: colors.textDim, fontSize: wide ? font.small + 1 : 12, lineHeight: wide ? 20 : 17 }}>{episode.Overview}</Text>
            ) : null}
          </View>
        </>
      )}
    </Pressable>
  );
}

/** The episodes' shapes while a season loads. */
function EpisodeSkeleton() {
  const wide = useWide();
  const thumb = wide ? 200 : 128;
  return (
    <Pulse label={t('common.loading')}>
      <View style={{ gap: space.md }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flexDirection: 'row', gap: wide ? space.lg : space.md, padding: wide ? space.sm : space.xs }}>
            <Bone width={thumb} height={Math.round((thumb * 9) / 16)} rounded={radius.sm} />
            <View style={{ flex: 1, gap: 8, paddingTop: 4 }}>
              <Bone width={90} height={12} />
              <Bone width="55%" height={16} />
              <Bone width="85%" height={12} />
            </View>
          </View>
        ))}
      </View>
    </Pulse>
  );
}

export function SeriesEpisodes({ series, seasons, initial = null, nextUp, refresh = 0, seasonMenu }: {
  series: BaseItem;
  /** The series' seasons (GET /Shows/{id}/Seasons), in order. */
  seasons: BaseItem[];
  /** The season to open on, when the page was asked for it. */
  initial?: string | null;
  nextUp: BaseItem | null;
  /** Bumped to load the episodes again (back from the player, marked seen). */
  refresh?: number;
  /** The entries of the chosen season's "…" (null: no menu). `close` before acting. */
  seasonMenu?(season: BaseItem, close: () => void): ReactNode | null;
}) {
  const wide = useWide();
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!selected || !seasons.some((s) => s.Id === selected)) setSelected(defaultSeason(seasons, nextUp, initial));
  }, [seasons, nextUp]); // eslint-disable-line react-hooks/exhaustive-deps
  const episodes = useSeasonEpisodes(series.Id, selected, refresh);
  const season = seasons.find((s) => s.Id === selected) ?? null;
  const menu = useMenu();
  const entries = season && seasonMenu ? seasonMenu(season, menu.hide) : null;
  // Another season's list is not shown while this one loads; this season's stays while it refreshes.
  const current = episodes.data && (!episodes.loading || episodes.data[0]?.SeasonId === selected);
  const name = series.Name ?? '';

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
        {wide || seasons.length < 2
          ? (seasons.length > 1 ? <SeasonTabs seasons={seasons} selected={selected} onSelect={setSelected} /> : null)
          : <SeasonSelect series={name} seasons={seasons} selected={season} onSelect={setSelected} />}
        {seasons.length === 1 && season ? <Text style={{ color: colors.text, fontSize: font.body, fontWeight: '700' }}>{season.Name}</Text> : null}
        {current && episodes.data?.length ? (
          <Text style={{ color: colors.textDim, fontSize: font.small }}>{t('browse.item.episodes', { count: episodes.data.length })}</Text>
        ) : null}
        {entries && season ? (
          <>
            <MoreButton ref={menu.trigger} label={t('title.season.options', { name: season.Name ?? '' })} expanded={menu.open} onPress={menu.show} />
            <Menu open={menu.open} anchor={menu.anchor} label={season.Name ?? ''} title={`${name} · ${season.Name ?? ''}`} onClose={menu.hide}>{entries}</Menu>
          </>
        ) : null}
      </View>
      {current && episodes.data ? (
        episodes.data.length ? (
          <Appear key={selected ?? ''}>
            <View role="list" style={{ gap: wide ? space.sm : space.md, marginHorizontal: wide ? -space.sm : -space.xs }}>
              {episodes.data.map((e) => <View key={e.Id} role="listitem"><EpisodeRow episode={e} /></View>)}
            </View>
          </Appear>
        ) : <Body dim>{t('browse.item.noEpisodes')}</Body>
      ) : episodes.error ? <ErrorBox message={errorMessage(episodes.error)} onRetry={episodes.reload} /> : <EpisodeSkeleton />}
    </View>
  );
}
