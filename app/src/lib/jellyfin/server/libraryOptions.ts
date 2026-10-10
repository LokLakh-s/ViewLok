// A library's options as jellyfin-web's editor shows them (components/libraryoptionseditor): the plain settings are a
// form (lib/jellyfin/server/form.ts, LIBRARY_GROUPS), and the plugins in lists - ticked or not, in an order - read
// from the options and the server's offer, then written back into the options' arrays (getLibraryOptions there).

import type { Key } from '@/i18n';
import type { FieldGroup } from './form';
import { optionSections, orderedPlugins, type AvailableOptions, type CollectionType, type ImageOption } from './libraries';
import type { Config } from './types';

/** A new library's options, as jellyfin-web's empty editor holds them (its template's ticked boxes). */
export function newLibraryOptions(available: AvailableOptions | null): Config {
  return {
    Enabled: true, EnablePhotos: true, EnableRealtimeMonitor: true, EnableLUFSScan: true, RequirePerfectSubtitleMatch: true, SaveSubtitlesWithMedia: true,
    EnableArchiveMediaFiles: false, EnableInternetProviders: true, SaveLocalMetadata: false, EnableAutomaticSeriesGrouping: false,
    EnableChapterImageExtraction: false, ExtractChapterImagesDuringLibraryScan: false, EnableTrickplayImageExtraction: false,
    ExtractTrickplayImagesDuringLibraryScan: false, SaveTrickplayWithMedia: false, EnableEmbeddedTitles: false, EnableEmbeddedExtrasTitles: false,
    EnableEmbeddedEpisodeInfos: false, AllowEmbeddedSubtitles: 'AllowAll', SkipSubtitlesIfEmbeddedSubtitlesPresent: false,
    SkipSubtitlesIfAudioTrackMatches: false, SaveLyricsWithMedia: false, AutomaticallyAddToCollection: false, PreferNonstandardArtistsTag: false,
    UseCustomTagDelimiters: false, CustomTagDelimiters: [], DelimiterWhitelist: [], PreferredMetadataLanguage: '', MetadataCountryCode: '',
    SeasonZeroDisplayName: 'Specials', AutomaticRefreshIntervalDays: 0, SubtitleDownloadLanguages: [],
    MetadataSavers: (available?.MetadataSavers ?? []).filter((p) => p.DefaultEnabled).map((p) => p.Name),
    LocalMetadataReaderOrder: (available?.MetadataReaders ?? []).map((p) => p.Name),
    TypeOptions: [],
  };
}

/** The plain settings, in the editor's order; `when` hides what this kind of library has no use for. */
export function libraryGroups(type: CollectionType | ''): FieldGroup[] {
  const on = optionSections(type);
  const g: FieldGroup[] = [
    {
      id: 'library',
      heading: 'server.libraries.options.library',
      fields: [
        { key: 'Enabled', kind: 'check', label: 'server.libraries.options.enabled', hint: 'server.libraries.options.enabledHint' },
        { key: 'PreferredMetadataLanguage', kind: 'select', options: 'languages', label: 'server.libraries.options.language' },
        { key: 'MetadataCountryCode', kind: 'select', options: 'countries', label: 'server.libraries.options.country' },
        ...(on.photos ? [{ key: 'EnablePhotos', kind: 'check' as const, label: 'server.libraries.options.photos' as Key, hint: 'server.libraries.options.photosHint' as Key }] : []),
        ...(on.series ? [{ key: 'SeasonZeroDisplayName', kind: 'text' as const, label: 'server.libraries.options.seasonZero' as Key }] : []),
        ...(on.embeddedTitles ? [
          { key: 'EnableEmbeddedTitles', kind: 'check' as const, label: 'server.libraries.options.embeddedTitles' as Key, hint: 'server.libraries.options.embeddedTitlesHint' as Key },
          { key: 'EnableEmbeddedExtrasTitles', kind: 'check' as const, label: 'server.libraries.options.embeddedExtras' as Key, hint: 'server.libraries.options.embeddedExtrasHint' as Key,
            when: (d: Record<string, unknown>) => d.EnableEmbeddedTitles === true },
        ] : []),
        ...(on.episodeInfos ? [{ key: 'EnableEmbeddedEpisodeInfos', kind: 'check' as const, label: 'server.libraries.options.embeddedEpisodes' as Key, hint: 'server.libraries.options.embeddedEpisodesHint' as Key }] : []),
        ...(on.embeddedSubtitles ? [{
          key: 'AllowEmbeddedSubtitles', kind: 'select' as const, label: 'server.libraries.options.embeddedSubtitles' as Key, hint: 'server.libraries.options.embeddedSubtitlesHint' as Key,
          choices: (['AllowAll', 'AllowText', 'AllowImage', 'AllowNone'] as const).map((v) => ({ value: v, label: `server.libraries.options.allow.${v}` as Key })),
        }] : []),
        { key: 'EnableRealtimeMonitor', kind: 'check', label: 'server.libraries.options.realtime', hint: 'server.libraries.options.realtimeHint' },
        ...(on.music ? [{ key: 'EnableLUFSScan', kind: 'check' as const, label: 'server.libraries.options.lufs' as Key, hint: 'server.libraries.options.lufsHint' as Key }] : []),
        ...(on.collections ? [{ key: 'AutomaticallyAddToCollection', kind: 'check' as const, label: 'server.libraries.options.addToCollection' as Key, hint: 'server.libraries.options.addToCollectionHint' as Key }] : []),
        {
          key: 'AutomaticRefreshIntervalDays', kind: 'select', numeric: true, label: 'server.libraries.options.refreshEvery', hint: 'server.libraries.options.refreshEveryHint',
          choices: [{ value: '0', label: 'server.libraries.options.never' }, ...[30, 60, 90].map((n) => ({ value: String(n), label: `server.libraries.options.days${n}` as Key }))],
        },
        { key: 'SaveLocalMetadata', kind: 'check', label: 'server.libraries.options.saveLocal', hint: 'server.libraries.options.saveLocalHint' },
        ...(on.series ? [{ key: 'EnableAutomaticSeriesGrouping', kind: 'check' as const, label: 'server.libraries.options.groupSeries' as Key, hint: 'server.libraries.options.groupSeriesHint' as Key }] : []),
      ],
    },
  ];
  if (on.chapters) {
    g.push(
      {
        id: 'trickplay',
        heading: 'server.libraries.options.trickplay',
        fields: [
          { key: 'EnableTrickplayImageExtraction', kind: 'check', label: 'server.libraries.options.trickplayExtract', hint: 'server.libraries.options.trickplayExtractHint' },
          { key: 'ExtractTrickplayImagesDuringLibraryScan', kind: 'check', label: 'server.libraries.options.trickplayScan', hint: 'server.libraries.options.trickplayScanHint' },
          { key: 'SaveTrickplayWithMedia', kind: 'check', label: 'server.libraries.options.trickplaySave', hint: 'server.libraries.options.trickplaySaveHint' },
        ],
      },
      {
        id: 'chapters',
        heading: 'server.libraries.options.chapters',
        fields: [
          { key: 'EnableChapterImageExtraction', kind: 'check', label: 'server.libraries.options.chaptersExtract', hint: 'server.libraries.options.chaptersExtractHint' },
          { key: 'ExtractChapterImagesDuringLibraryScan', kind: 'check', label: 'server.libraries.options.chaptersScan', hint: 'server.libraries.options.chaptersScanHint' },
        ],
      },
    );
  }
  g.push({
    id: 'subtitles',
    heading: 'server.libraries.options.subtitleDownloads',
    fields: [
      { key: 'SubtitleDownloadLanguages', kind: 'flags', options: 'subtitleLanguages', label: 'server.libraries.options.downloadLanguages' },
      { key: 'RequirePerfectSubtitleMatch', kind: 'check', label: 'server.libraries.options.perfectMatch', hint: 'server.libraries.options.perfectMatchHint' },
      { key: 'SkipSubtitlesIfAudioTrackMatches', kind: 'check', label: 'server.libraries.options.skipIfAudio', hint: 'server.libraries.options.skipIfAudioHint' },
      { key: 'SkipSubtitlesIfEmbeddedSubtitlesPresent', kind: 'check', label: 'server.libraries.options.skipIfEmbedded', hint: 'server.libraries.options.skipIfEmbeddedHint' },
      { key: 'SaveSubtitlesWithMedia', kind: 'check', label: 'server.libraries.options.saveSubtitles', hint: 'server.libraries.options.saveSubtitlesHint' },
    ],
  });
  if (on.music) {
    g.push(
      { id: 'lyrics', heading: 'server.libraries.options.lyrics', fields: [{ key: 'SaveLyricsWithMedia', kind: 'check', label: 'server.libraries.options.saveLyrics', hint: 'server.libraries.options.saveLyricsHint' }] },
      {
        id: 'tags',
        heading: 'server.libraries.options.audioTags',
        fields: [
          { key: 'PreferNonstandardArtistsTag', kind: 'check', label: 'server.libraries.options.artistsTag', hint: 'server.libraries.options.artistsTagHint' },
          { key: 'UseCustomTagDelimiters', kind: 'check', label: 'server.libraries.options.customDelimiters', hint: 'server.libraries.options.customDelimitersHint' },
          { key: 'CustomTagDelimiters', kind: 'text', label: 'server.libraries.options.delimiters', hint: 'server.libraries.options.delimitersHint', when: (d) => d.UseCustomTagDelimiters === true },
          { key: 'DelimiterWhitelist', kind: 'list', separator: 'line', label: 'server.libraries.options.whitelist', hint: 'server.libraries.options.whitelistHint', when: (d) => d.UseCustomTagDelimiters === true },
        ],
      },
    );
  }
  return g;
}

/** CustomTagDelimiters is a list of single characters, typed as one text (jellyfin-web: value.split('')). */
export const delimitersIn = (options: Config) => ({ ...options, CustomTagDelimiters: ((options.CustomTagDelimiters as string[] | undefined) ?? []).join('') });
export const delimitersOut = (options: Config) => ({ ...options, CustomTagDelimiters: String(options.CustomTagDelimiters ?? '').split('') });

/** One list of plugins: each ticked or not, in an order (or the order alone: the metadata readers). */
export interface PluginList {
  id: string;
  label: Key;
  params?: Record<string, string>;
  hint: Key;
  items: { name: string; enabled: boolean }[];
  orderOnly?: boolean;
  /** Ticked or not, without an order (the metadata savers: a set). */
  unordered?: boolean;
  /** For an image fetchers' list: the item type, whose image options go with it. */
  imageType?: string;
}

type TypeOptions = { Type: string; MetadataFetchers?: string[]; MetadataFetcherOrder?: string[]; ImageFetchers?: string[]; ImageFetcherOrder?: string[];
  ImageOptions?: ImageOption[]; SimilarItemProviders?: string[]; SimilarItemProviderOrder?: string[] };

const typeOptions = (options: Config, type: string): TypeOptions =>
  ((options.TypeOptions as TypeOptions[] | undefined) ?? []).find((t) => t.Type === type) ?? { Type: type };

/** The lists of plugins as the editor shows them (render* in libraryoptionseditor.js), an empty one left out. */
export function pluginLists(options: Config, available: AvailableOptions): PluginList[] {
  const lists: PluginList[] = [];
  const add = (l: PluginList) => { if (l.items.length) lists.push(l); };
  const order = (key: string) => options[key] as string[] | undefined;
  const disabled = (key: string) => new Set((options[key] as string[] | undefined) ?? []);
  // Several readers only make an order to choose (renderMetadataReaders hides one alone).
  if (available.MetadataReaders.length > 1) {
    add({ id: 'readers', label: 'server.libraries.options.readers', hint: 'server.libraries.options.readersHint', orderOnly: true,
      items: orderedPlugins(available.MetadataReaders, order('LocalMetadataReaderOrder')).map((p) => ({ name: p.Name, enabled: true })) });
  }
  const savers = new Set((options.MetadataSavers as string[] | undefined) ?? available.MetadataSavers.filter((p) => p.DefaultEnabled).map((p) => p.Name));
  add({ id: 'savers', label: 'server.libraries.options.savers', hint: 'server.libraries.options.saversHint', unordered: true,
    items: available.MetadataSavers.map((p) => ({ name: p.Name, enabled: savers.has(p.Name) })) });
  for (const t of available.TypeOptions) {
    const mine = typeOptions(options, t.Type);
    const ticked = (chosen: string[] | undefined, p: { Name: string; DefaultEnabled: boolean }) => (chosen ? chosen.includes(p.Name) : p.DefaultEnabled);
    add({ id: `metadata:${t.Type}`, label: 'server.libraries.options.metadataFetchers', params: { type: t.Type }, hint: 'server.libraries.options.metadataFetchersHint',
      items: orderedPlugins(t.MetadataFetchers, mine.MetadataFetcherOrder).map((p) => ({ name: p.Name, enabled: ticked(mine.MetadataFetchers, p) })) });
    add({ id: `images:${t.Type}`, label: 'server.libraries.options.imageFetchers', params: { type: t.Type }, hint: 'server.libraries.options.imageFetchersHint',
      imageType: t.Type, items: orderedPlugins(t.ImageFetchers, mine.ImageFetcherOrder).map((p) => ({ name: p.Name, enabled: ticked(mine.ImageFetchers, p) })) });
    add({ id: `similar:${t.Type}`, label: 'server.libraries.options.similar', params: { type: t.Type }, hint: 'server.libraries.options.similarHint',
      items: orderedPlugins(t.SimilarItemProviders, mine.SimilarItemProviderOrder).map((p) => ({ name: p.Name, enabled: ticked(mine.SimilarItemProviders, p) })) });
  }
  const off = (fetchers: { Name: string }[], disabledKey: string, orderKey: string) =>
    orderedPlugins(fetchers, order(orderKey)).map((p) => ({ name: p.Name, enabled: !disabled(disabledKey).has(p.Name) }));
  add({ id: 'subtitles', label: 'server.libraries.options.subtitleFetchers', hint: 'server.libraries.options.subtitleFetchersHint',
    items: off(available.SubtitleFetchers, 'DisabledSubtitleFetchers', 'SubtitleFetcherOrder') });
  add({ id: 'lyrics', label: 'server.libraries.options.lyricFetchers', hint: 'server.libraries.options.lyricFetchersHint',
    items: off(available.LyricFetchers, 'DisabledLyricFetchers', 'LyricFetcherOrder') });
  add({ id: 'segments', label: 'server.libraries.options.segmentProviders', hint: 'server.libraries.options.segmentProvidersHint',
    items: off(available.MediaSegmentProviders, 'DisabledMediaSegmentProviders', 'MediaSegmentProviderOrder') });
  return lists;
}

/** The image options of each type: the library's, else the server's defaults (setImageOptionsIntoOptions). */
export function imageOptionsOf(options: Config, available: AvailableOptions): Record<string, ImageOption[]> {
  return Object.fromEntries(available.TypeOptions.map((t) => [t.Type, typeOptions(options, t.Type).ImageOptions ?? t.DefaultImageOptions]));
}

/** The options with the lists and image options written into their arrays (getLibraryOptions). */
export function withPluginLists(options: Config, lists: readonly PluginList[], images: Record<string, ImageOption[]>, available: AvailableOptions): Config {
  const next: Config = { ...options };
  const list = (id: string) => lists.find((l) => l.id === id);
  const names = (l: PluginList | undefined) => (l?.items ?? []).map((i) => i.name);
  const on = (l: PluginList | undefined) => (l?.items ?? []).filter((i) => i.enabled).map((i) => i.name);
  const offNames = (l: PluginList | undefined) => (l?.items ?? []).filter((i) => !i.enabled).map((i) => i.name);
  if (list('readers')) next.LocalMetadataReaderOrder = names(list('readers'));
  if (list('savers')) next.MetadataSavers = on(list('savers'));
  for (const [id, disabledKey, orderKey] of [['subtitles', 'DisabledSubtitleFetchers', 'SubtitleFetcherOrder'], ['lyrics', 'DisabledLyricFetchers', 'LyricFetcherOrder'],
    ['segments', 'DisabledMediaSegmentProviders', 'MediaSegmentProviderOrder']] as const) {
    if (!list(id)) continue;
    next[disabledKey] = offNames(list(id));
    next[orderKey] = names(list(id));
  }
  const kept = ((options.TypeOptions as TypeOptions[] | undefined) ?? []).filter((t) => !available.TypeOptions.some((a) => a.Type === t.Type));
  next.TypeOptions = [...kept, ...available.TypeOptions.map((t) => {
    const m = list(`metadata:${t.Type}`);
    const i = list(`images:${t.Type}`);
    const s = list(`similar:${t.Type}`);
    return {
      Type: t.Type,
      MetadataFetchers: on(m), MetadataFetcherOrder: names(m),
      ImageFetchers: on(i), ImageFetcherOrder: names(i),
      SimilarItemProviders: on(s), SimilarItemProviderOrder: names(s),
      ImageOptions: images[t.Type] ?? t.DefaultImageOptions,
    };
  })];
  return next;
}

/** A plugin moved up or down in its list. */
export function moved(l: PluginList, index: number, by: -1 | 1): PluginList {
  const to = index + by;
  if (to < 0 || to >= l.items.length) return l;
  const items = [...l.items];
  [items[index], items[to]] = [items[to]!, items[index]!];
  return { ...l, items };
}
