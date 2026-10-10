// "Éditer les métadonnées", as jellyfin-web 12.1's editor (src/components/metadataEditor/metadataEditor.js): the
// form drawn from the item (GET /Items/{id}) and the choices of GET /Items/{id}/MetadataEditor, the fields shown for
// each kind (setFieldVisibilities), and the whole item posted back (POST /Items/{id}). Jellyfin 12.1 sets most fields
// from the body whatever they hold (Jellyfin.Api/Controllers/ItemUpdateController.cs, UpdateItem): a field left out
// would be wiped, so everything is sent, as jellyfin-web does - unchanged values included. A date kept as it was keeps
// its time (getDateValue); the people are replaced by the list sent; a series' tags and rating reach its seasons and
// episodes (the server does it).

import type { BaseItem } from './types';

/** One person of the title as the editor holds them (BaseItemPerson: name, role, kind). */
export interface EditPerson {
  Name: string;
  Role?: string | null;
  Type?: string | null;
  Id?: string;
}

/** The fields of an item the editor reads (beyond our BaseItem). */
export type EditableItem = BaseItem & Partial<{
  OriginalLanguage: string | null;
  ForcedSortName: string | null;
  CriticRating: number | null;
  AirsBeforeSeasonNumber: number | null;
  AirsAfterSeasonNumber: number | null;
  AirsBeforeEpisodeNumber: number | null;
  DisplayOrder: string | null;
  AirDays: string[] | null;
  AirTime: string | null;
  Tags: string[];
  Taglines: string[];
  CustomRating: string | null;
  Video3DFormat: string | null;
  AspectRatio: string | null;
  LockData: boolean;
  LockedFields: string[];
  PreferredMetadataLanguage: string | null;
  PreferredMetadataCountryCode: string | null;
  Path: string | null;
  MediaType: string;
}>;

/** GET /Items/{id}/MetadataEditor (MetadataEditorInfo). */
export interface MetadataEditorInfo {
  ParentalRatingOptions: { Name: string; Value?: number | null }[];
  Countries: { Name?: string; DisplayName: string; TwoLetterISORegionName: string }[];
  Cultures: { Name?: string; DisplayName: string; TwoLetterISOLanguageName: string; ThreeLetterISOLanguageName?: string }[];
  ExternalIdInfos: { Name: string; Key: string; Type?: string | null; UrlFormatString?: string | null }[];
  ContentType?: string | null;
}

export interface MetadataForm {
  name: string;
  originalTitle: string;
  originalLanguage: string;
  sortName: string;
  dateAdded: string;
  status: string;
  airDays: string[];
  airTime: string;
  seriesRuntime: string;
  premiereDate: string;
  endDate: string;
  year: string;
  communityRating: string;
  criticRating: string;
  indexNumber: string;
  parentIndexNumber: string;
  airsBeforeSeason: string;
  airsAfterSeason: string;
  airsBeforeEpisode: string;
  displayOrder: string;
  officialRating: string;
  customRating: string;
  aspectRatio: string;
  video3DFormat: string;
  overview: string;
  tagline: string;
  genres: string[];
  tags: string[];
  studios: string[];
  people: EditPerson[];
  providerIds: Record<string, string>;
  language: string;
  country: string;
  lockData: boolean;
  /** The fields NOT locked (jellyfin-web's checkboxes: checked = Jellyfin may change it). */
  enabledFields: string[];
}

export const AIR_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const SERIES_STATUSES = ['Continuing', 'Ended', 'Unreleased'] as const;
/** The series' episode orders (metadataEditor.js setFieldVisibilities); '' is "Diffusé sur". */
export const SERIES_ORDERS = ['', 'originalAirDate', 'absolute', 'dvd', 'digital', 'storyArc', 'production', 'tv', 'alternate', 'regional', 'altdvd'] as const;
export const BOXSET_ORDERS = ['Default', 'SortName', 'PremiereDate'] as const;
export const FORMATS_3D = ['', 'HalfSideBySide', 'HalfTopAndBottom', 'FullSideBySide', 'FullTopAndBottom', 'MVC'] as const;
const TICKS_PER_MINUTE = 600_000_000;

/** The lockable fields jellyfin-web offers for this kind, in its order (fillMetadataSettings). */
export function lockableFields(item: BaseItem): string[] {
  const out = ['Name', 'Overview', 'Genres', 'OfficialRating', 'Cast', 'ProductionLocations'];
  if (item.Type === 'Series') out.push('Runtime');
  out.push('Studios', 'Tags');
  return out;
}

/** What the editor shows for this kind (setFieldVisibilities, for the video kinds ViewLok lists). */
export function visibleFields(item: EditableItem) {
  const t = String(item.Type);
  const video = item.MediaType === 'Video';
  return {
    path: !!item.Path,
    originalTitle: ['Series', 'Season', 'Episode', 'Movie', 'Trailer', 'Person'].includes(t),
    originalLanguage: t === 'Series' || video,
    seriesFields: t === 'Series',
    endDate: t === 'Series' || t === 'Person',
    criticRating: t === 'Movie' || t === 'Trailer',
    video3D: video && t !== 'TvChannel',
    aspectRatio: video && t !== 'TvChannel',
    indexNumber: t === 'Episode' || t === 'Season' || t === 'Audio',
    parentIndexNumber: t === 'Episode' || t === 'Audio',
    specialEpisode: t === 'Episode' && item.ParentIndexNumber === 0,
    people: !['Person', 'Genre', 'Studio', 'MusicGenre', 'TvChannel'].includes(t),
    displayOrder: t === 'Series' ? SERIES_ORDERS : t === 'BoxSet' ? BOXSET_ORDERS : null,
  };
}

/** A date's day (yyyy-mm-dd, UTC as jellyfin-web reads it), or ''. */
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

export function formFromItem(item: EditableItem): MetadataForm {
  return {
    name: text(item.Name),
    originalTitle: text(item.OriginalTitle),
    originalLanguage: text(item.OriginalLanguage),
    sortName: text(item.ForcedSortName),
    dateAdded: day(item.DateCreated),
    status: text(item.Status),
    airDays: item.AirDays ?? [],
    airTime: text(item.AirTime),
    seriesRuntime: item.Type === 'Series' && item.RunTimeTicks ? String(Math.round(item.RunTimeTicks / TICKS_PER_MINUTE)) : '',
    premiereDate: day(item.PremiereDate),
    endDate: day(item.EndDate),
    year: text(item.ProductionYear),
    communityRating: text(item.CommunityRating),
    criticRating: text(item.CriticRating),
    indexNumber: text(item.IndexNumber),
    parentIndexNumber: text(item.ParentIndexNumber),
    airsBeforeSeason: text(item.AirsBeforeSeasonNumber),
    airsAfterSeason: text(item.AirsAfterSeasonNumber),
    airsBeforeEpisode: text(item.AirsBeforeEpisodeNumber),
    displayOrder: text(item.DisplayOrder),
    officialRating: text(item.OfficialRating),
    customRating: text(item.CustomRating),
    aspectRatio: text(item.AspectRatio),
    video3DFormat: text(item.Video3DFormat),
    overview: text(item.Overview),
    tagline: item.Taglines?.[0] ?? '',
    genres: [...(item.Genres ?? [])],
    tags: [...(item.Tags ?? [])],
    studios: (item.Studios ?? []).map((s) => s.Name ?? '').filter(Boolean),
    people: (item.People ?? []).map((p) => ({ Name: p.Name ?? '', Role: p.Role ?? null, Type: p.Type ?? null, Id: p.Id })),
    providerIds: { ...(item.ProviderIds ?? {}) },
    language: text(item.PreferredMetadataLanguage),
    country: text(item.PreferredMetadataCountryCode),
    lockData: item.LockData === true,
    enabledFields: lockableFields(item).filter((f) => !(item.LockedFields ?? []).includes(f)),
  };
}

/** A date sent back: null when empty, the item's own when the day did not change (its time kept), else the day. */
export function dateValue(input: string, current: string | null | undefined): string | null {
  if (!input) return null;
  if (current && day(current) === input) return current;
  return input;
}

const number = (v: string): number | null => {
  const n = Number.parseFloat(v.replace(',', '.'));
  return v.trim() === '' || !Number.isFinite(n) ? null : n;
};
const integer = (v: string): number | null => {
  const n = Number.parseInt(v, 10);
  return v.trim() === '' || !Number.isFinite(n) ? null : n;
};

/** POST /Items/{id}'s body: every field jellyfin-web sends (metadataEditor.js onSubmit), from the form. */
export function itemFromForm(item: EditableItem, f: MetadataForm): Record<string, unknown> {
  const body: Record<string, unknown> = {
    Id: item.Id,
    Name: f.name,
    OriginalTitle: f.originalTitle,
    OriginalLanguage: f.originalLanguage,
    ForcedSortName: f.sortName,
    CommunityRating: number(f.communityRating),
    CriticRating: number(f.criticRating),
    IndexNumber: integer(f.indexNumber),
    AirsBeforeSeasonNumber: integer(f.airsBeforeSeason),
    AirsAfterSeasonNumber: integer(f.airsAfterSeason),
    AirsBeforeEpisodeNumber: integer(f.airsBeforeEpisode),
    ParentIndexNumber: integer(f.parentIndexNumber),
    DisplayOrder: f.displayOrder,
    Overview: f.overview,
    Status: f.status,
    AirDays: f.airDays,
    AirTime: f.airTime,
    Genres: f.genres,
    Tags: f.tags,
    Studios: f.studios.map((Name) => ({ Name })),
    PremiereDate: dateValue(f.premiereDate, item.PremiereDate),
    DateCreated: dateValue(f.dateAdded, item.DateCreated),
    EndDate: dateValue(f.endDate, item.EndDate),
    ProductionYear: integer(f.year),
    AspectRatio: f.aspectRatio,
    Video3DFormat: f.video3DFormat || null,
    OfficialRating: f.officialRating,
    CustomRating: f.customRating,
    People: f.people.map((p) => ({ Name: p.Name, Role: p.Role ?? null, Type: p.Type ?? null, ...(p.Id ? { Id: p.Id } : {}) })),
    LockData: f.lockData,
    LockedFields: lockableFields(item).filter((field) => !f.enabledFields.includes(field)),
    ProviderIds: { ...(item.ProviderIds ?? {}), ...f.providerIds },
    PreferredMetadataLanguage: f.language,
    PreferredMetadataCountryCode: f.country,
    Taglines: f.tagline ? [f.tagline] : [],
  };
  if (item.Type === 'Series') body.RunTimeTicks = f.seriesRuntime ? Math.round(Number(f.seriesRuntime) * TICKS_PER_MINUTE) : null;
  return body;
}
