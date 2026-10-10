// The parts of Jellyfin 12.1's API types ViewLok reads (MediaBrowser.Model.Dto and
// friends, PascalCase JSON). Every field is optional unless Jellyfin always sends it:
// the client must cope with what an older or newer server leaves out.

export type ImageType = 'Primary' | 'Backdrop' | 'Thumb' | 'Logo' | 'Banner';

/** BaseItemKind values ViewLok handles (others exist: Audio, Book, Person…). */
export type ItemKind =
  | 'Movie'
  | 'Series'
  | 'Season'
  | 'Episode'
  | 'Video'
  | 'MusicVideo'
  | 'BoxSet'
  | 'CollectionFolder'
  | 'UserView'
  | 'Folder';

/** CollectionType of a library (lower case on the wire). */
export type CollectionType =
  | 'movies'
  | 'tvshows'
  | 'music'
  | 'musicvideos'
  | 'trailers'
  | 'homevideos'
  | 'boxsets'
  | 'books'
  | 'photos'
  | 'livetv'
  | 'playlists'
  | 'folders';

export interface UserItemData {
  PlaybackPositionTicks?: number;
  PlayedPercentage?: number | null;
  UnplayedItemCount?: number | null;
  PlayCount?: number;
  IsFavorite?: boolean;
  Played?: boolean;
  LastPlayedDate?: string | null;
}

export interface BaseItem {
  Id: string;
  Name?: string;
  Type?: ItemKind | string;
  ServerId?: string;
  CollectionType?: CollectionType | string;
  Overview?: string;
  Genres?: string[];
  ProductionYear?: number;
  PremiereDate?: string;
  EndDate?: string;
  /** Series: "Continuing" or "Ended". */
  Status?: string;
  RunTimeTicks?: number;
  OfficialRating?: string;
  CommunityRating?: number;
  IndexNumber?: number;
  /** A double episode's last number (« É3-4 »). */
  IndexNumberEnd?: number;
  ParentIndexNumber?: number;
  SeriesId?: string;
  SeriesName?: string;
  SeasonId?: string;
  SeasonName?: string;
  ChildCount?: number;
  IsFolder?: boolean;
  MediaType?: string;
  DateCreated?: string;
  /** Asked with fields=SortName: the name the server sorts by. */
  SortName?: string;
  PrimaryImageAspectRatio?: number;
  ImageTags?: Partial<Record<ImageType, string>>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  ParentPrimaryImageItemId?: string;
  ParentPrimaryImageTag?: string;
  SeriesPrimaryImageTag?: string;
  SeriesThumbImageTag?: string;
  UserData?: UserItemData;
  /** External ids ("Tmdb", "Imdb"…); GET /Items/{id} sends them (JellyCrowd keys its titles by TMDB id). */
  ProviderIds?: Record<string, string>;
  /** Trailers on the web (YouTube), from the metadata. */
  RemoteTrailers?: { Url?: string | null; Name?: string | null }[];
  /** A video's files (one per version), with their streams; GET /Items/{id} sends them. */
  MediaSources?: MediaSourceInfo[];
  /** GET /Items/{id} sends the rest of these (all fields): a title's page reads them. */
  OriginalTitle?: string;
  /** Cast and crew (BaseItemPerson). */
  People?: BaseItemPerson[];
  /** Studios and networks (NameGuidPair). */
  Studios?: { Name?: string; Id?: string }[];
  /** An episode's series logo (Logo of its series). */
  ParentLogoItemId?: string;
  ParentLogoImageTag?: string;
  /** A video's chapters, in order (GET /Items/{id} sends them): the player's PageUp / PageDown. */
  Chapters?: ChapterInfo[];
  /** Live TV (lib/liveTv.ts): a channel's number ("1"), the programme it shows now (GET /LiveTv/Channels). */
  ChannelNumber?: string;
  CurrentProgram?: BaseItem;
  /** A programme's channel, its start (its end: EndDate), the episode's own title. */
  ChannelId?: string;
  StartDate?: string;
  EpisodeTitle?: string;
}

/** One chapter of a video (MediaBrowser.Model.Entities.ChapterInfo). */
export interface ChapterInfo {
  StartPositionTicks?: number;
  Name?: string | null;
  ImageTag?: string | null;
}

/** One person of a title (MediaBrowser.Model.Dto.BaseItemPerson): Type is a PersonKind name. */
export interface BaseItemPerson {
  Name?: string;
  Id: string;
  Role?: string | null;
  /** "Actor", "Director", "Writer", "Creator", "GuestStar", "Producer"… */
  Type?: string;
  PrimaryImageTag?: string | null;
}

export type MediaStreamType = 'Audio' | 'Video' | 'Subtitle' | 'EmbeddedImage' | 'Data' | 'Lyric';

/** How a subtitle stream reaches the player (SubtitleDeliveryMethod). */
export type SubtitleDeliveryMethod = 'Encode' | 'Embed' | 'External' | 'Hls' | 'Drop';

/** One stream of a media source (MediaBrowser.Model.Entities.MediaStream). */
export interface MediaStream {
  /** Its index in the source: external subtitles come first (docs/SPIKE-LECTURE-WEB.md, pitfall 4). */
  Index: number;
  Type: MediaStreamType | string;
  Codec?: string | null;
  /** As probed (ISO 639-2, B or T form: "fre", "fra"), never normalised by the server. */
  Language?: string | null;
  Title?: string | null;
  DisplayTitle?: string | null;
  IsDefault?: boolean;
  IsForced?: boolean;
  IsHearingImpaired?: boolean;
  IsExternal?: boolean;
  IsTextSubtitleStream?: boolean;
  SupportsExternalStream?: boolean;
  /** Jellyfin 12: the stream in the title's original language. */
  IsOriginal?: boolean;
  Channels?: number | null;
  ChannelLayout?: string | null;
  Profile?: string | null;
  BitDepth?: number | null;
  Width?: number | null;
  Height?: number | null;
  /** A video's frames a second, as probed: one picture back or on (the player's "," and "."). */
  ReferenceFrameRate?: number | null;
  /** Set by PlaybackInfo for each subtitle stream, for the device profile sent. */
  DeliveryMethod?: SubtitleDeliveryMethod | string | null;
  /** External subtitles: where to fetch them (server-relative, token included). */
  DeliveryUrl?: string | null;
  /** A file beside the video (an external subtitle): where it is on the server (administrators see it). */
  Path?: string | null;
}

export interface MediaSourceInfo {
  Id: string;
  Container?: string | null;
  /** The file's size in bytes. */
  Size?: number | null;
  ETag?: string | null;
  RunTimeTicks?: number | null;
  Bitrate?: number | null;
  SupportsDirectPlay?: boolean;
  SupportsDirectStream?: boolean;
  SupportsTranscoding?: boolean;
  /** Server-relative HLS address (ApiKey and PlaySessionId included) when the source needs work. */
  TranscodingUrl?: string | null;
  TranscodingSubProtocol?: string | null;
  TranscodingContainer?: string | null;
  MediaStreams?: MediaStream[];
  /** The member's tracks: from their settings and remembered choices (GET /Items), or as asked (PlaybackInfo). */
  DefaultAudioStreamIndex?: number | null;
  DefaultSubtitleStreamIndex?: number | null;
  /** Jellyfin 10.10+: whether GET /MediaSegments/{id} has anything for it. */
  HasSegments?: boolean;
  LiveStreamId?: string | null;
}

/** Why PlaybackInfo refused (PlaybackErrorCode). */
export type PlaybackErrorCode = 'NotAllowed' | 'NoCompatibleStream' | 'RateLimitExceeded';

export interface PlaybackInfoResponse {
  MediaSources?: MediaSourceInfo[];
  PlaySessionId?: string | null;
  ErrorCode?: PlaybackErrorCode | string | null;
}

export type MediaSegmentType = 'Unknown' | 'Commercial' | 'Preview' | 'Recap' | 'Outro' | 'Intro';

export interface MediaSegment {
  Id?: string;
  ItemId?: string;
  Type: MediaSegmentType | string;
  StartTicks: number;
  EndTicks: number;
}

/** SubtitlePlaybackMode, as the member set it in Jellyfin. */
export type SubtitleMode = 'Default' | 'Always' | 'OnlyForced' | 'None' | 'Smart';

export type PlayMethod = 'DirectPlay' | 'DirectStream' | 'Transcode';

export interface QueryResult<T> {
  Items: T[];
  TotalRecordCount?: number;
  StartIndex?: number;
}

export interface UserPolicy {
  IsAdministrator?: boolean;
  IsDisabled?: boolean;
  /** "TV en direct" (lib/useMyPolicy.ts). */
  EnableLiveTvAccess?: boolean;
  /** « Télécharger » (lib/downloads.ts, lib/useMyPolicy.ts). */
  EnableContentDownloading?: boolean;
}

/** The member's own settings (made in jellyfin-web); Jellyfin's defaults in brackets. */
export interface UserConfiguration {
  /** Library ids the member chose to leave out of "latest" lists. */
  LatestItemsExcludes?: string[];
  /** A language code ("fre"), "OriginalLanguage", or nothing (any). */
  AudioLanguagePreference?: string | null;
  /** Prefer the track flagged default (true). */
  PlayDefaultAudioTrack?: boolean;
  SubtitleLanguagePreference?: string | null;
  /** (Default) */
  SubtitleMode?: SubtitleMode | string;
  /** Play the next episode by itself at the end of one (true). */
  EnableNextEpisodeAutoPlay?: boolean;
  /** Keep the tracks chosen during a video for the next ones (true). */
  RememberAudioSelections?: boolean;
  RememberSubtitleSelections?: boolean;
}

export interface User {
  Id: string;
  Name?: string;
  ServerId?: string;
  /** Their picture (GET /Users/{id}/Images/Primary?tag=), when they have one. */
  PrimaryImageTag?: string | null;
  Policy?: UserPolicy;
  Configuration?: UserConfiguration;
}

/** What POST /Users/AuthenticateByName returns, and the gateway passes on unchanged. */
export interface AuthenticationResult {
  User?: User;
  AccessToken?: string;
  ServerId?: string;
}
