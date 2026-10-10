// A person's filter carried over when Recherche changes mode (asked 19/10/2026: an actor's titles on ViewLok, then
// « Tout le catalogue » lost them). The library names a person by their Jellyfin id (pid), the catalogue by their TMDB
// id (person): Jellyfin keeps the TMDB id of the people it scraped (ProviderIds.Tmdb). Only that id links the two,
// never a name alone (two actors may share one): without it, the filter stays behind, as before.

import { api } from '../jellyfin/api';
import type { JellyfinClient } from '../jellyfin/client';
import type { BaseItem } from '../jellyfin/types';
import type { SearchMode } from './address';

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** A person's TMDB id as Jellyfin stores it, or null. */
export function tmdbPersonId(person: Pick<BaseItem, 'ProviderIds'>): number | null {
  const ids = person.ProviderIds ?? {};
  const raw = Object.entries(ids).find(([k]) => k.toLowerCase() === 'tmdb')?.[1];
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * The other mode's parameters for the person the current one is filtered by: the catalogue's person and name, or the
 * library's pid and pname; null when there is none, or when the two cannot be linked.
 */
export async function carriedPerson(client: JellyfinClient, params: Params, to: SearchMode, signal?: AbortSignal): Promise<Record<string, string> | null> {
  // The books have no people to filter by, and come with none.
  if (to === 'audiobooks' || first(params.mode) === 'audiobooks') return null;
  if (to === 'catalog') {
    const pid = (first(params.pid) ?? '').trim();
    if (!pid) return null;
    const person = await api.item(client, pid, signal);
    const tmdb = tmdbPersonId(person);
    const name = (first(params.pname) ?? '').trim() || person.Name || '';
    return tmdb ? { person: String(tmdb), ...(name ? { name } : {}) } : null;
  }
  const tmdb = Number(first(params.person));
  const name = (first(params.name) ?? '').trim();
  if (!Number.isInteger(tmdb) || tmdb <= 0 || !name) return null;
  const found = await api.persons(client, { searchTerm: name, limit: 20, fields: ['ProviderIds'], enableImages: false, enableUserData: false }, signal);
  const match = found.Items.find((p) => tmdbPersonId(p) === tmdb);
  return match ? { pid: match.Id, pname: match.Name ?? name } : null;
}
