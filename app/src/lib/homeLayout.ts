// The home page as each member arranges it (a music app's "Personnaliser l'accueil"): the order
// of its sections, and those hidden. Kept on the member's account, in Jellyfin's display
// preferences (jellyfin/displayPreferences.ts), so it is the same on every device; a copy
// on this device paints the home at once, before the account answers.
//
// The sections, in their default order (today's home), then the JellyCrowd rows, which
// stay hidden until the member turns them on:
//   resume              Reprendre
//   nextUp              À suivre
//   latest:<libraryId>  Ajouts récents, one per video library of the member
//   libraries           Bibliothèques
//   friends             Tes amis regardent: what the member's friends who show it watched (ViewLok's server, 20/10/2026)
//   liked               J'aime: the member's liked films and series (asked 15/10/2026), hidden until turned on
//   watchlist, trending, popular, forYou    the rows of Découvrir (ui/jellycrowd/catalogRows.ts)
//   myRequests          Mes demandes en cours
//   releases            Sorties de la semaine (the calendar)
//
// A saved layout only lists what existed when it was saved: normalize() fits it to the
// sections of now (a new library's row comes at its default place, a removed one goes).

import { brand } from '@/brand';
import { persistentStore, type KeyValueStore } from './storage';
import { jellyfin } from './jellyfin';
import type { JellyfinClient } from './jellyfin/client';
import { displayPreferencesApi, displayPreferencesBody, type DisplayPreferencesDto } from './jellyfin/displayPreferences';

// ---- the sections

/** The JellyCrowd rows a member may add, in their default order. */
export const JELLYCROWD_ROWS = ['watchlist', 'trending', 'popular', 'forYou', 'myRequests', 'releases'] as const;
export type JellyCrowdRow = (typeof JELLYCROWD_ROWS)[number];

export type HomeSection =
  | { id: 'resume'; kind: 'resume'; defaultShown: true }
  | { id: 'nextUp'; kind: 'nextUp'; defaultShown: true }
  | { id: string; kind: 'latest'; defaultShown: boolean; library: { id: string; name: string } }
  | { id: 'libraries'; kind: 'libraries'; defaultShown: true }
  | { id: 'friends'; kind: 'friends'; defaultShown: true }
  | { id: 'liked'; kind: 'liked'; defaultShown: false }
  | { id: JellyCrowdRow; kind: 'jellycrowd'; defaultShown: false; row: JellyCrowdRow };

/** A video library of the member, as the registry needs it. */
export interface LibraryRef {
  id: string;
  name: string;
  /** Left out of "latest" in the member's Jellyfin settings (LatestItemsExcludes): hidden until shown here. */
  excluded: boolean;
}

export const latestSectionId = (libraryId: string) => `latest:${libraryId}`;

/** Every section the member can arrange, in the default order. */
export function homeSections(libraries: readonly LibraryRef[]): HomeSection[] {
  return [
    { id: 'resume', kind: 'resume', defaultShown: true },
    { id: 'nextUp', kind: 'nextUp', defaultShown: true },
    ...libraries.map((l): HomeSection => ({ id: latestSectionId(l.id), kind: 'latest', defaultShown: !l.excluded, library: { id: l.id, name: l.name } })),
    { id: 'libraries', kind: 'libraries', defaultShown: true },
    { id: 'friends', kind: 'friends', defaultShown: true },
    { id: 'liked', kind: 'liked', defaultShown: false },
    ...JELLYCROWD_ROWS.map((row): HomeSection => ({ id: row, kind: 'jellycrowd', defaultShown: false, row })),
  ];
}

/** The catalogue's access as these rules read it (lib/jellycrowd/access.ts, CatalogAccess). */
export interface RowsAccess {
  kind: string;
  /** A child account (JellyCrowd's IsChild), when the catalogue is visible. */
  isChild?: boolean;
  /** Friends are open here (ViewLok's server, the catalogue open, not a child: NavRights.viewing). */
  friends?: boolean;
}

/**
 * Whether a section can show on this member's home now. The JellyCrowd rows follow the
 * catalogue's access (lib/jellycrowd/access.ts): only when it is visible to this member,
 * never when hidden, nor while JellyCrowd is out of order (a failing row is left out, as
 * every row of the home). A child account gets none of them, even one turned on before
 * (the owner's choice of 01/10/2026: no JellyCrowd row for a child, here or in Découvrir).
 */
export function sectionAvailable(section: HomeSection, access: RowsAccess): boolean {
  // « Tes amis regardent »: with friends only (ViewLok's server, never a child).
  if (section.kind === 'friends') return access.friends === true;
  return section.kind !== 'jellycrowd' || (access.kind === 'visible' && access.isChild !== true);
}

/**
 * Whether the editor lists a section: the JellyCrowd rows unless the catalogue is hidden
 * from this member (or not known yet), or the member is a child account.
 */
export function sectionListed(section: HomeSection, access: RowsAccess): boolean {
  if (section.kind === 'friends') return access.friends === true;
  if (section.kind !== 'jellycrowd') return true;
  return (access.kind === 'visible' && access.isChild !== true) || access.kind === 'unavailable';
}

// ---- the layout

export interface HomeLayout {
  /** Section ids, in the member's order. */
  order: string[];
  /** Section ids not shown. */
  hidden: string[];
}

export function defaultLayout(sections: readonly HomeSection[]): HomeLayout {
  return { order: sections.map((s) => s.id), hidden: sections.filter((s) => !s.defaultShown).map((s) => s.id) };
}

/**
 * A saved layout fitted to the sections of now: unknown ids (a library gone) dropped, each
 * section it does not list (new since) put back at its default place - right after the
 * section before it in the default order - shown or hidden as by default.
 */
export function normalize(saved: Partial<HomeLayout> | null | undefined, sections: readonly HomeSection[]): HomeLayout {
  const known = new Set(sections.map((s) => s.id));
  const order = [...new Set((saved?.order ?? []).filter((id) => known.has(id)))];
  const hidden = new Set((saved?.hidden ?? []).filter((id) => known.has(id)));
  sections.forEach((s, i) => {
    if (order.includes(s.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(sections[j]!.id);
      if (k !== -1) { at = k + 1; break; }
    }
    order.splice(at, 0, s.id);
    if (!s.defaultShown) hidden.add(s.id);
  });
  return { order, hidden: order.filter((id) => hidden.has(id)) };
}

/** The sections to draw, in the member's order. */
export function shownSections(layout: HomeLayout, sections: readonly HomeSection[]): HomeSection[] {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const hidden = new Set(layout.hidden);
  return layout.order.filter((id) => !hidden.has(id)).map((id) => byId.get(id)).filter((s): s is HomeSection => s !== undefined);
}

/**
 * `id` moved one place up (-1) or down (+1) among `among` (the entries the editor lists:
 * a section it does not list keeps its place). Unchanged at either end.
 */
export function moveSection(layout: HomeLayout, id: string, delta: -1 | 1, among: readonly string[] = layout.order): HomeLayout {
  const listed = layout.order.filter((x) => among.includes(x));
  const i = listed.indexOf(id);
  const j = i + delta;
  if (i === -1 || j < 0 || j >= listed.length) return layout;
  const other = listed[j]!;
  const order = layout.order.map((x) => (x === id ? other : x === other ? id : x));
  return { ...layout, order };
}

/**
 * `id` put at place `to` among `among` (the sections shown, dragged on the home: asked 26/10/2026); the others keep their
 * order, and a section outside `among` keeps its slot.
 */
export function placeSection(layout: HomeLayout, id: string, to: number, among: readonly string[]): HomeLayout {
  const listed = layout.order.filter((x) => among.includes(x));
  const from = listed.indexOf(id);
  if (from === -1) return layout;
  const moved = listed.filter((x) => x !== id);
  moved.splice(Math.max(0, Math.min(to, moved.length)), 0, id);
  let k = 0;
  return { ...layout, order: layout.order.map((x) => (among.includes(x) ? moved[k++]! : x)) };
}

export function setSectionShown(layout: HomeLayout, id: string, shown: boolean): HomeLayout {
  const hidden = layout.hidden.filter((x) => x !== id);
  if (!shown) hidden.push(id);
  return { ...layout, hidden: layout.order.filter((x) => hidden.includes(x)) };
}

/** Same order, same hidden sections. */
export const sameLayout = (a: HomeLayout, b: HomeLayout) =>
  a.order.join('\n') === b.order.join('\n') && [...a.hidden].sort().join('\n') === [...b.hidden].sort().join('\n');

// ---- stored form: JSON, versioned

const FORMAT = 1;

const stored = (layout: HomeLayout) => ({ v: FORMAT, order: layout.order, hidden: layout.hidden });

export function serializeLayout(layout: HomeLayout): string {
  return JSON.stringify(stored(layout));
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** A stored layout (JSON text or its value), or null when absent or unreadable. */
export function parseLayout(raw: unknown): HomeLayout | null {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) as unknown; } catch { return null; }
  }
  if (!value || typeof value !== 'object') return null;
  const o = value as { v?: unknown; order?: unknown; hidden?: unknown };
  if (o.v !== FORMAT || !strings(o.order) || !strings(o.hidden)) return null;
  return { order: o.order, hidden: o.hidden };
}

// ---- on the account: Jellyfin's display preferences

/** ViewLok's own display preferences (never jellyfin-web's "usersettings" / "emby"). */
export const DISPLAY_PREFS_ID = 'lokview-home';
export const DISPLAY_PREFS_CLIENT = brand.name;
/** The one key of ours: not a built-in nor a "homesection…" / "landing-…" one (displayPreferences.ts). */
export const LAYOUT_PREF_KEY = 'homeLayout';

export function layoutFromDisplayPreferences(dto: Partial<DisplayPreferencesDto> | null | undefined): HomeLayout | null {
  return parseLayout(dto?.CustomPrefs?.[LAYOUT_PREF_KEY] ?? null);
}

export function layoutDisplayPreferences(layout: HomeLayout): DisplayPreferencesDto {
  return displayPreferencesBody(DISPLAY_PREFS_CLIENT, { [LAYOUT_PREF_KEY]: serializeLayout(layout) });
}

/** Where the layouts are kept for good: the account (or, in the tests, anything else). */
export interface HomeLayoutBackend {
  /** The account's layout; null when none was saved there. */
  load(userId: string, signal?: AbortSignal): Promise<HomeLayout | null>;
  save(userId: string, layout: HomeLayout): Promise<void>;
}

export function displayPreferencesBackend(client: JellyfinClient): HomeLayoutBackend {
  return {
    load: (userId, signal) => displayPreferencesApi.get(client, DISPLAY_PREFS_ID, userId, DISPLAY_PREFS_CLIENT, signal).then(layoutFromDisplayPreferences),
    save: (userId, layout) => displayPreferencesApi.update(client, DISPLAY_PREFS_ID, userId, DISPLAY_PREFS_CLIENT, layoutDisplayPreferences(layout)),
  };
}

// ---- one store for every screen (the home, the editor)

/** The copy on this device: whose it is, and the layout. */
export const LOCAL_KEY = 'lokview.homeLayout';

export interface HomeLayoutState {
  /** The member it belongs to (the session's user). */
  userId: string | null;
  /** The member's layout as saved (fitted to the sections by each screen); null: none, the default. */
  saved: HomeLayout | null;
  /** Usable: there was a copy on this device, or the account answered (or failed to). */
  ready: boolean;
  /** The last save did not reach the account: the layout is on this device only. */
  saveFailed: boolean;
}

export interface HomeLayoutStore {
  get(): HomeLayoutState;
  subscribe(fn: () => void): () => void;
  /** The session's member: their copy on this device at once, then their account's (once per page, again after a failure). */
  activate(userId: string): void;
  /** A new layout: shown at once, kept on this device, then sent to the account (in order, the latest last). */
  save(layout: HomeLayout): void;
  /** Sends the current layout again (after a failed save). */
  retry(): void;
  /** Signing out: forgotten here and on this device. */
  reset(): void;
  /** Resolves once no save is on its way (the tests). */
  idle(): Promise<void>;
}

const EMPTY: HomeLayoutState = { userId: null, saved: null, ready: false, saveFailed: false };

interface LocalCopy {
  userId: string;
  layout: HomeLayout;
  /** Not on the account yet (its save failed, or the page closed first): sent again, and it wins over the account's. */
  pending: boolean;
}

function readLocal(local: KeyValueStore): LocalCopy | null {
  const raw = local.get(LOCAL_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { userId?: unknown; layout?: unknown; pending?: unknown };
    const layout = parseLayout(v.layout);
    return typeof v.userId === 'string' && layout ? { userId: v.userId, layout, pending: v.pending === true } : null;
  } catch {
    return null;
  }
}

function writeLocal(local: KeyValueStore, copy: LocalCopy): void {
  local.set(LOCAL_KEY, JSON.stringify({ userId: copy.userId, layout: stored(copy.layout), pending: copy.pending }));
}

export function createHomeLayoutStore(backend: HomeLayoutBackend, local: KeyValueStore): HomeLayoutStore {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  /** Bumped by every local change: an account answer older than it is stale. */
  let revision = 0;
  let loading: { userId: string; controller: AbortController } | null = null;
  let loaded: string | null = null;
  let sending: Promise<void> | null = null;
  let queued: { userId: string; layout: HomeLayout } | null = null;

  const publish = (next: Partial<HomeLayoutState>) => {
    state = { ...state, ...next };
    listeners.forEach((fn) => fn());
  };

  const load = (userId: string) => {
    if (loaded === userId || loading?.userId === userId) return;
    loading?.controller.abort();
    const controller = new AbortController();
    loading = { userId, controller };
    const at = revision;
    backend.load(userId, controller.signal).then(
      (layout) => {
        if (loading?.controller !== controller) return;
        loading = null;
        loaded = userId;
        if (state.userId !== userId) return;
        // Changed here meanwhile: the member's latest choice wins (and is on its way).
        if (revision !== at) return publish({ ready: true });
        if (layout) writeLocal(local, { userId, layout, pending: false });
        publish(layout ? { saved: layout, ready: true } : { ready: true });
      },
      () => {
        if (loading?.controller !== controller) return;
        // Not now: the copy here (or the default) stands; asked again on the next screen.
        loading = null;
        if (state.userId === userId) publish({ ready: true });
      },
    );
  };

  /** One save at a time, in order; while one is on its way, only the latest waiting one is kept. */
  const send = (userId: string, layout: HomeLayout) => {
    queued = { userId, layout };
    if (sending) return;
    const next = async (): Promise<void> => {
      while (queued) {
        const job = queued;
        queued = null;
        try {
          await backend.save(job.userId, job.layout);
          if (queued) continue;
          // On the account now: this device's copy no longer waits to be sent.
          const copy = readLocal(local);
          if (copy?.userId === job.userId && sameLayout(copy.layout, job.layout)) writeLocal(local, { ...copy, pending: false });
          if (state.userId === job.userId) publish({ saveFailed: false });
        } catch {
          if (state.userId === job.userId && !queued) publish({ saveFailed: true });
        }
      }
    };
    sending = next().finally(() => { sending = null; });
  };

  return {
    get: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    activate(userId) {
      if (state.userId !== userId) {
        // Another member (or the first one): their copy on this device, never someone else's.
        revision++;
        loaded = null;
        const copy = readLocal(local);
        if (copy && copy.userId !== userId) local.remove(LOCAL_KEY);
        const mine = copy?.userId === userId ? copy : null;
        publish({ userId, saved: mine?.layout ?? null, ready: mine !== null, saveFailed: false });
        if (mine?.pending) {
          // Newer than the account's: sent again, the account's not asked for.
          loaded = userId;
          send(userId, mine.layout);
        }
      }
      load(userId);
    },
    save(layout) {
      const userId = state.userId;
      if (!userId) return;
      revision++;
      writeLocal(local, { userId, layout, pending: true });
      publish({ saved: layout, ready: true });
      send(userId, layout);
    },
    retry() {
      if (state.userId && state.saved) send(state.userId, state.saved);
    },
    reset() {
      revision++;
      loading?.controller.abort();
      loading = null;
      loaded = null;
      queued = null;
      local.remove(LOCAL_KEY);
      state = EMPTY;
      listeners.forEach((fn) => fn());
    },
    idle: async () => {
      while (sending) await sending;
    },
  };
}

/** The app's store: the account through Jellyfin, the copy in localStorage. */
export const homeLayoutStore = createHomeLayoutStore(displayPreferencesBackend(jellyfin), persistentStore);

/** Signing out (lib/session.tsx): the next member starts from their own layout. */
export const resetHomeLayout = () => homeLayoutStore.reset();
