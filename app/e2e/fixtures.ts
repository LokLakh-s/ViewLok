// A small made-up library for the smoke test: two films libraries, a series library,
// a music library (not shown: ViewLok is for video), films, two series with seasons
// and episodes, what Alice has watched. Shapes follow Jellyfin 12.1's JSON.

import type { BaseItem, BaseItemPerson, MediaSegment, MediaSourceInfo, User } from '../src/lib/jellyfin/types';

const TICKS_PER_MINUTE = 60 * 10_000_000;

export const SERVER_ID = 'srv-e2e';
export const ACCESS_TOKEN = 'jf-token-e2e';

export const user: User = {
  Id: 'user-alice',
  Name: 'Alice',
  ServerId: SERVER_ID,
  Policy: { IsAdministrator: false },
  // Jellyfin's defaults for a new account.
  Configuration: {
    LatestItemsExcludes: [], AudioLanguagePreference: '', PlayDefaultAudioTrack: true, SubtitleLanguagePreference: '',
    SubtitleMode: 'Default', EnableNextEpisodeAutoPlay: true, RememberAudioSelections: true, RememberSubtitleSelections: true,
  },
};

/** The length of e2e/media/clip.mp4, the video every item plays here. */
export const CLIP_TICKS = 12 * 10_000_000;

/**
 * Every video's file, as GET /Items/{id} describes it: an external French SRT first (as
 * Jellyfin orders them), H.264, English AAC (default) and French AC3, forced English ASS.
 * The server's choice for Alice: English audio, no subtitles.
 */
export function mediaSource(itemId: string): MediaSourceInfo {
  return {
    Id: itemId, Container: 'mp4', ETag: `etag-${itemId}`, RunTimeTicks: CLIP_TICKS, Bitrate: 64_000,
    SupportsDirectPlay: true, SupportsDirectStream: true, SupportsTranscoding: true, HasSegments: itemId.startsWith('ep-'),
    DefaultAudioStreamIndex: 2, DefaultSubtitleStreamIndex: -1,
    MediaStreams: [
      { Index: 0, Type: 'Subtitle', Codec: 'subrip', Language: 'fre', IsExternal: true, IsTextSubtitleStream: true, SupportsExternalStream: true,
        DisplayTitle: 'Français - SUBRIP - Externe', Path: `/media/videos/${itemId}.fre.srt` },
      { Index: 1, Type: 'Video', Codec: 'h264', Profile: 'Main', BitDepth: 8, Width: 320, Height: 180, ReferenceFrameRate: 12 },
      { Index: 2, Type: 'Audio', Codec: 'aac', Language: 'eng', Title: 'English', Channels: 2, IsDefault: true, DisplayTitle: 'English - AAC - Stéréo' },
      { Index: 3, Type: 'Audio', Codec: 'ac3', Language: 'fre', Title: 'VF', Channels: 6, DisplayTitle: 'VF - AC3 - 5.1' },
      { Index: 4, Type: 'Subtitle', Codec: 'ass', Language: 'eng', Title: 'Panneaux', IsForced: true, IsTextSubtitleStream: true, SupportsExternalStream: true },
    ],
  };
}

/** Intro and credits of every episode (JellyCrowd's segments, as Jellyfin serves them). */
export const episodeSegments = (itemId: string): MediaSegment[] => [
  { Id: `${itemId}-intro`, ItemId: itemId, Type: 'Intro', StartTicks: 0, EndTicks: 6 * 10_000_000 },
  { Id: `${itemId}-outro`, ItemId: itemId, Type: 'Outro', StartTicks: 9 * 10_000_000, EndTicks: CLIP_TICKS },
];

export const views: BaseItem[] = [
  { Id: 'lib-films', Name: 'Films', Type: 'CollectionFolder', CollectionType: 'movies', ImageTags: { Primary: 'lf' } },
  { Id: 'lib-series', Name: 'Séries', Type: 'CollectionFolder', CollectionType: 'tvshows', ImageTags: { Primary: 'ls' } },
  { Id: 'lib-docs', Name: 'Documentaires', Type: 'CollectionFolder', CollectionType: 'movies' },
  { Id: 'lib-music', Name: 'Musique', Type: 'CollectionFolder', CollectionType: 'music' },
];

/** One of a title's people (BaseItemPerson): a person is an item, its photo its Primary image. */
const person = (id: string, name: string, type: string, role?: string, photo = true): BaseItemPerson => ({
  Id: `person-${id}`, Name: name, Type: type, Role: role ?? null, PrimaryImageTag: photo ? `person-${id}-p` : null,
});

const movie = (o: Partial<BaseItem> & { Id: string; Name: string }): BaseItem => ({
  Type: 'Movie', MediaType: 'Video', IsFolder: false, ServerId: SERVER_ID,
  ImageTags: { Primary: `${o.Id}-p`, Thumb: `${o.Id}-t` }, BackdropImageTags: [`${o.Id}-b`],
  UserData: { PlaybackPositionTicks: 0, Played: false },
  MediaSources: [mediaSource(o.Id)],
  ...o,
});

export const movies: BaseItem[] = [
  movie({
    Id: 'movie-dune', Name: 'Dune : Deuxième partie', ProductionYear: 2024, RunTimeTicks: 166 * TICKS_PER_MINUTE,
    OfficialRating: '12', CommunityRating: 8.3, Genres: ['Science-fiction', 'Aventure'], DateCreated: '2026-09-28T20:00:00Z',
    Overview: 'Paul Atréides s’unit à Chani et aux Fremen pour mener la révolte contre ceux qui ont anéanti sa famille.',
    UserData: { PlaybackPositionTicks: 37_330_000_000, PlayedPercentage: 37.5, Played: false },
    // The same title in JellyCrowd's catalogue (e2e/jellycrowd-fixtures.ts): reviews, "Ajouter à mes médias".
    ProviderIds: { Tmdb: '693134', Imdb: 'tt15239678' },
    RemoteTrailers: [{ Url: 'https://www.youtube.com/watch?v=Way9Dexny3w', Name: 'Dune: Part Two | Official Trailer 3' }],
    // Its page's cast and details (GET /Items/{id} sends People and Studios); one face without a photo.
    OriginalTitle: 'Dune: Part Two', PremiereDate: '2024-02-27T00:00:00.0000000Z',
    People: [
      person('villeneuve', 'Denis Villeneuve', 'Director'), person('spaihts', 'Jon Spaihts', 'Writer'), person('villeneuve', 'Denis Villeneuve', 'Writer'),
      person('chalamet', 'Timothée Chalamet', 'Actor', 'Paul Atréides'), person('zendaya', 'Zendaya', 'Actor', 'Chani'),
      person('ferguson', 'Rebecca Ferguson', 'Actor', 'Dame Jessica'), person('bardem', 'Javier Bardem', 'Actor', 'Stilgar'),
      person('butler', 'Austin Butler', 'Actor', 'Feyd-Rautha', false),
    ],
    Studios: [{ Name: 'Legendary Pictures', Id: 'studio-legendary' }, { Name: 'Warner Bros. Pictures', Id: 'studio-wb' }],
  }),
  // A logo of its own: its page shows it instead of the name.
  movie({ Id: 'movie-madmax', Name: 'Mad Max: Fury Road', ProductionYear: 2015, RunTimeTicks: 120 * TICKS_PER_MINUTE, CommunityRating: 7.6, DateCreated: '2026-09-20T20:00:00Z',
    ImageTags: { Primary: 'movie-madmax-p', Thumb: 'movie-madmax-t', Logo: 'movie-madmax-l' },
    // Three chapters in the 12 s clip (the player's PageUp / PageDown and their buttons).
    Chapters: [{ StartPositionTicks: 0, Name: 'Ouverture' }, { StartPositionTicks: 4 * 10_000_000, Name: 'La poursuite' }, { StartPositionTicks: 8 * 10_000_000, Name: 'Le retour' }] }),
  movie({
    Id: 'movie-amelie', Name: 'Le Fabuleux Destin d’Amélie Poulain', ProductionYear: 2001, RunTimeTicks: 122 * TICKS_PER_MINUTE,
    CommunityRating: 7.9, DateCreated: '2026-09-10T20:00:00Z', UserData: { PlaybackPositionTicks: 0, Played: true },
  }),
  // No artwork at all: the cards show the placeholder.
  movie({ Id: 'movie-intouchables', Name: 'Intouchables', ProductionYear: 2011, RunTimeTicks: 112 * TICKS_PER_MINUTE, CommunityRating: 8.0, DateCreated: '2026-08-01T20:00:00Z', ImageTags: {}, BackdropImageTags: [] }),
];

export const severance: BaseItem = {
  Id: 'series-severance', Name: 'Severance', Type: 'Series', IsFolder: true, ServerId: SERVER_ID,
  ProductionYear: 2022, Status: 'Continuing', OfficialRating: 'TV-MA', CommunityRating: 8.7, Genres: ['Drame', 'Thriller', 'Mystère'],
  Overview: 'Chez Lumon, les employés de la section Macrodata ont accepté une procédure qui sépare leurs souvenirs de travail de leur vie privée.',
  ImageTags: { Primary: 'sev-p', Thumb: 'sev-t', Logo: 'sev-l' }, BackdropImageTags: ['sev-b'],
  UserData: { UnplayedItemCount: 7, Played: false },
  ProviderIds: { Tmdb: '95396', Imdb: 'tt11280740' },
  PremiereDate: '2022-02-17T00:00:00.0000000Z', RunTimeTicks: 55 * TICKS_PER_MINUTE,
  People: [
    person('erickson', 'Dan Erickson', 'Creator'), person('stiller', 'Ben Stiller', 'Director'),
    person('scott', 'Adam Scott', 'Actor', 'Mark Scout'), person('lower', 'Britt Lower', 'Actor', 'Helly R.'),
    person('cherry', 'Zach Cherry', 'Actor', 'Dylan G.'), person('turturro', 'John Turturro', 'Actor', 'Irving B.'),
    person('arquette', 'Patricia Arquette', 'Actor', 'Harmony Cobel'),
  ],
  Studios: [{ Name: 'Apple TV+', Id: 'studio-apple' }],
};

export const bear: BaseItem = {
  Id: 'series-bear', Name: 'The Bear', Type: 'Series', IsFolder: true, ServerId: SERVER_ID, ProductionYear: 2022, Status: 'Continuing',
  ImageTags: { Primary: 'bear-p' }, BackdropImageTags: ['bear-b'], UserData: { UnplayedItemCount: 3 },
  ProviderIds: { Tmdb: '136315' },
};

export const seasons: BaseItem[] = [
  { Id: 'season-s1', Name: 'Saison 1', Type: 'Season', IndexNumber: 1, SeriesId: severance.Id, SeriesName: severance.Name },
  { Id: 'season-s2', Name: 'Saison 2', Type: 'Season', IndexNumber: 2, SeriesId: severance.Id, SeriesName: severance.Name },
];

const episode = (season: number, index: number, name: string, userData: BaseItem['UserData'] = { PlaybackPositionTicks: 0, Played: false }): BaseItem => ({
  Id: `ep-s${season}e${index}`, Name: name, Type: 'Episode', MediaType: 'Video', IsFolder: false, ServerId: SERVER_ID,
  IndexNumber: index, ParentIndexNumber: season, SeasonId: `season-s${season}`,
  SeriesId: severance.Id, SeriesName: severance.Name, SeriesPrimaryImageTag: 'sev-p',
  ParentBackdropItemId: severance.Id, ParentBackdropImageTags: ['sev-b'], ParentThumbItemId: severance.Id, ParentThumbImageTag: 'sev-t',
  ParentLogoItemId: severance.Id, ParentLogoImageTag: 'sev-l', PremiereDate: `2022-0${season + 1}-1${index}T00:00:00.0000000Z`,
  RunTimeTicks: 55 * TICKS_PER_MINUTE, ImageTags: { Primary: `ep-s${season}e${index}-p` },
  Overview: `Résumé de l’épisode ${index} de la saison ${season}.`,
  UserData: userData,
  MediaSources: [mediaSource(`ep-s${season}e${index}`)],
});

export const episodes: Record<string, BaseItem[]> = {
  'season-s1': [
    episode(1, 1, 'Bon retour, Helly R.', { PlaybackPositionTicks: 0, Played: true }),
    episode(1, 2, 'Demi-Loop', { PlaybackPositionTicks: 0, Played: true }),
    episode(1, 3, 'En perspective', { PlaybackPositionTicks: 22 * TICKS_PER_MINUTE, PlayedPercentage: 40, Played: false }),
    episode(1, 4, 'Vous êtes vous'),
  ],
  'season-s2': [
    episode(2, 1, 'Bonjour, M. Milchick'),
    episode(2, 2, 'Au revoir, Mme Selvig'),
  ],
};

export const bearNext: BaseItem = {
  Id: 'ep-bear-s2e1', Name: 'Bœuf', Type: 'Episode', MediaType: 'Video', IndexNumber: 1, ParentIndexNumber: 2,
  SeriesId: bear.Id, SeriesName: bear.Name, SeriesPrimaryImageTag: 'bear-p', ParentBackdropItemId: bear.Id, ParentBackdropImageTags: ['bear-b'],
  ImageTags: { Primary: 'ep-bear-s2e1-p' }, RunTimeTicks: 30 * TICKS_PER_MINUTE, UserData: { PlaybackPositionTicks: 0, Played: false },
};

export const resume: BaseItem[] = [movies[0]!, episodes['season-s1']![2]!];
export const nextUp: BaseItem[] = [bearNext, episodes['season-s1']![3]!];
export const latest: Record<string, BaseItem[]> = {
  'lib-films': [movies[0]!, movies[1]!, movies[2]!, movies[3]!],
  'lib-series': [severance, bear],
  'lib-docs': [],
};

export const allItems: BaseItem[] = [...views, ...movies, severance, bear, ...seasons, ...Object.values(episodes).flat(), bearNext];
