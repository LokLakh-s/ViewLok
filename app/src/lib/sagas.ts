// The sagas of films in the library (asked 22/10/2026: « La Révolution française », two films that Jellyfin and Sonarr keep
// as a series of two episodes, showed in Séries; decided with the administrator: films in ViewLok only, Jellyfin and
// Sonarr keep the series). ViewLok's server says which series are sagas (gateway/src/catalog/saga-registry.ts, GET
// Catalog/Sagas); here each part reads as a film: its card (« Les Années lumière », « Partie 1 · La Révolution
// française »: ui/itemText.ts), the grids and rows of films (lib/sagaGrid.ts), its page; the series leaves the grids of
// series, and its page is the saga's.
//
// Asked once, and again after STALE_MS; nothing known (not yet, or the server cannot say): everything as Jellyfin has it.

import { useEffect, useSyncExternalStore } from 'react';
import { lokviewServer } from './jellycrowd';
import type { BaseItem } from './jellyfin/types';

export interface SagaPart {
  ItemId: string;
  /** Its place in the saga, from 1. */
  Number: number;
  SeasonNumber: number;
  EpisodeNumber: number;
}

export interface LibrarySaga {
  /** The series' item. */
  SeriesId: string;
  TmdbId: number;
  /** The twin film's TMDB id. */
  FilmTmdbId: number;
  /** The parts in the library, in order. */
  Parts: SagaPart[];
}

export interface Sagas {
  /** The library the films go to; null: none (the parts then show where every library shows: Recherche). */
  filmsLibraryId: string | null;
  bySeries: ReadonlyMap<string, LibrarySaga>;
  byPart: ReadonlyMap<string, { saga: LibrarySaga; part: SagaPart }>;
  /** By the series' TMDB id: a request names it so. */
  byTmdb: ReadonlyMap<number, LibrarySaga>;
}

const STALE_MS = 15 * 60_000;
/** An item id as compared: Jellyfin writes them with and without dashes. */
export const idKey = (id: string | null | undefined) => (id ?? '').replace(/-/g, '').toLowerCase();
const key = idKey;

export const NO_SAGAS: Sagas = { filmsLibraryId: null, bySeries: new Map(), byPart: new Map(), byTmdb: new Map() };

/** The server's answer, indexed. */
export function sagasOf(answer: { FilmsLibraryId?: string | null; Sagas?: LibrarySaga[] } | null | undefined): Sagas {
  const list = Array.isArray(answer?.Sagas) ? answer!.Sagas : [];
  const bySeries = new Map<string, LibrarySaga>();
  const byPart = new Map<string, { saga: LibrarySaga; part: SagaPart }>();
  const byTmdb = new Map<number, LibrarySaga>();
  for (const saga of list) {
    bySeries.set(key(saga.SeriesId), saga);
    byTmdb.set(saga.TmdbId, saga);
    for (const part of saga.Parts) byPart.set(key(part.ItemId), { saga, part });
  }
  return { filmsLibraryId: answer?.FilmsLibraryId ? key(answer.FilmsLibraryId) : null, bySeries, byPart, byTmdb };
}

let state: Sagas = NO_SAGAS;
let loadedAt = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** What is known now (for code outside React: a card's words). */
export const sagasNow = (): Sagas => state;

/** Asked when not known, or known for STALE_MS; one call at a time; a failure keeps what was known. */
export function loadSagas(now = Date.now()): Promise<void> {
  if (loading || (loadedAt && now - loadedAt < STALE_MS)) return loading ?? Promise.resolve();
  loading = lokviewServer.get<{ FilmsLibraryId: string | null; Sagas: LibrarySaga[] }>('/Catalog/Sagas')
    .then((answer) => {
      state = sagasOf(answer);
      loadedAt = Date.now();
      for (const l of listeners) l();
    }, () => { loadedAt = Date.now() - STALE_MS + 60_000; })
    .finally(() => { loading = null; });
  return loading;
}

/** The sagas for a screen: asked when needed, the screen drawn again once known. */
export function useSagas(): Sagas {
  useEffect(() => { void loadSagas(); }, []);
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, sagasNow, sagasNow);
}

/** An episode that is a saga's part: the saga and the part; null else. */
export function partOf(item: Pick<BaseItem, 'Id' | 'Type'>, s: Sagas = state): { saga: LibrarySaga; part: SagaPart } | null {
  return item.Type === 'Episode' ? s.byPart.get(key(item.Id)) ?? null : null;
}

/** A series (or a season of one) that is a saga. */
export function sagaOf(item: Pick<BaseItem, 'Id' | 'Type' | 'SeriesId'>, s: Sagas = state): LibrarySaga | null {
  if (item.Type === 'Series') return s.bySeries.get(key(item.Id)) ?? null;
  if (item.Type === 'Season' || item.Type === 'Episode') return s.bySeries.get(key(item.SeriesId)) ?? null;
  return null;
}

/** A request's part (a series' episode, by TMDB's numbers): its number in the saga; null when it is none. */
export function requestPart(tmdbId: number, season: number | null | undefined, episode: number | null | undefined, s: Sagas = state): number | null {
  const saga = s.byTmdb.get(tmdbId);
  if (!saga || season == null || episode == null) return null;
  return saga.Parts.find((p) => p.SeasonNumber === season && p.EpisodeNumber === episode)?.Number ?? null;
}

/** Whether a library page (or every library: null) shows the films: the parts go there. */
export const showsParts = (libraryId: string | null | undefined, s: Sagas = state) => !libraryId || (s.filmsLibraryId !== null && key(libraryId) === s.filmsLibraryId);

/** The test hook: what the server would have answered. */
export function setSagasForTest(next: Sagas): void {
  state = next;
  loadedAt = Date.now();
  for (const l of listeners) l();
}
