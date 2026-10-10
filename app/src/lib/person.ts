// A person's page (/person/[id], asked 19/10/2026, decided 20/10/2026: rows as a music app's artist page): who they are,
// their biography (Wikipédia's introduction first, TMDB's else; gateway/src/catalog/people.ts), then their titles in
// rows - on ViewLok, the best known, films, series, shorts, directing, writing, appearances as themselves - each
// row its most relevant first, "Voir plus…" for all of it by date. The rules are here (test/person.test.ts); the
// screen is ui/person/PersonScreen.tsx.

import type { Href } from 'expo-router';
import { locale, t, type Key } from '@/i18n';
import type { JellyCrowdClient } from './jellycrowd/client';
import type { ContentLocale } from './jellycrowd/locale';
import type { CatalogItem } from './jellycrowd/types';

/** GET Catalog/Person/{id}: a title of theirs, and what they did on it. */
export interface PersonCredit extends CatalogItem {
  Characters: string[];
  Jobs: string[];
  Departments: string[];
  Popularity: number;
  VoteCount: number;
  EpisodeCount: number | null;
  /** As themselves (a talk show, a documentary…). */
  Appearance: boolean;
  /** A film of 40 minutes or less. */
  Short: boolean;
}

export interface PersonPage {
  Id: number;
  Name: string;
  /** TMDB's department: Acting, Directing, Writing, Production… */
  KnownFor: string | null;
  /** 1 a woman, 2 a man, 3 non-binary, 0 not said. */
  Gender: number;
  Birthday: string | null;
  Deathday: string | null;
  PlaceOfBirth: string | null;
  ProfilePath: string | null;
  Biography: { Text: string; Source: 'wikipedia' | 'tmdb'; Url: string | null } | null;
  Credits: PersonCredit[];
}

export const personApi = {
  page: (c: JellyCrowdClient, id: number, l: ContentLocale, signal?: AbortSignal) =>
    c.get<PersonPage>(`/Catalog/Person/${encodeURIComponent(String(id))}`, { language: l.language }, signal),
};

/** The page's address: TMDB's id; a library person's Jellyfin id (32 hex), the page finds their TMDB id. */
export const personHref = (id: number | string, name?: string): Href =>
  (typeof id === 'number' || /^\d+$/.test(id) ? `/person/${id}` : `/person/${encodeURIComponent(id)}${name ? `?name=${encodeURIComponent(name)}` : ''}`) as Href;

/** A row's full list ("Voir plus…"). */
export const personRowHref = (id: number, row: PersonRow): Href => `/person/${id}?row=${row}` as Href;

export const PERSON_ROWS = ['library', 'best', 'films', 'series', 'shorts', 'directing', 'writing', 'appearances'] as const;
export type PersonRow = (typeof PERSON_ROWS)[number];

export const isPersonRow = (v: unknown): v is PersonRow => typeof v === 'string' && (PERSON_ROWS as readonly string[]).includes(v);

/** At most this many cards in a row; "Voir plus…" shows the rest. */
export const ROW_SHOWN = 20;
/** "Les plus connus": this many, and a title with some votes only. */
const BEST_SHOWN = 12;
const BEST_MIN_VOTES = 20;

const DIRECTING_JOBS = new Set(['Director', 'Co-Director', 'Creator']);

/** Which row a credit belongs in (a title may be in several: an actor who directed it). */
export function inRow(c: PersonCredit, row: PersonRow): boolean {
  const acted = c.Characters.length > 0 && !c.Appearance;
  switch (row) {
    case 'library': return c.Available;
    case 'best': return !c.Appearance && (acted || c.Jobs.some((j) => DIRECTING_JOBS.has(j))) && c.VoteCount >= BEST_MIN_VOTES;
    case 'films': return acted && c.MediaType === 'movie' && !c.Short;
    case 'series': return acted && c.MediaType === 'tv';
    case 'shorts': return acted && c.MediaType === 'movie' && c.Short;
    case 'directing': return c.Jobs.some((j) => DIRECTING_JOBS.has(j));
    case 'writing': return c.Departments.includes('Writing');
    case 'appearances': return c.Appearance;
  }
}

/** The rows in the page's order: what the person is known for comes first, after "on ViewLok" and the best known. */
export function rowOrder(knownFor: string | null): PersonRow[] {
  const rest: PersonRow[] = knownFor === 'Directing' ? ['directing', 'films', 'series', 'shorts', 'writing']
    : knownFor === 'Writing' ? ['writing', 'films', 'series', 'directing', 'shorts']
      : ['films', 'series', 'shorts', 'directing', 'writing'];
  return ['library', 'best', ...rest, 'appearances'];
}

/** Newest first; a title with no date yet (announced) first of all. */
const byDate = (a: PersonCredit, b: PersonCredit) => (b.ReleaseDate || '9999').localeCompare(a.ReleaseDate || '9999');
/** The most voted first: the best known. */
const byVotes = (a: PersonCredit, b: PersonCredit) => b.VoteCount - a.VoteCount || b.Popularity - a.Popularity;

/** A row's titles in its order: the best known by votes, the others by date (newest first). */
export function rowItems(page: Pick<PersonPage, 'Credits'>, row: PersonRow): PersonCredit[] {
  const items = page.Credits.filter((c) => inRow(c, row));
  if (row === 'best') return items.sort(byVotes).slice(0, BEST_SHOWN);
  if (row === 'library') return items.sort(byVotes);
  return items.sort(byDate);
}

/** The page's rows with something in them, in order. */
export function personRows(page: Pick<PersonPage, 'Credits' | 'KnownFor'>): { row: PersonRow; items: PersonCredit[] }[] {
  return rowOrder(page.KnownFor).map((row) => ({ row, items: rowItems(page, row) })).filter((r) => r.items.length > 0);
}

/** Age in whole years on `at` (their death, or today); null without a birthday. */
export function ageAt(birthday: string | null, at: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthday ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let age = at.getUTCFullYear() - y;
  if (at.getUTCMonth() + 1 < mo || (at.getUTCMonth() + 1 === mo && at.getUTCDate() < d)) age -= 1;
  return age >= 0 ? age : null;
}

/** A date of TMDB's ("1969-05-14") as a Date at noon UTC (no time zone moves its day). */
export const tmdbDate = (s: string | null): Date | null => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? '') ? new Date(`${s}T12:00:00Z`) : null);

/** "f", "m" or "x": the forms of a French word for a woman, a man, or anyone (TMDB's gender). */
const form = (gender: number) => (gender === 1 ? 'f' : gender === 2 ? 'm' : 'x');

/** TMDB's departments, as the texts name them (title.person.known.*). */
const KNOWN: Record<string, string> = {
  Acting: 'Acting', Directing: 'Directing', Writing: 'Writing', Production: 'Production', Editing: 'Editing', Sound: 'Sound', Camera: 'Camera',
  Art: 'Art', 'Costume & Make-Up': 'Costume', 'Visual Effects': 'Effects', Lighting: 'Lighting', Crew: 'Crew',
};

/** "14 mai 1969"; in French the first of the month is "1er". */
const longDate = (d: Date) => {
  const text = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  return locale().startsWith('fr') ? text.replace(/^1 /, '1er ') : text;
};

/** "Née le 14 mai 1969 à Melbourne (57 ans)"; "Mort le 1er janvier 2020, à 80 ans". */
export function lifeLines(p: Pick<PersonPage, 'Gender' | 'Birthday' | 'Deathday' | 'PlaceOfBirth'>, now = new Date()): string[] {
  const f = form(p.Gender);
  const born = tmdbDate(p.Birthday);
  const died = tmdbDate(p.Deathday);
  const lines: string[] = [];
  if (born || p.PlaceOfBirth) {
    const age = born && !died ? ageAt(p.Birthday, now) : null;
    lines.push([
      born ? t(`title.person.born.${f}`, { date: longDate(born) }) : t(`title.person.bornIn.${f}`, { place: p.PlaceOfBirth ?? '' }),
      born && p.PlaceOfBirth ? t('title.person.at', { place: p.PlaceOfBirth }) : '',
      age !== null ? t('title.person.age', { count: age }) : '',
    ].join(''));
  }
  if (died) {
    const age = born ? ageAt(p.Birthday, died) : null;
    lines.push(t(`title.person.died.${f}`, { date: longDate(died) }) + (age !== null ? t('title.person.diedAge', { count: age }) : ''));
  }
  return lines;
}

/** What they do, as the page's eyebrow says it ("Actrice", "Réalisateur"); null for a department not named. */
export function knownLabel(p: Pick<PersonPage, 'KnownFor' | 'Gender'>): string | null {
  const stem = p.KnownFor ? KNOWN[p.KnownFor] : undefined;
  return stem ? t(`title.person.known.${stem}.${form(p.Gender)}` as Key) : null;
}
