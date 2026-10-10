// What a title's page shows, decided apart from drawing it (src/ui/title/): a library item
// (Jellyfin) or a catalogue title (JellyCrowd) share one layout. Here: the hero's picture
// and title (a backdrop, else the poster; a logo, else the name), its size, the one meta
// line, the primary action, what a catalogue title lets the member do, and the details
// grid. Pure, tested in test/title.test.ts.

import { num, t } from '@/i18n';
import { episodeLabel, formatClock, formatRuntime, progressPercent, resumeTicks, yearLabel } from './format';
import { formatRating, fullReleaseDate, membersRating, runtimeParts } from './jellycrowd/catalogExtras';
import { formatDate } from './jellycrowd/format';
import { mediaTypeEnabled, type RequestScope } from './jellycrowd/access';
import { imdbTitleUrl, tmdbTitleUrl } from './jellycrowd/links';
import { titleStatus, type StatusLabel } from './jellycrowd/status';
import { shownAs } from './jellycrowd/libraryTitle';
import type { CatalogItem, CatalogMediaType, CastMember, RequestRecord } from './jellycrowd/types';
import type { BaseItem, BaseItemPerson } from './jellyfin/types';
import { languageName } from './playback/tracks';
import { partOf } from './sagas';

// ---- the hero

/** What the hero draws: its picture, and the title as a logo or as text. */
export interface HeroArt {
  /** The backdrop across the page; else the poster beside the title; else a wash of the accent. */
  art: 'backdrop' | 'poster' | 'wash';
  title: 'logo' | 'text';
}

/** A picture that failed to load counts as none: the next choice is taken. */
export function heroArt(has: { backdrop: boolean; poster: boolean; logo: boolean }): HeroArt {
  return { art: has.backdrop ? 'backdrop' : has.poster ? 'poster' : 'wash', title: has.logo ? 'logo' : 'text' };
}

/**
 * The hero's height. A computer: tall (about two thirds of the window), never taller than
 * the picture's own 16:9 at this width, between 420 and 760 points. A phone: the picture's
 * 16:9 at the top, the title block under it.
 */
export function heroHeight(width: number, windowHeight: number, wide: boolean): number {
  if (!wide) return Math.round((width * 9) / 16);
  const h = Math.round(Math.min(windowHeight * 0.68, (width * 9) / 16));
  return Math.max(420, Math.min(760, h));
}

/** The title's size in points: long names smaller, rather than cut. */
export function titleSize(name: string, wide: boolean): number {
  const n = name.length;
  if (wide) return n > 40 ? 34 : n > 24 ? 42 : 52;
  return n > 40 ? 22 : n > 24 ? 26 : 30;
}

/** A logo's box: as large as `max` allows, its own proportions kept (null: not a usable picture). */
export function logoBox(natural: { width: number; height: number }, max: { width: number; height: number }): { width: number; height: number } | null {
  const { width: w, height: h } = natural;
  if (!(w > 0) || !(h > 0)) return null;
  const scale = Math.min(max.width / w, max.height / h);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

// ---- the meta line

/** One fact of the line under the title. */
export type MetaFact =
  | { kind: 'text'; key: string; text: string; label?: string; strong?: boolean }
  /** The age rating, framed. */
  | { kind: 'badge'; key: string; text: string; label: string }
  /** A rating out of 10 (TMDB, the public's), with a star. */
  | { kind: 'rating'; key: string; text: string; label: string }
  /** The members' average (JellyCrowd's reviews), with how many. */
  | { kind: 'members'; key: string; average: string; count: number; label: string };

type Reviewed = { Average: number; Count: number } | null | undefined;

function membersFact(reviews: Reviewed): MetaFact | null {
  const members = membersRating(reviews);
  if (!members) return null;
  return {
    kind: 'members', key: 'members', average: members.average, count: members.count,
    label: t('explore.title.membersLabel', { average: members.average, count: t('explore.title.membersCount', { count: members.count }) }),
  };
}

/** A season count of a series, the regular ones (the specials, season 0, left out unless alone). */
export function seasonCount(seasons: readonly Pick<BaseItem, 'IndexNumber'>[] | null | undefined): number | null {
  if (!seasons?.length) return null;
  const regular = seasons.filter((s) => (s.IndexNumber ?? 0) >= 1).length;
  return regular || seasons.length;
}

/**
 * A library title's line: an episode's number, the year (a series' span), the length (a
 * series: how many seasons), the age rating, the public's rating, the members' average.
 */
export function libraryFacts(item: BaseItem, o: { seasons?: number | null; reviews?: Reviewed; part?: number | null; films?: number | null } = {}): MetaFact[] {
  const facts: MetaFact[] = [];
  // A saga's part (lib/sagas.ts): its number, not an episode's; the saga: its films, not its seasons.
  const episode = item.Type === 'Episode' ? (o.part ? t('catalog.card.part', { n: o.part }) : episodeLabel(item)) : null;
  if (episode) facts.push({ kind: 'text', key: 'episode', text: episode, strong: true });
  const year = yearLabel(item);
  if (year) facts.push({ kind: 'text', key: 'year', text: year });
  if (item.Type === 'Series') {
    if (o.films) facts.push({ kind: 'text', key: 'seasons', text: t('title.films', { count: o.films }) });
    else if (o.seasons) facts.push({ kind: 'text', key: 'seasons', text: t('title.seasons', { count: o.seasons }) });
  } else {
    const runtime = formatRuntime(item.RunTimeTicks);
    if (runtime) facts.push({ kind: 'text', key: 'runtime', text: runtime });
  }
  if (item.OfficialRating) {
    facts.push({ kind: 'badge', key: 'official', text: item.OfficialRating, label: t('browse.item.officialRating', { rating: item.OfficialRating }) });
  }
  if (item.CommunityRating) {
    const rating = num(Math.round(item.CommunityRating * 10) / 10, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    facts.push({ kind: 'rating', key: 'community', text: rating, label: t('browse.item.communityRating', { rating }) });
  }
  const members = membersFact(o.reviews);
  if (members) facts.push(members);
  return facts;
}

/** "2 h 15", "2 h" or "45 min". */
export function minutesText(minutes: number | null | undefined): string | null {
  const parts = runtimeParts(minutes);
  if (!parts) return null;
  const { h, m } = parts;
  return h ? (m ? t('browse.format.hoursMinutes', { h, m }) : t('browse.format.hours', { h })) : t('catalog.title.runtime', { m });
}

/**
 * A catalogue title's line, as JellyCrowd's header (catalog.js, openModal; A-61, A-62): the
 * full release date (the year without a day), a film's runtime, or a series' seasons and an
 * episode's runtime, TMDB's rating, and the members' average once someone rated it.
 */
export function catalogFacts(item: CatalogItem, mediaType: CatalogMediaType, o: { seasons?: number | null; reviews?: Reviewed } = {}): MetaFact[] {
  const facts: MetaFact[] = [];
  const day = fullReleaseDate(item.ReleaseDate);
  const year = /^(\d{4})/.exec(item.ReleaseDate ?? '')?.[1];
  if (day) {
    const date = formatDate(day);
    facts.push({ kind: 'text', key: 'date', text: date, label: t(mediaType === 'tv' ? 'explore.title.firstAired' : 'explore.title.released', { date }) });
  } else if (year) {
    facts.push({ kind: 'text', key: 'date', text: year });
  }
  const runtime = minutesText(item.Runtime);
  if (mediaType === 'tv') {
    if (o.seasons) facts.push({ kind: 'text', key: 'seasons', text: t('catalog.title.seasons', { count: o.seasons }) });
    // TMDB's runtime of a series is an episode's (Services/TmdbResponseParser.cs, GetRuntime: episode_run_time).
    if (runtime) facts.push({ kind: 'text', key: 'runtime', text: t('explore.title.episodeRuntime', { runtime }) });
  } else if (runtime) {
    facts.push({ kind: 'text', key: 'runtime', text: runtime });
  }
  const rating = formatRating(item.VoteAverage);
  if (rating) facts.push({ kind: 'rating', key: 'tmdb', text: rating, label: t('catalog.title.rating', { rating }) });
  const members = membersFact(o.reviews);
  if (members) facts.push(members);
  return facts;
}

// ---- the primary action of a library title

export interface PlayAction {
  /** What the pill says: "Lecture", "Reprendre à 1:02:13", "Reprendre S1 · É3". */
  label: string;
  /** The video it plays, and from where (ticks; 0: the start). */
  itemId: string;
  startTicks: number;
  /** How far it was watched (0–100) when it resumes: the pill's thin line. */
  progress: number | null;
  /** It resumes: "Depuis le début" is offered beside it (a film, an episode). */
  resumable: boolean;
}

/**
 * The pill of a library title: a film or an episode plays (or resumes where it was left);
 * a series plays its next episode (half seen or not). Nothing to play: null.
 */
export function playAction(item: BaseItem, nextUp: BaseItem | null, o: { audio?: boolean } = {}): PlayAction | null {
  if (item.Type === 'Series') {
    if (!nextUp) return null;
    // A saga's next part (lib/sagas.ts): « Partie 2 », not « S1 · É2 ».
    const part = partOf(nextUp);
    const label = (part ? t('catalog.card.part', { n: part.part.Number }) : episodeLabel(nextUp)) ?? nextUp.Name ?? '';
    const ticks = resumeTicks(nextUp);
    return {
      label: t(ticks ? 'browse.item.resumeNext' : 'browse.item.playNext', { label }),
      itemId: nextUp.Id, startTicks: ticks, progress: ticks ? progressPercent(nextUp) : null, resumable: false,
    };
  }
  if (item.IsFolder || item.MediaType !== 'Video') return null;
  const ticks = resumeTicks(item);
  // An item heard, not watched (a brick's: an audiobook, 11/11/2026).
  const label = o.audio
    ? (ticks ? t('browse.item.resumeListeningAt', { time: formatClock(ticks) }) : t('browse.item.listen'))
    : (ticks ? t('browse.item.resumeAt', { time: formatClock(ticks) }) : t('browse.item.play'));
  return {
    label,
    itemId: item.Id, startTicks: ticks, progress: ticks ? progressPercent(item) : null, resumable: ticks > 0,
  };
}

/** "Vu" is offered on what Jellyfin marks as seen from a page: a film, an episode, a series (all its episodes). */
export function canMarkPlayed(item: BaseItem): boolean {
  return item.Type === 'Movie' || item.Type === 'Episode' || item.Type === 'Series' || (item.MediaType === 'Video' && !item.IsFolder);
}

// ---- what a catalogue title lets the member do

export interface CatalogActions {
  /** "Regarder": the library item, when the title is there. */
  watch: string | null;
  /** "Demander" (a film or a series not there yet) or "Demander des saisons" (a series there already). */
  request: 'request' | 'requestSeasons' | null;
  /** "Demander" is offered but the quota is full: disabled, with the reason. */
  requestBlocked: boolean;
  /** This member's request of the title, when it is not simply there. */
  status: Exclude<StatusLabel, 'available'> | null;
  /** "Ajouter à mes médias": a film already there (catalog.js: films only). */
  claim: boolean;
  /** The server does not offer this type: said when the title is not there either. */
  typeOff: boolean;
}

/**
 * The rules of JellyCrowd's own page (catalog.js, openModal): a series stays requestable season
 * by season, in the library or not; a film once (again after a refusal); "Demander" is disabled
 * when the quota is full.
 */
export function catalogActions(o: {
  item: Pick<CatalogItem, 'Available' | 'JellyfinItemId'>;
  mediaType: CatalogMediaType;
  scope: RequestScope;
  mineForTitle: readonly RequestRecord[];
  quotaFull: boolean;
}): CatalogActions {
  const { item, mediaType, scope } = o;
  const enabled = mediaTypeEnabled(scope, mediaType);
  const watch = item.Available && item.JellyfinItemId ? item.JellyfinItemId : null;
  const status = titleStatus(o.mineForTitle);
  const canAskSeasons = mediaType === 'tv' && (scope.allowSeason || scope.allowEpisode || (scope.allowSeries && !item.Available));
  // A child requests nothing, nor adds titles to its media (JellyCrowd 1.6: a parent requests for it).
  const askable = enabled && !scope.noRequests && (mediaType === 'tv' ? canAskSeasons : !item.Available && (!status || status === 'denied'));
  return {
    watch,
    request: askable ? (watch ? 'requestSeasons' : 'request') : null,
    requestBlocked: askable && o.quotaFull,
    status: status && status !== 'available' ? status : null,
    claim: mediaType === 'movie' && item.Available && enabled && !scope.noRequests,
    typeOff: !enabled && !item.Available,
  };
}

// ---- the details grid

/** One row of "Informations": a label, the text, and the people when it lists people. */
export interface InfoEntry {
  key: string;
  label: string;
  text: string;
  people?: readonly { id: string | number; name: string }[];
}

const names = (list: readonly { Name?: string }[]) => list.map((p) => p.Name ?? '').filter(Boolean);

function peopleEntry(key: string, label: string, list: readonly { id: string | number; name: string }[]): InfoEntry | null {
  if (!list.length) return null;
  return { key, label, text: list.map((p) => p.name).join(', '), people: list };
}

/** Unique, readable names of a source's audio or subtitle languages ("Français", "Anglais"). */
export function streamLanguages(item: BaseItem, type: 'Audio' | 'Subtitle'): string[] {
  const streams = item.MediaSources?.[0]?.MediaStreams ?? [];
  const out: string[] = [];
  for (const s of streams) {
    if (s.Type !== type) continue;
    const name = languageName(s.Language);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

const day = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? formatDate(iso.slice(0, 10)) : '');

/** A library title's details: credits, studio, date, length, age rating, languages. */
export function libraryInfo(item: BaseItem): InfoEntry[] {
  const people = (type: string) => (item.People ?? []).filter((p: BaseItemPerson) => p.Type === type && p.Name).map((p) => ({ id: p.Id, name: p.Name! }));
  const series = item.Type === 'Series';
  const entries: (InfoEntry | null)[] = [
    peopleEntry('directors', t('title.info.directors'), people('Director')),
    series ? peopleEntry('creators', t('title.info.creators'), people('Creator')) : null,
    peopleEntry('writers', t('title.info.writers'), people('Writer')),
  ];
  const studios = names(item.Studios ?? []).slice(0, 3);
  if (studios.length) entries.push({ key: 'studios', label: t('title.info.studios'), text: studios.join(', ') });
  const date = day(item.PremiereDate);
  if (date) entries.push({ key: 'date', label: t(series ? 'title.info.firstAired' : item.Type === 'Episode' ? 'title.info.aired' : 'title.info.released'), text: date });
  const runtime = formatRuntime(item.RunTimeTicks);
  if (runtime) entries.push({ key: 'runtime', label: t(series ? 'title.info.episodeRuntime' : 'title.info.runtime'), text: runtime });
  if (item.OfficialRating) entries.push({ key: 'rating', label: t('title.info.rating'), text: item.OfficialRating });
  if (item.OriginalTitle && item.OriginalTitle !== item.Name) entries.push({ key: 'original', label: t('title.info.originalTitle'), text: item.OriginalTitle });
  const audio = streamLanguages(item, 'Audio');
  if (audio.length) entries.push({ key: 'audio', label: t('title.info.audio'), text: audio.join(', ') });
  const subtitles = streamLanguages(item, 'Subtitle');
  if (subtitles.length) entries.push({ key: 'subtitles', label: t('title.info.subtitles'), text: subtitles.join(', ') });
  return entries.filter((e): e is InfoEntry => e !== null);
}

/** A catalogue title's details: its credits (each a filmography), date, length, original title. */
export function catalogInfo(item: CatalogItem, mediaType: CatalogMediaType): InfoEntry[] {
  const people = (list: readonly CastMember[] | undefined) => (list ?? []).filter((p) => p.Name).map((p) => ({ id: p.Id, name: p.Name }));
  const entries: (InfoEntry | null)[] = [
    peopleEntry('directors', t(mediaType === 'tv' ? 'title.info.creators' : 'title.info.directors'), people(item.Directors)),
    peopleEntry('writers', t('title.info.writers'), people(item.Writers)),
  ];
  const date = fullReleaseDate(item.ReleaseDate);
  if (date) entries.push({ key: 'date', label: t(mediaType === 'tv' ? 'title.info.firstAired' : 'title.info.released'), text: formatDate(date) });
  const runtime = minutesText(item.Runtime);
  if (runtime) entries.push({ key: 'runtime', label: t(mediaType === 'tv' ? 'title.info.episodeRuntime' : 'title.info.runtime'), text: runtime });
  if (item.OriginalTitle && item.OriginalTitle !== item.Title) entries.push({ key: 'original', label: t('title.info.originalTitle'), text: item.OriginalTitle });
  return entries.filter((e): e is InfoEntry => e !== null);
}

/** The title on TMDB and IMDb: a library film or series by its provider ids. */
export function libraryLinks(item: BaseItem): { tmdb: string | null; imdb: string | null } {
  const mediaType = item.Type === 'Movie' ? 'movie' : item.Type === 'Series' ? 'tv' : null;
  // Shown as another show (libraryTitle.ts, shownAs): that show's page on TMDB, the series' IMDb id not being its.
  const shown = shownAs(item);
  const raw = (shown ?? item.ProviderIds?.Tmdb ?? item.ProviderIds?.tmdb ?? '').trim();
  const tmdb = mediaType && /^\d+$/.test(raw) ? tmdbTitleUrl(mediaType, Number(raw)) : null;
  const imdb = mediaType && !shown ? imdbTitleUrl(item.ProviderIds?.Imdb ?? item.ProviderIds?.imdb) : null;
  return { tmdb, imdb };
}

/** An episode's number in its season's list: "É3". */
export const episodeNumber = (e: Pick<BaseItem, 'IndexNumber'>) => (e.IndexNumber != null ? t('title.season.episodeNumber', { n: e.IndexNumber }) : null);
